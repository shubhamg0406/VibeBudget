import type { ExpenseCategory, Income, IncomeCategory, Preferences, RecurringRule, Transaction } from "../types";
import { categoryKey, kindOf } from "./categoryKinds.js";
import { convertToBaseCurrency, getCurrencySymbol } from "./currencyUtils.js";
import { normalizeDateString } from "./dateUtils.js";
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
export interface Ledger { entries: Entry[]; months: Map<string, Entry[]>; categories: Category[]; rules: RecurringRule[]; preferences?: Preferences; minimum: number }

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
  return { entries, months, categories: [...categories.values()], rules: recurringRules.filter((rule) => rule.is_active), preferences, minimum: MINIMUM[preferences?.baseCurrency || "CAD"] || 20 };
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

/** A bill or a payment that comes back: from a rule in the app, or seen at the same time in each recent month. */
export interface Pattern { flow: Flow; shop: string; name: string; category: string; categoryKey: string; amount: number; day: number; every?: number; exact: boolean; twice: boolean; rule?: RecurringRule }

const near = (a: number, b: number, share: number) => Math.abs(a - b) <= Math.abs(b) * share + 0.005;
const dayGap = (a: number, b: number) => { const gap = Math.abs(a - b); return Math.min(gap, Math.abs(30 - gap)); };
const matches = (pattern: Pattern, entry: Entry) => entry.flow === pattern.flow
  && ((pattern.rule !== undefined && entry.ruleId === pattern.rule.id) || (entry.shop === pattern.shop && (!pattern.exact || near(entry.amount, pattern.amount, 0.02))));

/** What "not a regular bill" is remembered by. */
export const patternId = ({ flow, shop }: { flow: Flow; shop: string }) => `${flow}|${shop}`;

/**
 * Rules set up in the app, plus guesses from past entries. A guess needs the same shop in each of the last three full
 * months (two while there are only two), at most five days apart and at most 25% (10%) apart in amount. Or the same
 * amount every one or two weeks. Shops visited more than twice a month need the same amount to within 2%.
 */
export const findPatterns = (ledger: Ledger, month: string): Pattern[] => {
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
      return { flow, shop, name: last.name, category: last.category, categoryKey: last.categoryKey, amount: median(entries.map((entry) => entry.amount)), day: atEnd ? 31 : Math.round(median(entries.map((entry) => dayOf(entry.date)))), exact: false, twice: false, ...extra };
    };
    // Every week or every two weeks, such as a pay cheque.
    const gaps = group.slice(1).map((entry, index) => daysBetween(group[index].date, entry.date)); const usual = median(group.map((entry) => entry.amount));
    const every = [14, 7].find((length) => group.length >= 4 && gaps.every((gap) => Math.abs(gap - length) <= 1));
    if (every && group.every((entry) => near(entry.amount, usual, flow === "made" ? 0.25 : 0.05))) { patterns.push(pattern(group, { every })); continue; }
    // Once or twice a month around the same day.
    const perMonth = recent.map((item) => group.filter((entry) => entry.date.startsWith(item)));
    const most = Math.max(...perMonth.map((entries) => entries.length));
    if (most > 8 || perMonth.some((entries) => entries.length === 0)) continue;
    const exact = most > 2; const share = exact ? 0.02 : recent.length > 2 ? 0.25 : 0.1; const used = new Set<Entry>(); const found: Entry[][] = [];
    for (const seed of perMonth[perMonth.length - 1]) {
      const run = perMonth.slice(0, -1).map((entries) => entries.find((entry) => !used.has(entry) && near(entry.amount, seed.amount, share) && dayGap(dayOf(entry.date), dayOf(seed.date)) <= 5));
      if (run.some((entry) => !entry)) continue;
      run.forEach((entry) => used.add(entry!)); found.push([...run as Entry[], seed]);
    }
    for (const run of found) patterns.push(pattern(run, { exact, twice: found.length > 1 }));
  }
  return patterns;
};

/** `guess`: found in past entries, not set up by the person. */
export interface Due { id: string; name: string; flow: Flow; category: string; categoryKey: string; amount: number; date: string; guess: boolean }

/** How long a guessed bill or payment is still expected after its day. After that it was probably cancelled. */
const GIVE_UP_DAYS = 10;

/** What still has to come in this month, by date. A date that has passed stays until the entry is there. */
export const dueThisMonth = (ledger: Ledger, today: string, patterns = findPatterns(ledger, today.slice(0, 7))): Due[] => {
  const month = today.slice(0, 7); const { start, end } = monthRange(month); const due: Due[] = [];
  const add = (pattern: Pattern, date: string) => {
    if (!pattern.rule && daysBetween(date, today) > GIVE_UP_DAYS) return;
    due.push({ id: patternId(pattern), name: pattern.name, flow: pattern.flow, category: pattern.category, categoryKey: pattern.categoryKey, amount: pattern.amount, date, guess: !pattern.rule });
  };
  for (const pattern of patterns) {
    const own = ledger.entries.filter((entry) => matches(pattern, entry));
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

// ─── This month ──────────────────────────────────────────────────────

/** Categories whose spending this month is only bills that came as planned: nothing to watch there. */
export const settledCategories = (ledger: Ledger, today: string, patterns = findPatterns(ledger, today.slice(0, 7))) => {
  const spending = flowOf(entriesIn(ledger, monthRange(today.slice(0, 7))), "spent"); const other = new Set(spending.filter((entry) => !patterns.some((pattern) => matches(pattern, entry))).map((entry) => entry.categoryKey));
  return new Set(spending.map((entry) => entry.categoryKey).filter((key) => !other.has(key)));
};

export interface Forecast { known: boolean; fullMonths: number; soFar: Totals; due: Due[]; everyday: number; expected: Totals; /** Expected spending in the categories that have a budget. */ expectedInBudget: number }

/** A budget only says something about the categories that have one. */
const budgeted = (ledger: Ledger) => { const keys = new Set(ledger.categories.filter((category) => category.flow === "spent" && category.target > 0).map((category) => category.key)); return (item: { categoryKey: string }) => keys.has(item.categoryKey); };

/** So far, plus what is known to come, plus usual everyday spending for the days that are left. */
export const forecastMonth = (ledger: Ledger, today: string): Forecast => {
  const month = today.slice(0, 7); const soFar = totalsIn(ledger, monthRange(month));
  const patterns = findPatterns(ledger, month); const due = dueThisMonth(ledger, today, patterns); const history = fullMonthsBefore(ledger, month);
  const spending = history.map((item) => flowOf(ledger.months.get(item)!, "spent"));
  const large = median(spending.map(sum)) * 0.1; const seenIn = new Map<string, Set<string>>();
  for (const entry of spending.flat()) seenIn.set(entry.shop, (seenIn.get(entry.shop) || new Set()).add(entry.date.slice(0, 7)));
  const isOneOff = (entry: Entry) => entry.amount >= large && seenIn.get(entry.shop)!.size === 1;
  const everydayIn = (keep: (entry: Entry) => boolean) => cents(Math.max(0, median(spending.map((entries) => sum(entries.filter((entry) => keep(entry) && !isOneOff(entry) && !patterns.some((pattern) => matches(pattern, entry))))))) * (daysIn(month) - dayOf(today)) / daysIn(month));
  const everyday = everydayIn(() => true);
  const coming = (flow: Flow) => sum(due.filter((item) => item.flow === flow));
  const made = cents(soFar.made + coming("made")); const spent = cents(soFar.spent + coming("spent") + everyday); const invested = cents(soFar.invested + coming("invested"));
  const inBudget = budgeted(ledger); const paid = sum(flowOf(entriesIn(ledger, monthRange(month)), "spent").filter(inBudget)); const bills = sum(due.filter((item) => item.flow === "spent" && inBudget(item)));
  const expectedInBudget = Math.min(spent, cents(paid + bills + Math.min(everyday, everydayIn(inBudget))));
  return { known: history.length >= 2, fullMonths: history.length, soFar, due, everyday, expectedInBudget, expected: { made, spent, invested, leftOver: cents(made - spent - invested) } };
};

export interface Spendable {
  budget: number; /** Spent in the categories with a budget. */ spent: number; billsDue: number; left: number; perDay: number; daysLeft: number;
  /** How many categories have a budget, whether there is also spending in others, and how much of that this month. */
  categories: number; isPartial: boolean; elsewhere: number;
}

/** The monthly budgets minus what was spent, and still has to be paid, in the categories that have one. Null without a budget. */
export const stillToSpend = (ledger: Ledger, today: string, due = dueThisMonth(ledger, today)): Spendable | null => {
  const month = today.slice(0, 7); const inBudget = budgeted(ledger);
  const own = ledger.categories.filter((category) => category.flow === "spent" && category.target > 0); const budget = cents(own.reduce((total, category) => total + category.target, 0));
  if (budget <= 0) return null;
  const spending = flowOf(entriesIn(ledger, monthRange(month)), "spent"); const spent = sum(spending.filter(inBudget));
  const billsDue = sum(due.filter((item) => item.flow === "spent" && inBudget(item)));
  const left = cents(budget - spent - billsDue); const daysLeft = daysIn(month) - dayOf(today) + 1;
  return { budget, spent, billsDue, left, perDay: cents(Math.max(0, left) / daysLeft), daysLeft, categories: own.length, isPartial: flowOf(ledger.entries, "spent").some((entry) => !inBudget(entry)), elsewhere: sum(spending.filter((entry) => !inBudget(entry))) };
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
export interface Attention { id: string; title: string; cause: string; amount: number; tone: "problem" | "notice"; filter: EntryFilter }

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Dec 28", with a space that never breaks. */
export const shortDate = (date: string) => `${MONTHS[Number(date.slice(5, 7)) - 1]}\u00a0${dayOf(date)}`;

/** At most three things worth a look this month: categories over their budget first, then by amount. */
export const needsAttention = (ledger: Ledger, today: string, patterns = findPatterns(ledger, today.slice(0, 7))): Attention[] => {
  const month = today.slice(0, 7); const range = monthRange(month); const history = fullMonthsBefore(ledger, month);
  const money = (value: number) => formatMoney(value, ledger.preferences?.baseCurrency, 0);
  const matters = (amount: number, of: number) => amount >= Math.max(ledger.minimum, Math.abs(of) * 0.05);
  const isBill = (entry: Entry) => patterns.some((pattern) => matches(pattern, entry));
  const items: Attention[] = [];

  // Amounts are always those of the whole category, the same as in Reports. Over its budget is always worth a mention;
  // above usual only when that is not just a bill that came on another day.
  const usualDays = baselinesFor(ledger, { type: "month", month }, "usual", today);
  const everyday = new Map(compareCategories(ledger, range, "spent", usualDays, (entry) => !isBill(entry)).map((category) => [category.key, category]));
  const listed = new Set<string>(); const lastOfOver = new Set<string>();
  for (const category of compareCategories(ledger, range, "spent", usualDays)) {
    const { amount: total, usual, target } = category; const rest = everyday.get(category.key);
    const overBudget = target > 0 ? cents(total - target) : 0;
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

  for (const pattern of patterns.filter((item) => item.flow === "spent" && !item.exact && !item.twice && !item.every)) {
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
