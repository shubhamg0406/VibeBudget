import type { ExpenseCategory, Income, IncomeCategory, Preferences, RecurringRule, SetAside, Transaction } from "../types";
import { categoryNature } from "./categoryGroups.js";
import { categoryKey, kindOf } from "./categoryKinds.js";
import { convertToBaseCurrency, getCurrencySymbol } from "./currencyUtils.js";
import { normalizeDateString } from "./dateUtils.js";
import { costsDue, costsToAskAbout, coveredBy, isActive, readSetAside, setAsideNow, type SetAsideNow } from "./setAside.js";
import { addMonthsToKey, buildDateForMonth, getDaysInMonth, listMonthsInclusive } from "./recurring.js";

/**
 * Every number in the app comes from here, so the same thing cannot show two values.
 * Made - Spent - Invested = Left over, for any period. No React and no clock: `today` is always passed in.
 */

export type Flow = "made" | "spent" | "invested";
export interface Entry { id: string; flow: Flow; date: string; name: string; shop: string; category: string; categoryKey: string; amount: number; ruleId?: string }
export interface Category { key: string; name: string; flow: Flow; target: number }
export interface Range { start: string; end: string }
export interface Totals { made: number; spent: number; invested: number; leftOver: number }

export interface MoneyInput {
  transactions: Transaction[]; income: Income[]; expenseCategories: ExpenseCategory[]; incomeCategories: IncomeCategory[];
  preferences?: Preferences; recurringRules?: RecurringRule[];
}
export interface Ledger { entries: Entry[]; months: Map<string, Entry[]>; categories: Category[]; rules: RecurringRule[]; /** Costs with money set aside, under the current names of their categories. */ setAside: SetAside[]; preferences?: Preferences; minimum: number }

const cents = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const sum = (entries: Array<{ amount: number }>) => cents(entries.reduce((total, entry) => total + entry.amount, 0));
export const median = (values: number[]) => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b); const middle = Math.floor(sorted.length / 2);
  return cents(sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2);
};

/** "STARBUCKS #1234" and "Starbucks 88" are one shop. */
export const shopKey = (name: string) => {
  const text = (name || "").trim().toLowerCase();
  return text.replace(/[^\p{L}\s&']/gu, " ").replace(/\s+/g, " ").trim() || text;
};

/** About 20 dollars. Smaller differences are not worth someone's attention. */
const MINIMUM: Record<string, number> = { INR: 1000, JPY: 3000, CNY: 150, MXN: 400, BRL: 100 };

// ─── Entries and totals ──────────────────────────────────────────────

export const createLedger = ({ transactions, income, expenseCategories, incomeCategories, preferences, recurringRules = [] }: MoneyInput): Ledger => {
  const categories = new Map<string, Category>(); const names = new Map<string, string>();
  const add = (list: ExpenseCategory[], isIncome: boolean) => list.forEach((item) => {
    const flow: Flow = isIncome ? "made" : kindOf(item.name, preferences?.categoryKinds) === "invested" ? "invested" : "spent";
    const key = categoryKey(item.name); const id = `${isIncome}:${key}`; const known = categories.get(id);
    names.set(`${isIncome}:${item.id}`, item.name);
    if (!known) categories.set(id, { key, name: item.name.trim(), flow, target: item.target_amount || 0 });
    else if (!known.target) known.target = item.target_amount || 0;
  });
  add(expenseCategories, false); add(incomeCategories, true);

  const entry = (item: Transaction | Income, isIncome: boolean, name: string, categoryName: string): Entry => {
    const category = (names.get(`${isIncome}:${item.category_id}`) || categoryName || "No category").trim();
    return {
      id: String(item.id), flow: isIncome ? "made" : kindOf(category, preferences?.categoryKinds) === "invested" ? "invested" : "spent",
      date: normalizeDateString(item.date), name: (name || "").trim() || "No name", shop: shopKey(name), category, categoryKey: categoryKey(category),
      amount: cents(convertToBaseCurrency(Number(item.amount), item.currency, preferences)), ruleId: item.recurring_rule_id || undefined,
    };
  };
  const entries = [
    ...transactions.map((item) => entry(item, false, item.vendor, item.category_name)),
    ...income.map((item) => entry(item, true, item.source, item.category)),
  ].filter((item) => item.date && Number.isFinite(item.amount)).sort((a, b) => a.date.localeCompare(b.date));
  const months = new Map<string, Entry[]>();
  for (const item of entries) { const month = item.date.slice(0, 7); const list = months.get(month); if (list) list.push(item); else months.set(month, [item]); }
  return { entries, months, categories: [...categories.values()], rules: recurringRules.filter((rule) => rule.is_active),
    setAside: readSetAside(preferences?.setAside).map((item) => ({ ...item, category: (names.get(`false:${item.categoryId}`) || item.category || "No category").trim() })), preferences, minimum: MINIMUM[preferences?.baseCurrency || "CAD"] || 20 };
};

export const monthRange = (month: string): Range => ({ start: `${month}-01`, end: buildDateForMonth(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 31) });
export const entriesIn = (ledger: Ledger, { start, end }: Range) => (start.slice(0, 7) === end.slice(0, 7) ? ledger.months.get(start.slice(0, 7)) || [] : ledger.entries).filter((entry) => entry.date >= start && entry.date <= end);
const flowOf = (entries: Entry[], flow: Flow) => entries.filter((entry) => entry.flow === flow);

export const totalsOf = (entries: Entry[]): Totals => {
  const [made, spent, invested] = (["made", "spent", "invested"] as const).map((flow) => sum(flowOf(entries, flow)));
  return { made, spent, invested, leftOver: cents(made - spent - invested) };
};
export const totalsIn = (ledger: Ledger, range: Range) => totalsOf(entriesIn(ledger, range));
/** The share of what was made that was not spent. Null without income: there is nothing to take a share of. */
export const savingsRate = ({ made, spent }: Totals) => (made > 0 ? ((made - spent) / made) * 100 : null);

/** More went out than came in only because of what was invested. That is a choice, not a problem. */
export const investedTooMuch = ({ made, spent, invested }: Totals) => spent <= Math.max(0, made) && spent + invested - Math.max(0, made) >= 0.005;

/**
 * Where to cut bars that would squeeze all the others: a little above the largest ordinary one. A bar is cut when it is
 * more than twice the next largest, and at most a quarter of the bars are. Null when there is nothing to cut.
 */
export const cutBarsAt = (values: number[]): number | null => {
  if (values.length < 3) return null;
  const sorted = [...values].sort((a, b) => b - a);
  for (let index = Math.max(1, Math.floor(values.length / 4)) - 1; index >= 0; index--) if (sorted[index + 1] > 0 && sorted[index] > sorted[index + 1] * 2) return sorted[index + 1] * 1.3;
  return null;
};

export const byMonth = (ledger: Ledger, months: string[]) => months.map((month) => ({ month, ...totalsIn(ledger, monthRange(month)) }));
export const addTotals = (rows: Totals[]): Totals => ({
  made: cents(rows.reduce((total, row) => total + row.made, 0)), spent: cents(rows.reduce((total, row) => total + row.spent, 0)),
  invested: cents(rows.reduce((total, row) => total + row.invested, 0)), leftOver: cents(rows.reduce((total, row) => total + row.leftOver, 0)),
});
/** January to the current month, or all twelve for a year that is over or that already holds later entries. */
export const yearByMonth = (ledger: Ledger, year: number, today: string) => {
  const last = [...ledger.months.keys()].filter((month) => month.startsWith(`${year}-`)).sort().pop();
  const until = String(year) === today.slice(0, 4) ? [today.slice(0, 7), last || ""].sort().pop()! : `${year}-12`;
  const rows = byMonth(ledger, listMonthsInclusive(`${year}-01`, until));
  return { rows, total: addTotals(rows) };
};

// ─── What is usual ───────────────────────────────────────────────────

const daysIn = (month: string) => getDaysInMonth(Number(month.slice(0, 4)), Number(month.slice(5, 7)));
const dayOf = (date: string) => Number(date.slice(8, 10));
export const shiftDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** Up to six full months before this one that have spending. A first month that starts late is not a full month. */
export const fullMonthsBefore = (ledger: Ledger, month: string) => {
  const first = ledger.entries[0]?.date;
  const earliest = addMonthsToKey(month, -12);
  return [...ledger.months.keys()].filter((item) => item < month && item >= earliest && !(first?.startsWith(item) && dayOf(first) > 7)
    && ledger.months.get(item)!.some((entry) => entry.flow !== "made")).sort().slice(-6);
};

/** The same days of another month: the 1st to the 12th, or the whole month once the month is complete. */
export const sameDaysOf = (month: string, today: string): Range => {
  const range = monthRange(month); const day = dayOf(today);
  return day === daysIn(today.slice(0, 7)) ? range : { start: range.start, end: `${month}-${String(Math.min(day, daysIn(month))).padStart(2, "0")}` };
};

/** A bill or a payment that comes back: from a rule in the app, or seen in past entries. `every` is in days, `months` is for bills that come every 3 or 12 months. */
export interface Pattern { flow: Flow; shop: string; name: string; category: string; categoryKey: string; amount: number; day: number; every?: number; months?: 3 | 12; exact: boolean; twice: boolean; rule?: RecurringRule; /** The middle of the recent amounts. */ usual?: number; /** Only found because one price change was allowed. */ stepped?: boolean }

const near = (a: number, b: number, share: number) => Math.abs(a - b) <= Math.abs(b) * share + 0.005;
/** The same price, give or take a rounding difference. */
const same = (a: number, b: number) => near(a, b, 0.01);
/** A jump by more than half might be a one-time charge, so one payment does not prove it. */
const LARGEST_STEP = 1.5;
/** What comes next: the middle of the recent amounts, or the last one when a steady price just went up. */
const nextAmount = (amounts: number[]) => {
  const last = amounts[amounts.length - 1]; const before = amounts.slice(0, -1); const old = before[before.length - 1];
  return before.length >= 2 && before.every((amount) => same(amount, old)) && last > old && last <= old * LARGEST_STEP ? last : median(amounts);
};
const dayGap = (a: number, b: number) => { const gap = Math.abs(a - b); return Math.min(gap, Math.abs(30 - gap)); };
const matches = (pattern: Pattern, entry: Entry) => entry.flow === pattern.flow
  && ((pattern.rule !== undefined && entry.ruleId === pattern.rule.id) || (entry.shop === pattern.shop && (!pattern.exact || near(entry.amount, pattern.amount, 0.02))));

/** What "not a regular bill" is remembered by. */
export const patternId = ({ flow, shop }: { flow: Flow; shop: string }) => `${flow}|${shop}`;

/**
 * Rules set up in the app, plus guesses from past entries. A guess needs the same shop in each of the last three full
 * months (two while there are only two), at most five days apart and at most 25% (10%) apart in amount. Or the same
 * amount every one or two weeks. Shops visited more than twice a month need the same amount to within 2%.
 * Bills every three months or every year need a longer history: see `findLongPatterns`. Those, and a new price, only
 * count for what is surely a bill. `all` also gives the others, which the list of subscriptions shows as "maybe".
 */
export const findPatterns = (ledger: Ledger, month: string, all = false): Pattern[] => {
  const patterns: Pattern[] = ledger.rules.map((rule) => {
    const isIncome = rule.type === "income"; const category = (isIncome ? rule.category : rule.category_name) || "No category"; const name = (isIncome ? rule.source : rule.vendor) || "Recurring";
    return { flow: isIncome ? "made" : kindOf(category, ledger.preferences?.categoryKinds) === "invested" ? "invested" : "spent", shop: shopKey(name), name, category, categoryKey: categoryKey(category),
      amount: cents(convertToBaseCurrency(rule.amount, rule.original_currency, ledger.preferences)), day: rule.day_of_month, exact: false, twice: false, rule };
  });
  const recent = fullMonthsBefore(ledger, month).slice(-3);
  if (recent.length < 2) return patterns;
  const groups = new Map<string, Entry[]>();
  for (const entry of recent.flatMap((item) => ledger.months.get(item)!)) if (entry.amount > 0) { const id = `${entry.flow}|${entry.shop}`; groups.set(id, [...(groups.get(id) || []), entry]); }
  for (const group of groups.values()) {
    const [{ flow, shop }] = group;
    if (ledger.preferences?.notRegular?.includes(patternId(group[0]))) continue;
    if (patterns.some((pattern) => pattern.rule && pattern.flow === flow && pattern.shop === shop)) continue;
    const pattern = (entries: Entry[], extra: Partial<Pattern> = {}): Pattern => {
      const last = entries[entries.length - 1];
      const atEnd = entries.every((entry) => dayOf(entry.date) === daysIn(entry.date.slice(0, 7)));
      return { flow, shop, name: last.name, category: last.category, categoryKey: last.categoryKey, amount: nextAmount(entries.map((entry) => entry.amount)), usual: median(entries.map((entry) => entry.amount)), day: atEnd ? 31 : Math.round(median(entries.map((entry) => dayOf(entry.date)))), exact: false, twice: false, ...extra };
    };
    // Every week or every two weeks, such as a pay cheque.
    const gaps = group.slice(1).map((entry, index) => daysBetween(group[index].date, entry.date)); const usual = median(group.map((entry) => entry.amount));
    const every = [14, 7].find((length) => group.length >= 4 && gaps.every((gap) => Math.abs(gap - length) <= 1));
    if (every && group.every((entry) => near(entry.amount, usual, flow === "made" ? 0.25 : 0.05))) { patterns.push(pattern(group, { every })); continue; }
    // Once or twice a month around the same day.
    const perMonth = recent.map((item) => group.filter((entry) => entry.date.startsWith(item)));
    const most = Math.max(...perMonth.map((entries) => entries.length));
    if (most > 8 || perMonth.some((entries) => entries.length === 0)) continue;
    const exact = most > 2; const share = exact ? 0.02 : recent.length > 2 ? 0.25 : 0.1; const used = new Set<Entry>(); const found: Entry[][] = []; let stepped = false;
    for (const seed of perMonth[perMonth.length - 1]) {
      const run = perMonth.slice(0, -1).map((entries) => entries.find((entry) => !used.has(entry) && near(entry.amount, seed.amount, share) && dayGap(dayOf(entry.date), dayOf(seed.date)) <= 5));
      if (run.some((entry) => !entry)) continue;
      run.forEach((entry) => used.add(entry!)); found.push([...run as Entry[], seed]);
    }
    // One payment a month whose price changed once by more than the usual difference.
    const singles = perMonth.map(([entry]) => entry);
    if (found.length === 0 && most === 1 && singles.length === 3 && singles.every((entry) => dayGap(dayOf(entry.date), dayOf(singles[2].date)) <= 5)) {
      const [first, middle, last] = singles.map((entry) => entry.amount); const [low, high] = [Math.min(first, last), Math.max(first, last)];
      // Two payments at the new price prove a larger change, when the old price was steady too.
      const wasSteady = () => (ledger.months.get(addMonthsToKey(recent[0], -1)) || []).some((entry) => entry.flow === flow && entry.shop === shop && same(entry.amount, first));
      if ((same(first, middle) || same(middle, last)) && (high <= low * LARGEST_STEP || (same(middle, last) && high <= low * 3 && wasSteady()))) { found.push(singles); stepped = true; }
    }
    for (const run of found) patterns.push(pattern(run, { exact, twice: found.length > 1, stepped }));
  }
  const before = shiftDays(`${month}-01`, -1);
  return [...patterns, ...findLongPatterns(ledger, month, patterns)].flatMap((item) => {
    if (item.rule || item.flow === "made" || (!item.months && !item.stepped && item.amount === item.usual) || isSurelyBill(ledger, item, paymentsOf(ledger, item, before))) return [item];
    return item.months || item.stepped ? (all ? [item] : []) : [{ ...item, amount: item.usual ?? item.amount }];
  });
};

const LONG_CYCLES = [{ months: 3, payments: 3, from: 80, to: 101 }, { months: 12, payments: 2, from: 350, to: 381 }] as const;
const monthsLater = (date: string, months: number, day = dayOf(date)) => { const month = addMonthsToKey(date.slice(0, 7), months); return buildDateForMonth(Number(month.slice(0, 4)), Number(month.slice(5, 7)), day); };

/**
 * Bills every three months (seen at least three times) or every year (at least twice). Every payment at that shop must
 * fit, and the amounts may differ by 25% from one to the next, or 10% while there are only two.
 */
const findLongPatterns = (ledger: Ledger, month: string, known: Pattern[]): Pattern[] => {
  const start = `${month}-01`; const groups = new Map<string, Entry[]>();
  for (const entry of ledger.entries) if (entry.flow === "spent" && entry.amount > 0 && entry.date < start) { const list = groups.get(entry.shop); if (list) list.push(entry); else groups.set(entry.shop, [entry]); }
  return [...groups.values()].flatMap((group): Pattern[] => {
    const last = group[group.length - 1]; const { flow, shop, name, category, categoryKey: key } = last;
    if (group.length < 2 || ledger.preferences?.notRegular?.includes(patternId(last)) || known.some((pattern) => pattern.flow === flow && pattern.shop === shop)) return [];
    const gaps = group.slice(1).map((entry, index) => daysBetween(group[index].date, entry.date)); const share = group.length === 2 ? 0.1 : 0.25;
    const cycle = LONG_CYCLES.find(({ payments, from, to }) => group.length >= payments && gaps.every((gap) => gap >= from && gap <= to));
    // Twice as late as it should be: that bill has stopped.
    if (!cycle || monthsLater(last.date, cycle.months * 2) < start || group.slice(1).some((entry, index) => !near(entry.amount, group[index].amount, share))) return [];
    return [{ flow, shop, name, category, categoryKey: key, amount: nextAmount(group.slice(-3).map((entry) => entry.amount)), day: dayOf(last.date), months: cycle.months, exact: false, twice: false }];
  });
};

/** `guess`: found in past entries, not set up by the person. */
export interface Due { id: string; name: string; flow: Flow; category: string; categoryKey: string; amount: number; date: string; guess: boolean; /** The part that was set aside for it, for a cost with a plan. */ covered?: number }

/** How long a guessed bill or payment is still expected after its day. After that it was probably cancelled. */
const GIVE_UP_DAYS = 10;

const isPlanned = (plan: SetAsideNow, pattern: Pattern) => pattern.flow === "spent" && pattern.months !== undefined
  && (coveredBy(plan, pattern.shop) !== undefined || plan.costs.some((cost) => isActive(cost) && cost.kind === "purchases" && cost.categoryKey === pattern.categoryKey));

/** What still has to come in this month, by date. A date that has passed stays until the entry is there. */
export const dueThisMonth = (ledger: Ledger, today: string, patterns = findPatterns(ledger, today.slice(0, 7))): Due[] => {
  const month = today.slice(0, 7); const { start, end } = monthRange(month); const due: Due[] = [];
  const add = (pattern: Pattern, date: string) => {
    if (!pattern.rule && daysBetween(date, today) > GIVE_UP_DAYS) return;
    due.push({ id: patternId(pattern), name: pattern.name, flow: pattern.flow, category: pattern.category, categoryKey: pattern.categoryKey, amount: pattern.amount, date, guess: !pattern.rule });
  };
  const plan = setAsideNow(ledger, today);
  for (const { cost, amount, covered } of costsDue(ledger, today)) due.push({ id: `cost|${cost.id}`, name: cost.name, flow: "spent", category: cost.category, categoryKey: cost.categoryKey, amount, date: cost.due, guess: false, covered });
  for (const pattern of patterns) {
    // A cost with a plan is listed once, by its plan.
    if (isPlanned(plan, pattern)) continue;
    const own = ledger.entries.filter((entry) => matches(pattern, entry));
    if (pattern.months) { const next = monthsLater(own[own.length - 1].date, pattern.months, pattern.day); if (next >= start && next <= end) add(pattern, next); continue; }
    if (pattern.every) {
      const last = own[own.length - 1].date; let next = shiftDays(last, pattern.every);
      if (daysBetween(last, today) > pattern.every * 2 + 5) continue;
      // More than a few days late: that one was missed, so look at the next one.
      while (next < shiftDays(today, -5)) next = shiftDays(next, pattern.every);
      for (; next <= end; next = shiftDays(next, pattern.every)) if (next >= start) add(pattern, next);
      continue;
    }
    const date = buildDateForMonth(Number(month.slice(0, 4)), Number(month.slice(5, 7)), pattern.day);
    if (pattern.rule && (pattern.rule.last_generated_month >= month || date < pattern.rule.start_date || (pattern.rule.end_date && date > pattern.rule.end_date))) continue;
    // Paid a few days early counts, for example on the last day of the month before.
    const early = shiftDays(date, -6); const from = pattern.twice || early < start ? early : start;
    if (!own.some((entry) => entry.date >= from && entry.date <= end)) add(pattern, date);
  }
  return due.sort((a, b) => a.date.localeCompare(b.date) || b.amount - a.amount);
};

// ─── Subscriptions and bills ─────────────────────────────────────────

/** A steady price that went up: by how much, since which payment, and what that is in a year. */
export interface PriceRise { by: number; from: string; yearly: number }
export interface Bill {
  id: string; key: string; name: string; category: string; amount: number; /** The amount differs from time to time. */ varies: boolean;
  cycle: "week" | "two weeks" | "month" | "quarter" | "year"; yearly: number; last: string | null; /** The first payment that is not there yet. It can be in the past. */ next: string;
  /** A full cycle late. */ stopped: boolean; guess: boolean; /** False for a shop that comes back but may be no bill, such as groceries once a month. */ sure: boolean; rise: PriceRise | null;
}
const PER_YEAR = { week: 52, "two weeks": 26, month: 12, quarter: 4, year: 1 };

/** The payments of one bill, without other purchases at that shop, up to the end of this month. */
const paymentsOf = (ledger: Ledger, pattern: Pattern, end: string) => {
  const own = ledger.entries.filter((entry) => entry.amount > 0 && entry.date <= end && matches(pattern, entry));
  if (pattern.every || pattern.months || pattern.rule) return own;
  const found: Entry[] = [];
  for (const entry of own) if (dayGap(dayOf(entry.date), pattern.day) <= 6 && (!pattern.twice || near(entry.amount, pattern.amount, 0.25)) && (found.length === 0 || daysBetween(found[found.length - 1].date, entry.date) > 10)) found.push(entry);
  return found;
};

/** Only a price that was the same before counts, so a bill that differs from month to month never gives one. */
const riseIn = (payments: Entry[], needed: number, minimum: number): Omit<PriceRise, "yearly"> | null => {
  const amounts = payments.map((entry) => entry.amount); const now = amounts[amounts.length - 1];
  let since = amounts.length - 1; while (since > 0 && same(amounts[since - 1], now)) since -= 1;
  // One odd amount in between is allowed once the new price came twice, for example for a part of a month.
  for (const until of amounts.length - since >= 2 ? [since, since - 1] : [since]) {
    if (until < needed) continue;
    const old = amounts[until - 1]; const by = cents(now - old);
    if (amounts.slice(until - needed, until).every((amount) => same(amount, old)) && by >= Math.max(minimum / 20, old * 0.045) && (amounts.length - since >= 2 || now <= old * LARGEST_STEP)) return { by, from: payments[since].date };
  }
  return null;
};

const riseOf = (ledger: Ledger, pattern: Pattern, payments: Entry[]) => (pattern.rule || pattern.every ? null : riseIn(payments, pattern.months ? 2 : 3, ledger.minimum));
/** How often the amount changed, and the most payments in a row with the same one. */
const steadiness = (amounts: number[], equal = same) => {
  let changes = 0; let run = 1; let longest = Math.min(1, amounts.length);
  for (let index = 1; index < amounts.length; index += 1) { if (equal(amounts[index], amounts[index - 1])) run += 1; else { changes += 1; run = 1; } longest = Math.max(longest, run); }
  return { changes, longest };
};

/**
 * Whether something that comes back is surely a bill. A steady price is enough, price rises included. A price that
 * varies needs a category such as utilities or insurance and nothing else bought there. Groceries, eating out and fuel
 * need six payments of exactly the same amount and nothing else bought there, because equal amounts happen by chance.
 */
const isSurelyBill = (ledger: Ledger, pattern: Pattern, payments: Entry[]): boolean => {
  if (pattern.rule || ledger.preferences?.countAsBill?.includes(patternId(pattern))) return true;
  const byCategory = categoryNature(pattern.category);
  // Fuel is often filed under Transport, so there the name of the shop helps.
  const nature = byCategory || (categoryNature(pattern.name) === "everyday" ? "everyday" : null); const recent = payments.slice(nature === "everyday" ? -8 : -6); const amounts = recent.map((entry) => entry.amount);
  // The same payment entered twice is not another purchase.
  const isAlone = () => !pattern.twice && ledger.entries.every((entry) => entry.shop !== pattern.shop || entry.flow !== pattern.flow || entry.amount <= 0 || entry.date < recent[0]?.date || entry.date > recent[recent.length - 1]?.date
    || recent.some((paid) => paid === entry || (paid.amount === entry.amount && Math.abs(daysBetween(paid.date, entry.date)) <= 3)));
  if (nature === "everyday") { const { changes, longest } = steadiness(amounts, (a, b) => Math.abs(a - b) < 0.005); return longest >= 6 && changes <= 1 && isAlone(); }
  const { changes, longest } = steadiness(amounts);
  return riseOf(ledger, pattern, payments) !== null || (longest >= (pattern.months ? 2 : 3) && changes <= (pattern.months ? 1 : 2)) || (nature === "bill" && isAlone());
};

const billOf = (ledger: Ledger, pattern: Pattern, today: string): Bill & { payments: number } => {
  const month = today.slice(0, 7); const payments = paymentsOf(ledger, pattern, monthRange(month).end); const last = payments[payments.length - 1]?.date || null;
  const cycle = pattern.every ? (pattern.every === 7 ? "week" : "two weeks") : pattern.months ? (pattern.months === 3 ? "quarter" : "year") : "month";
  const recent = payments.slice(-6).map((entry) => entry.amount); const changes = recent.filter((amount, index) => index > 0 && !same(amount, recent[index - 1])).length;
  const varies = !pattern.rule && changes > 1 && changes >= (recent.length - 1) / 2;
  const found = riseOf(ledger, pattern, payments);
  const amount = found || (!varies && !pattern.rule && recent.length > 1 && same(recent[recent.length - 1], recent[recent.length - 2])) ? recent[recent.length - 1] : pattern.amount;
  let next: string;
  if (pattern.rule || !last) {
    const paid = last?.startsWith(month) || (pattern.rule !== undefined && pattern.rule.last_generated_month >= month); next = monthsLater(`${month}-01`, paid ? 1 : 0, pattern.day);
    if (pattern.rule && next < pattern.rule.start_date) next = pattern.rule.start_date;
  } else if (pattern.every) next = shiftDays(last, pattern.every);
  else if (pattern.months) next = monthsLater(last, pattern.months, pattern.day);
  // Paid a few days early or late, also across the end of a month: the nearest due day is the one that was paid.
  else next = monthsLater(last, 1 + [-1, 0, 1].reduce((best, by) => (Math.abs(daysBetween(monthsLater(last, by, pattern.day), last)) < Math.abs(daysBetween(monthsLater(last, best, pattern.day), last)) ? by : best), 0), pattern.day);
  const late = pattern.every ? shiftDays(next, Math.max(14, pattern.every)) : monthsLater(next, pattern.months || 1);
  return { id: patternId(pattern), key: `${patternId(pattern)}|${pattern.day}|${pattern.amount}`, name: pattern.name, category: pattern.category, amount, varies, cycle, yearly: cents(amount * PER_YEAR[cycle]), last, next,
    stopped: !pattern.rule && today >= late, guess: !pattern.rule, sure: isSurelyBill(ledger, pattern, payments), rise: found && { ...found, yearly: cents(found.by * PER_YEAR[cycle]) }, payments: payments.length };
};

/** Everything that comes back and counts as spending, dearest first, then what seems to have stopped in the last half year. Only the `sure` ones are bills. */
export const findBills = (ledger: Ledger, today: string): Bill[] => {
  const month = today.slice(0, 7); const patterns = findPatterns(ledger, month, true); const bills = new Map<string, Bill>(); const shops = new Set<string>();
  const isBill = ({ flow, rule }: Pattern) => flow === "spent" && !(rule?.end_date && rule.end_date < today);
  for (const pattern of patterns.filter(isBill)) { const { payments, ...bill } = billOf(ledger, pattern, today); bills.set(bill.key, bill); shops.add(bill.id); }
  // A bill that was missed no longer comes in every recent month, so look at what was regular before that.
  for (let back = 1; back <= 6; back += 1) {
    const found = findPatterns(ledger, addMonthsToKey(month, -back), true).filter((pattern) => isBill(pattern) && !pattern.rule && !shops.has(patternId(pattern)));
    for (const pattern of found) {
      const { payments, ...bill } = billOf(ledger, pattern, today); if (!bill.sure) continue;
      shops.add(bill.id);
      // Still paying there, only not in the same way: that did not stop.
      const isLater = ledger.entries.some((entry) => entry.shop === pattern.shop && entry.flow === "spent" && entry.amount > 0 && entry.date <= today && bill.last !== null && entry.date > bill.last);
      if ((bill.next < today || bill.rise) && !isLater && payments >= (pattern.months ? 2 : 4)) bills.set(bill.key, bill);
    }
  }
  return [...bills.values()].sort((a, b) => Number(a.stopped) - Number(b.stopped) || b.yearly - a.yearly || a.name.localeCompare(b.name));
};

/** What all bills cost, spread over the year. The ones that seem to have stopped, or may be no bill, do not count. */
export const billTotals = (bills: Bill[]) => { const yearly = cents(bills.filter((bill) => bill.sure && !bill.stopped).reduce((total, bill) => total + bill.yearly, 0)); return { yearly, monthly: cents(yearly / 12) }; };

/** How long a price rise stays on Home when nobody presses "Got it". */
const RISE_DAYS = 92;
const isRecentRise = (ledger: Ledger, bill: Bill, today: string) => bill.rise !== null && !bill.stopped && daysBetween(bill.rise.from, today) <= RISE_DAYS && (ledger.preferences?.priceRisesSeen?.[bill.id] || "") < bill.rise.from;

/** How much of the spending in a category was paid from money set aside before. */
export const setAsideFor = (ledger: Ledger, key: string, range: Range) => cents([...setAsideNow(ledger, range.end).usedFor].filter(([entry]) => entry.categoryKey === key && entry.date >= range.start && entry.date <= range.end).reduce((total, [, used]) => total + used, 0));

// ─── This month ──────────────────────────────────────────────────────

/** Categories whose spending this month is only bills that came as planned: nothing to watch there. */
export const settledCategories = (ledger: Ledger, today: string, patterns = findPatterns(ledger, today.slice(0, 7))) => {
  const spending = flowOf(entriesIn(ledger, monthRange(today.slice(0, 7))), "spent"); const other = new Set(spending.filter((entry) => !patterns.some((pattern) => matches(pattern, entry))).map((entry) => entry.categoryKey));
  return new Set(spending.map((entry) => entry.categoryKey).filter((key) => !other.has(key)));
};

export interface Forecast { known: boolean; fullMonths: number; soFar: Totals; due: Due[]; everyday: number; expected: Totals; /** Expected spending in the categories that have a budget, without what is paid from money set aside. */ expectedInBudget: number }

/** A budget only says something about the categories that have one. */
const budgeted = (ledger: Ledger) => { const keys = new Set(ledger.categories.filter((category) => category.flow === "spent" && category.target > 0).map((category) => category.key)); return (item: { categoryKey: string }) => keys.has(item.categoryKey); };

/** So far, plus what is known to come, plus usual everyday spending for the days that are left. */
export const forecastMonth = (ledger: Ledger, today: string): Forecast => {
  const month = today.slice(0, 7); const soFar = totalsIn(ledger, monthRange(month));
  const patterns = findPatterns(ledger, month); const due = dueThisMonth(ledger, today, patterns); const history = fullMonthsBefore(ledger, month); const { usedFor } = setAsideNow(ledger, today);
  const spending = history.map((item) => flowOf(ledger.months.get(item)!, "spent"));
  const large = median(spending.map(sum)) * 0.1; const seenIn = new Map<string, Set<string>>();
  for (const entry of spending.flat()) seenIn.set(entry.shop, (seenIn.get(entry.shop) || new Set()).add(entry.date.slice(0, 7)));
  const isOneOff = (entry: Entry) => entry.amount >= large && seenIn.get(entry.shop)!.size === 1;
  const everydayIn = (keep: (entry: Entry) => boolean) => cents(Math.max(0, median(spending.map((entries) => sum(entries.filter((entry) => keep(entry) && !isOneOff(entry) && !usedFor.has(entry) && !patterns.some((pattern) => matches(pattern, entry))))))) * (daysIn(month) - dayOf(today)) / daysIn(month));
  const everyday = everydayIn(() => true);
  const coming = (flow: Flow) => sum(due.filter((item) => item.flow === flow));
  const made = cents(soFar.made + coming("made")); const spent = cents(soFar.spent + coming("spent") + everyday); const invested = cents(soFar.invested + coming("invested"));
  const inBudget = budgeted(ledger); const paid = sum(flowOf(entriesIn(ledger, monthRange(month)), "spent").filter(inBudget)); const bills = sum(due.filter((item) => item.flow === "spent" && inBudget(item)));
  const setAside = cents([...usedFor].filter(([entry]) => entry.date.startsWith(month) && inBudget(entry)).reduce((total, [, used]) => total + used, 0) + due.filter(inBudget).reduce((total, item) => total + (item.covered || 0), 0));
  const expectedInBudget = cents(Math.min(spent, cents(paid + bills + Math.min(everyday, everydayIn(inBudget)))) - setAside);
  return { known: history.length >= 2, fullMonths: history.length, soFar, due, everyday, expectedInBudget, expected: { made, spent, invested, leftOver: cents(made - spent - invested) } };
};

export interface Spendable {
  budget: number; /** Spent in the categories with a budget. */ spent: number; /** Without the part that is already set aside for them. */ billsDue: number;
  /** Set aside this month, how much of `spent` came from money set aside before, and what went back. */ setAside: number; used: number; givenBack: number; left: number; perDay: number; daysLeft: number;
  /** How many categories have a budget, whether there is also spending in others, and how much of that this month. */
  categories: number; isPartial: boolean; elsewhere: number;
}

/**
 * The monthly budgets minus what was spent, and still has to be paid, in the categories that have one, and minus what is
 * set aside this month. Money that was set aside before pays for its cost and comes back when it is not needed, so it is
 * never taken off twice. Spending outside the budgets was not taken off, so what was saved for it is not added.
 * Null without a budget.
 */
export const stillToSpend = (ledger: Ledger, today: string, due = dueThisMonth(ledger, today)): Spendable | null => {
  const month = today.slice(0, 7); const inBudget = budgeted(ledger);
  const own = ledger.categories.filter((category) => category.flow === "spent" && category.target > 0); const budget = cents(own.reduce((total, category) => total + category.target, 0));
  if (budget <= 0) return null;
  const spending = flowOf(entriesIn(ledger, monthRange(month)), "spent"); const spent = sum(spending.filter(inBudget));
  const billsDue = cents(due.filter((item) => item.flow === "spent" && inBudget(item)).reduce((total, item) => total + item.amount - (item.covered || 0), 0));
  const plan = setAsideNow(ledger, today); const used = cents(spending.filter(inBudget).reduce((total, entry) => total + (plan.usedFor.get(entry) || 0), 0));
  const left = cents(budget - spent + used - billsDue - plan.setAside + plan.givenBack); const daysLeft = daysIn(month) - dayOf(today) + 1;
  return { budget, spent, billsDue, setAside: plan.setAside, used, givenBack: plan.givenBack, left, perDay: cents(Math.max(0, left) / daysLeft), daysLeft, categories: own.length, isPartial: flowOf(ledger.entries, "spent").some((entry) => !inBudget(entry)), elsewhere: sum(spending.filter((entry) => !inBudget(entry))) };
};

export interface UsualSpending { byNow: number; month: number; /** The budgets are for less than half of it, so they say little about the month. */ isMostlyWithoutBudget: boolean }

/** Spending in a usual month: by this day, and in all. Null before there are two full months. */
export const usualSpending = (ledger: Ledger, today: string): UsualSpending | null => {
  const full = fullMonthsBefore(ledger, today.slice(0, 7)); if (full.length < 2) return null;
  const spentIn = (range: Range, keep: (entry: Entry) => boolean = () => true) => sum(flowOf(entriesIn(ledger, range), "spent").filter(keep));
  const month = median(full.map((item) => spentIn(monthRange(item))));
  return { month, byNow: median(full.map((item) => spentIn(sameDaysOf(item, today)))), isMostlyWithoutBudget: median(full.map((item) => spentIn(monthRange(item), budgeted(ledger)))) < month / 2 };
};

export interface SpendingByDay { month: string; days: number; /** Added up to each day, until today or the last entry. */ spent: number[]; /** The same for every day of a usual month. */ usual: number[] | null }

/** This month's spending added up day by day. The last day is the month's spending in Reports. Null before the first entry of the month. */
export const spendingByDay = (ledger: Ledger, today: string, onlyBudgeted = false): SpendingByDay | null => {
  const month = today.slice(0, 7); const days = daysIn(month); const inBudget = budgeted(ledger);
  const addUp = (item: string) => {
    const byDay: number[] = Array(daysIn(item)).fill(0);
    for (const entry of flowOf(ledger.months.get(item) || [], "spent")) if (!onlyBudgeted || inBudget(entry)) byDay[dayOf(entry.date) - 1] += entry.amount;
    let total = 0; return byDay.map((amount) => (total = cents(total + amount)));
  };
  const own = flowOf(ledger.months.get(month) || [], "spent").filter((entry) => !onlyBudgeted || inBudget(entry)); if (own.length === 0) return null;
  const full = fullMonthsBefore(ledger, month).map((item) => ({ item, totals: addUp(item) }));
  return {
    month, days, spent: addUp(month).slice(0, Math.max(dayOf(today), dayOf(own[own.length - 1].date))),
    usual: full.length < 2 ? null : Array.from({ length: days }, (_, index) => median(full.map(({ item, totals }) => totals[dayOf(sameDaysOf(item, `${month}-${String(index + 1).padStart(2, "0")}`).end) - 1]))),
  };
};

export interface BudgetSuggestion { key: string; name: string; usual: number; amount: number }

/** A budget for each category without one, from its usual month: a fixed amount as it is, any other rounded up to two digits. */
export const suggestBudgets = (ledger: Ledger, today: string): BudgetSuggestion[] => {
  const full = fullMonthsBefore(ledger, today.slice(0, 7)); if (full.length < 2) return [];
  return ledger.categories.filter((category) => category.flow === "spent" && !(category.target > 0)).map(({ key, name }) => {
    const amounts = full.map((month) => sum(flowOf(ledger.months.get(month)!, "spent").filter((entry) => entry.categoryKey === key))); const usual = median(amounts);
    const unit = amounts.every((amount) => amount === usual) ? 1 : 10 ** Math.max(0, Math.floor(Math.log10(Math.max(1, usual))) - 1);
    return { key, name, usual, amount: Math.ceil(usual / unit - 1e-9) * unit };
  }).filter((item) => item.usual > 0).sort((a, b) => b.usual - a.usual || a.name.localeCompare(b.name));
};

// ─── Comparing categories and shops ──────────────────────────────────

export interface ShopChange { name: string; shop: string; amount: number; usual: number | null; change: number; count: number }
export interface CategoryChange extends Category { amount: number; usual: number | null; change: number; count: number; shops: ShopChange[] }

/** Each category in a period next to the middle value of the periods it is compared with. */
export const compareCategories = (ledger: Ledger, range: Range, flow: Flow, baselines: Range[], keep: (entry: Entry) => boolean = () => true): CategoryChange[] => {
  const pick = (period: Range) => flowOf(entriesIn(ledger, period), flow).filter(keep);
  const now = pick(range); const before = baselines.map(pick); const hasUsual = baselines.length > 0;
  const measure = (part: (entry: Entry) => boolean) => {
    const own = now.filter(part); const amount = sum(own); const usual = hasUsual ? median(before.map((entries) => sum(entries.filter(part)))) : null;
    return { amount, usual, change: usual === null ? 0 : cents(amount - usual), count: own.length };
  };
  const categories = new Map(ledger.categories.filter((category) => category.flow === flow).map((category) => [category.key, category]));
  for (const entry of [...now, ...before.flat()]) if (!categories.has(entry.categoryKey)) categories.set(entry.categoryKey, { key: entry.categoryKey, name: entry.category, flow, target: 0 });
  return [...categories.values()].map((category) => {
    const isOwn = (entry: Entry) => entry.categoryKey === category.key;
    const names = new Map([...before.flat(), ...now].filter(isOwn).map((entry) => [entry.shop, entry.name]));
    const shops = [...names].map(([shop, name]) => ({ shop, name, ...measure((entry) => isOwn(entry) && entry.shop === shop) }));
    return { ...category, ...measure(isOwn), shops: shops.sort((a, b) => Math.abs(b.change) - Math.abs(a.change) || b.amount - a.amount) };
  }).sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));
};

export type Period = { type: "month"; month: string } | { type: "year"; year: number } | ({ type: "custom" } & Range);
export type CompareWith = "usual" | "before" | "year";

const yearBefore = (date: string) => { const month = `${Number(date.slice(0, 4)) - 1}${date.slice(4, 7)}`; return `${month}-${String(Math.min(dayOf(date), daysIn(month))).padStart(2, "0")}`; };
/** The number of months when a range covers whole months, otherwise 0. */
export const wholeMonths = ({ start, end }: Range) => (dayOf(start) === 1 && monthRange(end.slice(0, 7)).end === end ? listMonthsInclusive(start.slice(0, 7), end.slice(0, 7)).length : 0);
/** The last full months, without the running one. */
export const lastMonths = (today: string, count: number): Range => ({ start: `${addMonthsToKey(today.slice(0, 7), -count)}-01`, end: monthRange(addMonthsToKey(today.slice(0, 7), -1)).end });
export const rangeOf = (period: Period): Range => period.type === "month" ? monthRange(period.month) : period.type === "year" ? { start: `${period.year}-01-01`, end: `${period.year}-12-31` } : { start: period.start, end: period.end };

/** The periods to compare with. A running month or year is compared with the same days, never with a whole one. */
export const baselinesFor = (ledger: Ledger, period: Period, compare: CompareWith, today: string): Range[] => {
  let ranges: Range[];
  if (period.type === "month") {
    const full = fullMonthsBefore(ledger, period.month);
    const months = compare === "usual" ? (full.length >= 2 ? full : []) : [addMonthsToKey(period.month, compare === "before" ? -1 : -12)];
    ranges = months.map((month) => (period.month === today.slice(0, 7) ? sameDaysOf(month, today) : monthRange(month)));
  } else {
    const { start, end } = rangeOf(period); const until = period.type === "year" && end > today && start <= today ? today : end;
    if (period.type === "year" || compare === "year") ranges = [{ start: yearBefore(start), end: until.endsWith("-02-28") && daysIn(yearBefore(until).slice(0, 7)) === 29 ? `${yearBefore(until).slice(0, 7)}-29` : yearBefore(until) }];
    else if (wholeMonths(period)) { const months = wholeMonths(period); ranges = [{ start: `${addMonthsToKey(start.slice(0, 7), -months)}-01`, end: monthRange(addMonthsToKey(start.slice(0, 7), -1)).end }]; }
    else { const length = daysBetween(start, end) + 1; ranges = [{ start: shiftDays(start, -length), end: shiftDays(start, -1) }]; }
  }
  // Time before the first entries is unknown, not zero, so half a year is never compared with a whole one.
  const first = ledger.entries[0]?.date;
  return ranges.filter((range) => compare === "usual" || (first !== undefined && first <= shiftDays(range.start, 6) && entriesIn(ledger, range).length > 0));
};

// ─── What needs attention ────────────────────────────────────────────

export const formatMoney = (value: number, currency?: string, digits = 2) => {
  const text = Math.abs(value).toLocaleString("en", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return `${value < 0 && /[1-9]/.test(text) ? "-" : ""}${getCurrencySymbol(currency)}${text}`;
};
export interface EntryFilter { flow?: Flow; category?: string; shop?: string; start?: string; end?: string }
export interface Attention { id: string; title: string; cause: string; amount: number; tone: "problem" | "notice"; filter: EntryFilter; /** A page to open instead of the entries. */ to?: string; /** For "Got it": a goal that was reached. */ goal?: string; /** For "Got it": what to remember in `priceRisesSeen`. */ rise?: { id: string; from: string } }

const LONG_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** "November". */
export const monthName = (date: string) => LONG_MONTHS[Number(date.slice(5, 7)) - 1];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Dec 28", with a space that never breaks. */
export const shortDate = (date: string) => `${MONTHS[Number(date.slice(5, 7)) - 1]}\u00a0${dayOf(date)}`;

/** At most three things worth a look this month: categories over their budget first, then by amount. */
export const needsAttention = (ledger: Ledger, today: string, patterns = findPatterns(ledger, today.slice(0, 7))): Attention[] => {
  const month = today.slice(0, 7); const range = monthRange(month); const history = fullMonthsBefore(ledger, month);
  const money = (value: number) => formatMoney(value, ledger.preferences?.baseCurrency, 0);
  const matters = (amount: number, of: number) => amount >= Math.max(ledger.minimum, Math.abs(of) * 0.05);
  const { usedFor } = setAsideNow(ledger, today); const isBill = (entry: Entry) => usedFor.has(entry) || patterns.some((pattern) => matches(pattern, entry));
  const items: Attention[] = [];

  // Amounts are always those of the whole category, the same as in Reports. Over its budget is always worth a mention;
  // above usual only when that is not just a bill that came on another day.
  const usualDays = baselinesFor(ledger, { type: "month", month }, "usual", today);
  const everyday = new Map(compareCategories(ledger, range, "spent", usualDays, (entry) => !isBill(entry)).map((category) => [category.key, category]));
  const listed = new Set<string>(); const lastOfOver = new Set<string>();
  for (const category of compareCategories(ledger, range, "spent", usualDays)) {
    const { amount: total, usual, target } = category; const rest = everyday.get(category.key);
    // What was set aside for it before is no surprise.
    const overBudget = target > 0 ? cents(total - setAsideFor(ledger, category.key, range) - target) : 0;
    const isOver = matters(overBudget, target);
    if (!isOver && !(matters(category.change, usual || 0) && matters(rest?.change || 0, rest?.usual || 0))) continue;
    // Still inside its budget with days to go: a busy start is not a problem yet.
    if (!isOver && target > 0 && total <= target * 0.8) continue;
    const amount = isOver ? overBudget : category.change; listed.add(category.key);
    // "Mostly" is at least half: of all the spending when over budget, of the extra spending when above usual.
    const part = (shop: ShopChange) => (isOver ? shop.amount : shop.change);
    const top = [...category.shops].sort((a, b) => part(b) - part(a))[0]; const isMost = top !== undefined && part(top) >= (isOver ? total : amount) / 2;
    const bought = flowOf(entriesIn(ledger, range), "spent").filter((entry) => entry.categoryKey === category.key && entry.shop === top?.shop).sort((a, b) => b.amount - a.amount);
    // The one entry is a bill that comes back every month.
    const bill = isOver && category.count === 1 && bought.length === 1 ? patterns.find((pattern) => matches(pattern, bought[0])) : undefined; const isAsUsual = bill !== undefined && !matters(total - bill.amount, bill.amount);
    if (isAsUsual) lastOfOver.add(`category:${category.key}`);
    const cause = isAsUsual ? "Its regular bill, so the budget may be too low"
      : bill ? `${bill.name}: ${money(total)}, usually ${money(bill.amount)}` : isMost && !isOver && top.usual ? `Mostly ${top.name}: ${money(top.amount)}, usually ${money(top.usual)} by now`
      : isMost && (bought.length === 1 || (isOver && bought[0].amount >= total / 2)) ? `Mostly ${money(bought[0].amount)} at ${bought[0].name} on ${shortDate(bought[0].date)}`
        : isMost ? `Mostly ${top.name}: ${money(top.amount)} in ${top.count} purchases`
          : isOver ? `${money(total)} spent of ${money(target)}` : `${money(total)} so far, usually ${money(usual || 0)} by now`;
    items.push({ id: `category:${category.key}`, amount, cause, tone: isOver ? "problem" : "notice", filter: { flow: "spent", category: category.name, ...range },
      title: isOver ? `${category.name} is ${money(amount)} over its budget` : `${category.name} is ${money(amount)} more than usual by now` });
  }

  for (const cost of costsToAskAbout(ledger, today)) items.push({ id: `cost:${cost.id}`, amount: cost.amount, tone: "notice", filter: {}, to: "/reports/set-aside", title: `Was ${cost.name} paid?`, cause: `It was due ${shortDate(cost.due)}. ${money(cost.saved)} is still set aside for it` });

  for (const goal of setAsideNow(ledger, today).costs) if (goal.isReached && !goal.item.reachedSeen) items.push({ id: `goal:${goal.id}`, amount: 0, tone: "notice", filter: {}, to: "/reports/set-aside", goal: goal.id, title: `You reached your goal: ${goal.name}`, cause: `${money(goal.saved)} is set aside, and nothing more is needed` });

  const risen = patterns.filter((item) => item.flow === "spent" && !item.rule).map((pattern) => billOf(ledger, pattern, today)).filter((bill) => bill.sure && bill.rise);
  for (const bill of risen.filter((item) => isRecentRise(ledger, item, today))) {
    const { by, from, yearly } = bill.rise!; const exact = (value: number) => formatMoney(value, ledger.preferences?.baseCurrency, Number.isInteger(value) ? 0 : 2);
    items.push({ id: `rise:${bill.key}`, amount: yearly, tone: "notice", filter: { flow: "spent", shop: bill.name }, rise: { id: bill.id, from }, title: `${bill.name} went up ${exact(by)} in ${monthName(from)}`, cause: `Now ${exact(bill.amount)}, ${money(yearly)} more a year` });
  }

  for (const pattern of patterns.filter((item) => item.flow === "spent" && !item.exact && !item.twice && !item.every && !risen.some((bill) => bill.id === patternId(item)))) {
    const paid = flowOf(entriesIn(ledger, range), "spent").filter((entry) => matches(pattern, entry)); const more = cents(sum(paid) - pattern.amount);
    if (paid.length === 1 && !listed.has(paid[0].categoryKey) && matters(more, pattern.amount)) items.push({ id: `bill:${pattern.shop}`, amount: more, tone: "notice", filter: { flow: "spent", shop: pattern.name, ...range },
      title: `${pattern.name} is ${money(more)} higher than usual`, cause: `${money(paid[0].amount)} on ${shortDate(paid[0].date)}, usually ${money(pattern.amount)}` });
  }

  for (const due of dueThisMonth(ledger, today, patterns)) if (due.flow === "made" && due.date < shiftDays(today, -3) && matters(due.amount, 0)) {
    items.push({ id: `income:${shopKey(due.name)}:${due.date}`, amount: due.amount, tone: "notice", filter: { flow: "made", shop: due.name }, title: `${due.name} has not come in yet`, cause: `About ${money(due.amount)} was expected around ${shortDate(due.date)}` });
  }

  const spending = flowOf(entriesIn(ledger, range), "spent").filter((entry) => !isBill(entry)); const seen = new Set<string>();
  const twins = (list: Entry[], entry: Entry) => list.filter((other) => other.shop === entry.shop && other.amount === entry.amount && Math.abs(daysBetween(other.date, entry.date)) <= 3);
  for (const entry of spending) {
    const id = `twice:${entry.shop}:${entry.amount}`; const pair = twins(spending, entry);
    if (seen.has(id) || pair.length < 2 || !matters(entry.amount, 0)) continue;
    seen.add(id);
    // Someone who often pays the same twice there does it on purpose.
    if (history.some((item) => ledger.months.get(item)!.some((old) => old.shop === entry.shop && twins(ledger.months.get(item)!, old).length > 1))) continue;
    items.push({ id, amount: cents(entry.amount * (pair.length - 1)), tone: "notice", filter: { flow: "spent", shop: entry.name, start: pair[0].date, end: pair[pair.length - 1].date },
      title: `${entry.name} may be entered twice`, cause: `${pair.length} entries of ${money(entry.amount)} between ${shortDate(pair[0].date)} and ${shortDate(pair[pair.length - 1].date)}` });
  }
  const rank = (item: Attention) => (item.tone !== "problem" ? 2 : lastOfOver.has(item.id) ? 1 : 0);
  return items.sort((a, b) => rank(a) - rank(b) || b.amount - a.amount).slice(0, 3);
};

// ─── Links to entries ────────────────────────────────────────────────

export const matchesFilter = (entry: Entry, filter: EntryFilter) => (!filter.flow || entry.flow === filter.flow) && (!filter.category || entry.categoryKey === categoryKey(filter.category))
  && (!filter.shop || entry.shop === shopKey(filter.shop)) && (!filter.start || entry.date >= filter.start) && (!filter.end || entry.date <= filter.end);
export const entriesLink = (filter: EntryFilter) => `/transactions?${new URLSearchParams(Object.entries(filter).filter(([, value]) => value) as Array<[string, string]>)}`;
export const readFilter = (search: string): EntryFilter | null => {
  const query = new URLSearchParams(search); const flow = query.get("flow"); const date = (name: string) => (/^\d{4}-\d{2}-\d{2}$/.test(query.get(name) || "") ? query.get(name)! : undefined);
  const filter: EntryFilter = { flow: flow === "made" || flow === "spent" || flow === "invested" ? flow : undefined, category: query.get("category") || undefined, shop: query.get("shop") || undefined, start: date("start"), end: date("end") };
  return Object.values(filter).some(Boolean) ? filter : null;
};
