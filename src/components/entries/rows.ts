import type { Income, Transaction } from "../../types";
import { categoryKey } from "../../utils/categoryKinds";
import { formatDate, parseDateString } from "../../utils/dateUtils";
import { matchesFilter, monthRange, readFilter, shiftDays, totalsOf, type Entry, type EntryFilter, type Flow, type Ledger, type Range } from "../../utils/money";
import { addMonthsToKey } from "../../utils/recurring";

/** What the Entries screen shows, worked out without React: rows, search, filters, days and their address. */

export type EntryType = "expense" | "income";
/** One entry: how it counts (from the ledger) next to what the person typed. */
export interface Row extends Entry { key: string; type: EntryType; raw: Transaction | Income; note: string; ownAmount: number; currency?: string; text: string }
export type Sort = "newest" | "oldest" | "largest" | "smallest";
export interface ListFilter extends EntryFilter { q?: string; min?: number; max?: number; sort?: Sort }

export const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export const buildRows = (ledger: Ledger, transactions: Transaction[], income: Income[]): Row[] => {
  const raws = new Map<string, Transaction | Income>();
  transactions.forEach((item) => raws.set(`expense:${item.id}`, item)); income.forEach((item) => raws.set(`income:${item.id}`, item));
  const row = (entry: Entry, key: string, raw: Transaction | Income): Row => {
    const note = raw.notes || "";
    return { ...entry, key, type: key.startsWith("income:") ? "income" : "expense", raw, note, ownAmount: Number(raw.amount), currency: raw.currency, text: plain(`${entry.name}\n${note}\n${entry.category}`) };
  };
  const rows: Row[] = [];
  for (const entry of ledger.entries) {
    const key = `${entry.flow === "made" ? "income" : "expense"}:${entry.id}`; const raw = raws.get(key);
    if (raw && raws.delete(key)) rows.push(row(entry, key, raw));
  }
  // Entries with a broken date or amount count nowhere, but they must stay visible so that they can be repaired.
  const broken = [...raws].map(([key, raw]) => {
    const isIncome = key.startsWith("income:"); const name = (isIncome ? (raw as Income).source : (raw as Transaction).vendor) || "No name"; const category = (isIncome ? (raw as Income).category : (raw as Transaction).category_name) || "No category";
    return row({ id: raw.id, flow: isIncome ? "made" : "spent", date: "", name, shop: plain(name), category, categoryKey: categoryKey(category), amount: Number(raw.amount) || 0 }, key, raw);
  });
  return [...rows.reverse(), ...broken];
};

// ─── Search and filters ──────────────────────────────────────────────

/** Every word has to be found: in the shop, note or category, or as the start of the amount. */
const searchFor = (query: string) => {
  const words = plain(query).split(/\s+/).filter(Boolean).map((word) => {
    const number = word.replace(/^[-+$€£₹¥]+/, "").replace(/,(?=\d{3})/g, "").replace(/,(\d{0,2})$/, ".$1");
    return { word, number: /^\d+(\.\d*)?$|^\.\d+$/.test(number) ? number : null };
  });
  return (row: Row) => words.every(({ word, number }) => row.text.includes(word)
    || (number !== null && (Math.abs(row.ownAmount).toFixed(2).startsWith(number) || Math.abs(row.amount).toFixed(2).startsWith(number))));
};

const SORTS: Record<Sort, ((a: Row, b: Row) => number) | null> = {
  newest: null, oldest: null,
  largest: (a, b) => Math.abs(b.amount) - Math.abs(a.amount), smallest: (a, b) => Math.abs(a.amount) - Math.abs(b.amount),
};

/** `rows` come newest first. */
export const filterRows = (rows: Row[], { q, min, max, sort, ...filter }: ListFilter): Row[] => {
  const found = searchFor(q || "");
  const shown = rows.filter((row) => matchesFilter(row, filter) && (min === undefined || Math.abs(row.amount) >= min) && (max === undefined || Math.abs(row.amount) <= max) && found(row));
  const compare = sort && SORTS[sort];
  return sort === "oldest" ? shown.reverse() : compare ? shown.sort(compare) : shown;
};

export const readListFilter = (search: string): ListFilter => {
  const query = new URLSearchParams(search);
  const number = (name: string) => { const text = query.get(name); const value = Number(text); return text && Number.isFinite(value) && value >= 0 ? value : undefined; };
  const sort = query.get("sort") as Sort | null;
  return { ...(readFilter(search) || {}), q: query.get("q") || undefined, min: number("min"), max: number("max"), sort: sort && sort in SORTS && sort !== "newest" ? sort : undefined };
};
/** The part of the address after the path. Same names as `entriesLink`, plus q, min, max and sort. */
export const writeListFilter = (filter: ListFilter) => {
  const names = ["flow", "category", "shop", "start", "end", "q", "min", "max", "sort"] as const;
  const query = new URLSearchParams(names.filter((name) => filter[name] !== undefined && filter[name] !== "" && filter[name] !== "newest").map((name) => [name, String(filter[name])]));
  return query.size ? `?${query}` : "";
};
export const isFiltered = ({ sort: _sort, ...filter }: ListFilter) => Object.values(filter).some((value) => value !== undefined && value !== "");

/** What the rows of one kind add up to per category or shop, the largest first. Added up the same way as in Reports. */
export const topOf = (rows: Row[], flow: Flow, by: "category" | "shop") => {
  const groups = new Map<string, Row[]>();
  for (const row of rows) if (row.flow === flow) { const key = by === "shop" ? row.shop : row.categoryKey; const group = groups.get(key); if (group) group.push(row); else groups.set(key, [row]); }
  return [...groups].map(([key, group]) => ({ key, name: by === "shop" ? group[0].name : group[0].category, amount: totalsOf(group)[flow] })).sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));
};

// ─── Periods ─────────────────────────────────────────────────────────

export const PERIODS = [["this-month", "This month"], ["last-month", "Last month"], ["last-3-months", "Last 3 months"], ["this-year", "This year"], ["last-year", "Last year"]] as const;
export type PeriodId = (typeof PERIODS)[number][0];
export const periodRange = (id: PeriodId, today: string): Range => {
  const month = today.slice(0, 7); const year = Number(today.slice(0, 4));
  if (id === "this-year" || id === "last-year") { const value = id === "this-year" ? year : year - 1; return { start: `${value}-01-01`, end: `${value}-12-31` }; }
  if (id === "last-3-months") return { start: monthRange(addMonthsToKey(month, -2)).start, end: monthRange(month).end };
  return monthRange(id === "this-month" ? month : addMonthsToKey(month, -1));
};
export const periodOf = ({ start, end }: EntryFilter, today: string) => PERIODS.find(([id]) => { const range = periodRange(id, today); return range.start === start && range.end === end; })?.[0];

const show = (date: string, options: Intl.DateTimeFormatOptions) => parseDateString(date).toLocaleDateString("en", options);
export const periodLabel = ({ start, end }: EntryFilter): string => {
  const day = (date: string) => show(date, { month: "short", day: "numeric", year: "numeric" });
  if (!start && !end) return "All time";
  if (!start) return `Until ${day(end!)}`;
  if (!end) return `From ${day(start)}`;
  if (start === end) return day(start);
  const whole = monthRange(start.slice(0, 7));
  if (start === whole.start && end === whole.end) return show(start, { month: "long", year: "numeric" });
  if (start.endsWith("-01-01") && end === `${start.slice(0, 4)}-12-31`) return start.slice(0, 4);
  return `${start.slice(0, 4) === end.slice(0, 4) ? show(start, { month: "short", day: "numeric" }) : day(start)} to ${day(end)}`;
};
export const dayLabel = (date: string, today: string) => {
  if (!date) return "No date";
  if (date === today) return "Today";
  if (date === shiftDays(today, -1)) return "Yesterday";
  return show(date, { weekday: "long", month: "short", day: "numeric", ...(date.slice(0, 4) === today.slice(0, 4) ? {} : { year: "numeric" }) });
};
export const shortDay = (date: string) => (date ? show(date, { month: "short", day: "numeric", year: "numeric" }) : "No date");
export const FLOW_NAMES: Record<Flow, string> = { made: "Income", spent: "Spending", invested: "Invested" };

// ─── Days ────────────────────────────────────────────────────────────

export interface Day { date: string | null; rows: Row[]; first: number; spent: number; hasSpending: boolean }

/** Rows of one day together, with what was spent that day. Sorted by amount, all rows are one group without a date. */
export const groupDays = (rows: Row[], sort: Sort = "newest"): Day[] => {
  if (SORTS[sort]) return rows.length ? [{ date: null, rows, first: 0, spent: 0, hasSpending: false }] : [];
  const days: Day[] = [];
  rows.forEach((row, index) => {
    let day = days[days.length - 1];
    if (!day || day.date !== row.date) days.push(day = { date: row.date, rows: [], first: index, spent: 0, hasSpending: false });
    day.rows.push(row);
    if (row.flow === "spent") { day.spent = Math.round((day.spent + row.amount) * 100) / 100; day.hasSpending = true; }
  });
  return days;
};

// ─── Which part of a long list is on screen ──────────────────────────

export interface Sizes { head: number; row: number; gap: number }
export interface Layout { tops: number[]; height: number }
export const layoutDays = (days: Day[], { head, row, gap }: Sizes): Layout => {
  const tops: number[] = []; let height = 0;
  for (const day of days) { tops.push(height); height += (day.date === null ? 0 : head) + day.rows.length * row + gap; }
  return { tops, height };
};

export interface Slice { day: number; from: number; to: number }
/** The rows between two heights, per day. `to` is not included. */
export const visibleSlices = (days: Day[], { tops }: Layout, { head, row }: Sizes, top: number, bottom: number): Slice[] => {
  let low = 0; let high = days.length - 1;
  while (low < high) { const middle = Math.ceil((low + high) / 2); if (tops[middle] <= top) low = middle; else high = middle - 1; }
  const slices: Slice[] = [];
  for (let day = low; day < days.length && tops[day] < bottom; day++) {
    const start = tops[day] + (days[day].date === null ? 0 : head); const count = days[day].rows.length;
    const from = Math.min(count, Math.max(0, Math.floor((top - start) / row))); const to = Math.max(from, Math.min(count, Math.ceil((bottom - start) / row)));
    slices.push({ day, from, to });
  }
  return slices;
};
export const dayOfIndex = (days: Day[], index: number) => {
  let low = 0; let high = days.length - 1;
  while (low < high) { const middle = Math.ceil((low + high) / 2); if (days[middle].first <= index) low = middle; else high = middle - 1; }
  return low;
};

export const todayOf = (now = new Date()) => formatDate(now);
