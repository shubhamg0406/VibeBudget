import type { SetAside } from "../types";
import { categoryKey } from "./categoryKinds.js";
import { buildDateForMonth, addMonthsToKey, listMonthsInclusive } from "./recurring.js";
import type { Entry, Ledger } from "./money.js";

/**
 * Costs that do not come every month, and the money set aside for them each month.
 *
 * The rule: each month before the due month sets aside an equal part of what is still needed. The due month already
 * saves for the next time. When the cost is paid, everything saved for it is used; what is left over goes back, and
 * what is missing is ordinary spending. A cost that is not paid keeps its money until the person says "not this time".
 *
 * Only the plan is saved. The rest is worked out here from the entries, month by month, so it cannot drift. For each
 * cost: saved at the start + set aside = used + given back + kept + still reserved. "Kept" is money the person already
 * had before the plan: it was never taken off Left to spend, so it does not come back there.
 */

const cents = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const monthOf = (date: string) => date.slice(0, 7);
const dayOf = (date: string) => Number(date.slice(8, 10));
const monthsBetween = (from: string, to: string) => (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7));
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
const later = (date: string, months: number, day: number) => { const month = addMonthsToKey(monthOf(date), months); return buildDateForMonth(Number(month.slice(0, 4)), Number(month.slice(5, 7)), day); };

export type GivenBackReason = "off" | "less" | "skipped" | "unused" | "taken";
export interface Payment { entry: Entry; /** How much of it came from the money set aside. */ used: number; due: string; /** The person chose this purchase. */ chosen: boolean }
export interface MonthOfCost { month: string; setAside: number; used: number; givenBack: number; kept: number; reserved: number }
export interface Cost {
  item: SetAside; id: string; name: string; category: string; categoryKey: string; kind: SetAside["kind"];
  /** The plan that holds now. */ amount: number; every: SetAside["every"]; due: string; /** For a goal without a day. */ monthly: number; /** A goal with all its money. */ isReached: boolean;
  /** For the next payment, and for the one after that. */ saved: number; ahead: number; /** Purchases already paid towards this time. */ paid: number;
  /** This month. */ setAside: number; used: number; givenBack: number; /** Money from before the plan that is no longer part of it. */ kept: number; reason: GivenBackReason | null;
  /** The month in which saving starts again, when this month needs nothing. */ startsAgain: string | null;
  state: "saving" | "due" | "off" | "done"; payments: Payment[]; /** Shops it was paid at, so that a new shop name is known too. */ shops: Set<string>; months: MonthOfCost[];
}
export interface SetAsideNow { costs: Cost[]; /** Everything for this month. */ setAside: number; used: number; givenBack: number; reserved: number; /** How much of each entry was paid from money set aside. */ usedFor: Map<Entry, number> }

/** How many months early a bill can come and still be this one. Always less than half the way to the one before. */
const earlyMonths = (every: number) => (every === 3 ? 1 : every === 6 ? 2 : 3);
/** For how many days after its day a cost stays in Coming up. After that Home asks about it. */
export const ASK_AFTER_DAYS = 30;

const isMonth = (value: unknown): value is string => typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
const isDay = (value: unknown): value is string => typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(value);
export const readSetAside = (list: unknown): SetAside[] => (Array.isArray(list) ? list as SetAside[] : []).filter((item) => item && typeof item.id === "string" && !item.removed
  && isMonth(item.start) && (isDay(item.due) || (item.kind === "goal" && !item.due)) && Number.isFinite(item.amount) && item.amount > 0);

/** The later change to each cost wins, so two devices do not wipe each other's costs. */
export const mergeSetAside = (theirs: SetAside[] | undefined, ours: SetAside[] | undefined): SetAside[] => {
  const merged = new Map<string, SetAside>();
  for (const item of [...(Array.isArray(theirs) ? theirs : []), ...(Array.isArray(ours) ? ours : [])]) { const known = merged.get(item.id); if (!known || (item.updated || "") >= (known.updated || "")) merged.set(item.id, item); }
  return [...merged.values()];
};

/** Works out one cost up to and including `until`. `taken` holds the entries that already belong to another cost. */
const follow = (ledger: Ledger, item: SetAside, until: string, taken: Set<Entry>, chosenElsewhere: Set<string>): Cost => {
  const key = categoryKey(item.category); const shops = new Set(item.shops || []); const marks = item.marks || {}; const isBill = item.kind === "bill"; const isGoal = item.kind === "goal";
  let monthly = item.monthly || 0; let amount = item.amount; let every = item.every; let due = item.due; let day = dayOf(due); let begin = item.start;
  let saved = cents(Math.max(0, item.saved || 0)); let ahead = 0; let isDone = false;
  // The part of `saved` that was there before the plan. It is used first.
  let own = saved; const payments: Payment[] = []; const months: MonthOfCost[] = [];
  // Bought before the plan began: nothing was saved yet, but there is less to save for.
  const before = ledger.entries.filter((entry) => entry.flow === "spent" && entry.amount > 0 && monthOf(entry.date) < item.start && marks[entry.id] === true && !taken.has(entry));
  let paid = cents(before.reduce((total, entry) => total + entry.amount, 0));
  for (const entry of before) { taken.add(entry); payments.push({ entry, used: 0, due, chosen: true }); }
  let setAside = 0; let used = 0; let givenBack = 0; let kept = 0; let reason: GivenBackReason | null = null; let month = item.start;

  const giveBack = (value: number, why: GivenBackReason) => {
    const stays = Math.min(own, value); const back = cents(value - stays); own = 0; kept = cents(kept + stays);
    if (back > 0) { givenBack = cents(givenBack + back); reason = why; }
  };
  const next = () => {
    if (!every) { isDone = true; saved = 0; return; }
    begin = monthOf(due); due = later(due, every, day); saved = ahead; ahead = 0; paid = 0; move();
  };
  const move = () => { for (const change of item.changes || []) if (change.from <= month && change.move?.[0] === due) { due = change.move[1]; day = dayOf(due); } };
  const isNew = (entry: Entry) => !ledger.entries.some((other) => other !== entry && other.shop === entry.shop && other.flow === "spent" && other.amount > 0 && other.date < entry.date && daysBetween(other.date, entry.date) <= 60);
  const belongs = (entry: Entry) => {
    if (entry.flow !== "spent" || entry.amount <= 0 || taken.has(entry) || marks[entry.id] === false) return false;
    if (marks[entry.id] === true) return true;
    if (chosenElsewhere.has(entry.id)) return false;
    if (isGoal) return false;
    if (!isBill) return entry.categoryKey === key && month >= addMonthsToKey(monthOf(due), -1);
    if (month < addMonthsToKey(monthOf(due), -earlyMonths(every))) return false;
    // A much smaller purchase at the same shop is something else.
    if (shops.has(entry.shop)) return entry.amount >= amount / 2;
    // A bill under a new shop name: same category, about the same amount, about the right day, and a shop that is not used all the time.
    const gap = daysBetween(due, entry.date);
    return entry.categoryKey === key && Math.abs(entry.amount - amount) <= amount * 0.25 && gap >= -20 && gap <= 45 && isNew(entry);
  };

  for (month of listMonthsInclusive(item.start, until)) {
    setAside = 0; used = 0; givenBack = 0; kept = 0; reason = null;
    for (const change of item.changes || []) if (change.from <= month) { amount = change.amount; every = change.every; if (isGoal) { due = change.due ?? due; monthly = change.monthly ?? monthly; } }
    move();
    const isOff = item.off !== undefined && item.off <= month;
    if (!isDone && !isGoal) {
      // Purchases: what was not used by the end of the due month goes back.
      while (!isBill && !isDone && month > monthOf(due)) { giveBack(saved, "unused"); next(); }
      // A bill nobody answered for: its money stays, and counts for the next one.
      while (isBill && every && month > monthOf(due) && month >= addMonthsToKey(monthOf(later(due, every, day)), -earlyMonths(every))) { ahead = cents(ahead + saved); next(); }
    }
    if (!isDone) {
      if (!isOff && isGoal) {
        // A skipped month or another amount: the months that are left share the rest.
        const need = cents(Math.max(0, amount - paid - saved)); setAside = cents(Math.min(need, Math.max(0, item.months?.[month] ?? goalMonthly(need, due, monthly, month)))); saved = cents(saved + setAside);
      } else if (!isOff) {
        if (month < monthOf(due)) { if (month >= begin) { setAside = cents(Math.max(0, amount - paid - saved) / monthsBetween(month, monthOf(due))); saved = cents(saved + setAside); } }
        else if (every) { setAside = cents(Math.max(0, amount - ahead) / monthsBetween(month, monthOf(later(due, every, day)))); ahead = cents(ahead + setAside); }
      }
      if (!isOff || item.off === month) for (const entry of ledger.months.get(month) || []) {
        if (isDone || !belongs(entry)) continue;
        const part = cents(Math.min(saved, entry.amount)); used = cents(used + part); saved = cents(saved - part); own = cents(Math.max(0, own - part)); taken.add(entry);
        payments.push({ entry, used: part, due, chosen: marks[entry.id] === true });
        if (isBill) { shops.add(entry.shop); giveBack(saved, "less"); next(); } else paid = cents(paid + entry.amount);
      }
      if (isGoal && !isOff && (item.out?.[month] || 0) > 0) {
        // Money set aside here goes first, and comes back to Left to spend. Money from before does not.
        const taken = cents(Math.min(saved, item.out![month])); const back = cents(Math.min(taken, saved - own)); saved = cents(saved - taken); own = cents(own - (taken - back)); kept = cents(kept + taken - back);
        if (back > 0) { givenBack = cents(givenBack + back); reason = "taken"; }
      }
      if (isGoal && !isOff && item.finished === month) {
        // Used for a purchase in the entries, or for something that is not in the app.
        if (payments.length > 0) giveBack(saved, "less"); else { used = cents(used + saved); own = 0; }
        saved = 0; isDone = true;
      }
      if (!isDone && !isGoal && item.skipped?.[due] === month) { giveBack(saved, "skipped"); next(); }
      if (isOff) { giveBack(cents(saved + ahead), "off"); saved = 0; ahead = 0; }
    }
    months.push({ month, setAside, used, givenBack, kept, reserved: cents(saved + ahead) });
    if (isOff) break;
  }
  // A cost that ended earlier has nothing to say about this month.
  if (months.length === 0 || months[months.length - 1].month !== until) { setAside = 0; used = 0; givenBack = 0; kept = 0; reason = null; }
  const state = item.off !== undefined && item.off <= until ? "off" : isDone ? "done" : !isGoal && until >= monthOf(due) ? "due" : "saving";
  return { item, id: item.id, name: item.name, category: item.category, categoryKey: key, kind: item.kind, amount, every, due, monthly, isReached: isGoal && state === "saving" && saved + paid >= amount - 0.005, saved, ahead, paid, setAside, used, givenBack, kept, reason,
    startsAgain: state === "saving" && until < begin ? begin : null, state, payments, shops, months };
};

const known = new WeakMap<Ledger, Map<string, SetAsideNow>>();
/** All costs as they stand in the month of `today`. */
export const setAsideNow = (ledger: Ledger, today: string): SetAsideNow => {
  const month = monthOf(today); const cached = known.get(ledger)?.get(month); if (cached) return cached;
  const taken = new Set<Entry>(); const items = ledger.setAside; const chosen = new Map(items.map((item) => [item.id, new Set(Object.keys(item.marks || {}).filter((id) => item.marks![id]))]));
  // Bills first, so that travel insurance is not taken for a purchase for the trip.
  const costs = [...items].filter((item) => item.start <= month).sort((a, b) => Number(a.kind !== "bill") - Number(b.kind !== "bill") || a.id.localeCompare(b.id))
    .map((item) => follow(ledger, item, month, taken, new Set([...chosen].filter(([id]) => id !== item.id).flatMap(([, ids]) => [...ids]))));
  const usedFor = new Map<Entry, number>(); for (const cost of costs) for (const { entry, used } of cost.payments) usedFor.set(entry, used);
  const total = (read: (cost: Cost) => number) => cents(costs.reduce((sum, cost) => sum + read(cost), 0));
  const result = { costs, usedFor, setAside: total((cost) => cost.setAside), used: total((cost) => cost.used), givenBack: total((cost) => cost.givenBack), reserved: total((cost) => cost.saved + cost.ahead) };
  known.set(ledger, (known.get(ledger) || new Map()).set(month, result)); return result;
};

/** Costs that still count: neither turned off nor finished. */
export const isActive = (cost: Cost) => cost.state === "saving" || cost.state === "due";
/** Whether a cost already stands for the bills of this shop, also under an earlier name. */
export const coveredBy = (now: SetAsideNow, shop: string) => now.costs.find((cost) => isActive(cost) && cost.kind === "bill" && cost.shops.has(shop));

export interface CostDue { cost: Cost; amount: number; /** How much of it is already set aside. */ covered: number }
/** What is still to be paid this month, or was due in the last days. */
export const costsDue = (ledger: Ledger, today: string): CostDue[] => setAsideNow(ledger, today).costs.flatMap((cost) => {
  if (cost.state !== "due" || daysBetween(cost.due, today) > (cost.kind === "bill" ? ASK_AFTER_DAYS : 0)) return [];
  const amount = cents(Math.max(0, cost.amount - cost.paid)); return amount > 0 ? [{ cost, amount, covered: cents(Math.min(cost.saved, amount)) }] : [];
});
/** Bills that should have been paid a month ago. Their money stays reserved until the person says what happened. */
export const costsToAskAbout = (ledger: Ledger, today: string) => setAsideNow(ledger, today).costs.filter((cost) => cost.state === "due" && cost.kind === "bill" && daysBetween(cost.due, today) > ASK_AFTER_DAYS);

/** What a goal takes this month: an equal part for each month up to its last one, or its fixed amount. Nothing once its month has passed. `after` leaves out that many months from now. */
export const goalMonthly = (need: number, due: string, monthly: number, month: string, after = 0) => {
  if (!due) return Math.min(monthly, need);
  const months = monthsBetween(month, monthOf(due)) + 1 - after; return months > 0 ? cents(need / months) : 0;
};
/** The month in which a goal with a fixed amount is reached, counted from `month`, or later when that month is already done. */
export const goalReachedIn = (need: number, monthly: number, month: string, after = 0) => addMonthsToKey(month, Math.max(0, Math.min(1200, Math.ceil(need / monthly - 1e-9))) - 1 + after);

/** The same plan in another currency. `rate` is what one unit of the old one is worth. */
export const convertSetAside = (list: SetAside[] | undefined, rate: number, updated: string): SetAside[] | undefined => list?.map((item) => {
  if (!item || item.removed) return item;
  const by = (value: number) => cents(value * rate); const each = (values?: Record<string, number>) => values && Object.fromEntries(Object.entries(values).map(([month, value]) => [month, by(value)]));
  return { ...item, updated, amount: by(item.amount), ...(item.saved ? { saved: by(item.saved) } : {}), ...(item.monthly ? { monthly: by(item.monthly) } : {}), ...(item.months ? { months: each(item.months) } : {}), ...(item.out ? { out: each(item.out) } : {}),
    ...(item.changes ? { changes: item.changes.map((change) => ({ ...change, amount: by(change.amount), ...(change.monthly ? { monthly: by(change.monthly) } : {}) })) } : {}) };
});

/** What a new cost would take each month, before it is saved. One that is due now is only saved for from the next time on. */
export const monthlyFor = (amount: number, saved: number, due: string, month: string, every: number) => {
  const months = monthsBetween(month, monthOf(due)); return months > 0 ? cents(Math.max(0, amount - saved) / months) : every ? cents(amount / every) : 0;
};
