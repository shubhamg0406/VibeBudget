import type { ExpenseCategory, Income, IncomeCategory, Transaction } from "../types";
import type { EntryKind, ImportSwitches, SheetConnection, SheetEntry, SheetReading, SheetState } from "./types";
import { clean, key } from "../tables/values";
import { categoryKey, suggestKind, type CategoryKind, type CategoryKinds } from "../utils/categoryKinds";
import { sameCategory, STARTING_CATEGORIES } from "../utils/startingCategories";

/**
 * Compares a sheet with the budget. Sheet rows have no id, so a row is known by its content plus
 * how often that content has come up so far. Both go into the id of the saved entry: reading the
 * same sheet again leads to the same ids, and two identical purchases on one day stay two entries.
 */

const hash = (text: string) => {
  // cyrb53, run twice with different seeds.
  const run = (seed: number) => {
    let a = 0xdeadbeef ^ seed; let b = 0x41c6ce57 ^ seed;
    for (let index = 0; index < text.length; index += 1) { const code = text.charCodeAt(index); a = Math.imul(a ^ code, 2654435761); b = Math.imul(b ^ code, 1597334677); }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
  };
  return run(1) + run(2);
};

const content = (entry: SheetEntry) => [entry.kind, entry.date, clean(entry.name), entry.amount.toFixed(2), clean(entry.category), clean(entry.notes), entry.currency || ""].join("\u0001");
/** Marks every entry of one sheet. A file has no address, so there its content is the mark. */
export const sheetTag = (spreadsheetId: string) => `gs-${hash(spreadsheetId).slice(0, 12)}`;
export const fileTag = (reading: SheetReading) => `file-${hash(reading.entries.map(content).join("\u0002")).slice(0, 12)}`;

const withIds = (entries: SheetEntry[], tag: string) => {
  const seen = new Map<string, number>();
  return entries.map((entry) => {
    const text = content(entry); const nth = (seen.get(text) || 0) + 1; seen.set(text, nth);
    return { entry, id: `${tag}-${hash(text)}-${nth}` };
  });
};

export interface Budget { transactions: Transaction[]; income: Income[]; expenseCategories: ExpenseCategory[]; incomeCategories: IncomeCategory[] }

export interface PlanInput {
  reading: SheetReading; budget: Budget; switches: ImportSwitches; addLookalikes: boolean; source: "google_sheet" | "csv";
  /** Rows of this sheet that were deleted in the app. Ignored for a first import. */
  deletedIds?: Set<string>;
  connection?: SheetConnection | null;
  normalizeName?: (name: string) => string;
  /** Set when the sheet's amounts are not in the main currency. */
  currency?: string;
  /** This is not the sheet that was connected before, for example a newer copy of it. */
  isNewSheet?: boolean;
  /** Take out entries of the older version that match no row. */
  removeOlder?: boolean;
  /** Delete starting categories that nothing uses. */
  removeUnused?: boolean;
  /** Which categories are known to be spending or invested, and what was chosen on this review. */
  kinds?: CategoryKinds; kindChoices?: Record<string, CategoryKind>;
}

export interface EntryValues { date: string; name: string; amount: number; category: string; notes: string; currency?: string }
export interface EntryChange { kind: EntryKind; before?: EntryValues; after?: EntryValues }

export interface SheetPlan {
  tag: string; title: string; isFirstImport: boolean;
  transactions: Transaction[]; income: Income[];
  hide: { transactions: string[]; income: string[] };
  /** Rows of the sheet that should be stored already. The import checks that they are. */
  stored: { transactions: string[]; income: string[] };
  newCategories: { expense: ExpenseCategory[]; income: IncomeCategory[] };
  targets: Array<{ kind: EntryKind; category: ExpenseCategory; oldTarget: number }>;
  categoryMap: SheetConnection["categoryMap"];
  added: number; changed: number; removed: number; unchanged: number;
  /** The entries behind those counts, with old and new values. */
  changes: { added: EntryChange[]; changed: EntryChange[]; removed: EntryChange[] };
  lookalikes: number; deletedInApp: number;
  /** Entries of an earlier sheet or of the older Google Sheets version that now follow their row here, and older ones that match none. */
  linked: number; olderUnmatched: number;
  /** Reasons to stop and ask before removing entries. */
  warnings: string[];
  /** Starting categories without a target that would have no entry after this import and are not in the sheet. */
  unusedCategories: Record<EntryKind, ExpenseCategory[]>;
  /** Those of them that this import deletes. */
  deleteCategories: Record<EntryKind, ExpenseCategory[]>;
  /** Expense categories of the sheet that were not reviewed before, and how each would count. */
  kindReview: Array<{ key: string; name: string; kind: CategoryKind }>;
  /** Kinds to remember: new ones, and ones the sheet changed. A choice made in the app is never among them. */
  kinds: CategoryKinds;
}

const FALLBACK: Record<EntryKind, string> = { expense: "Misc.", income: "Other" };
const looks = (kind: EntryKind, date: string, name: string, amount: number) => [kind, date, key(name), Number(amount).toFixed(2)].join("\u0001");
const plain = ({ date, name, amount, category, notes, currency }: EntryValues): EntryValues => ({ date, name, amount: Number(amount), category, notes, ...(currency ? { currency } : {}) });

// ── The older version ──
// It named each entry after the content of its row, so a row is still recognised after the entry was edited in the app.
const olderHash = (value: string) => {
  let result = 2166136261;
  for (let index = 0; index < value.length; index += 1) { result ^= value.charCodeAt(index); result = Math.imul(result, 16777619); }
  return (result >>> 0).toString(36);
};
const olderId = (kind: EntryKind, item: EntryValues, category = item.category) =>
  `sheet-${kind}-${olderHash([item.date, ...[item.name, Number(item.amount).toFixed(2), category, item.notes].map((text) => text.trim().replace(/\s+/g, " ").toLowerCase())].join("|"))}`;
const isOlder = (item: { id: string; source?: string; sourceId?: string }) => !item.id.startsWith("gs-") && (item.source === "google_sheet" || /^sheet-(expense|income)-/.test(item.sourceId || ""));

/** Finds which new row an old one turned into: they still share most fields. The closest kind of match goes first. */
const PAIR_BY: Array<(item: EntryValues) => string> = [
  (item) => [item.date, key(item.name), Number(item.amount).toFixed(2)].join("\u0001"), (item) => [item.date, key(item.name)].join("\u0001"),
  (item) => [item.date, Number(item.amount).toFixed(2)].join("\u0001"), (item) => [key(item.name), Number(item.amount).toFixed(2), key(item.category)].join("\u0001"),
];
const daysApart = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;
const pairUp = <T extends EntryValues, R extends { entry: SheetEntry }>(before: T[], after: R[], sameDay = false): Map<R, T> => {
  const pairs = new Map<R, T>(); const used = new Set<T>();
  // Between two sheets only the same day counts: rent in December and in January are two entries.
  for (const by of sameDay ? PAIR_BY.slice(0, 3) : PAIR_BY) {
    const waiting = new Map<string, R[]>();
    for (const row of after) if (!pairs.has(row)) { const id = by(row.entry); waiting.set(id, [...(waiting.get(id) || []), row]); }
    for (const item of before) {
      if (used.has(item)) continue;
      const options = waiting.get(by(item)) || []; const index = options.findIndex((row) => daysApart(item.date, row.entry.date) <= 31);
      if (index >= 0) { pairs.set(options.splice(index, 1)[0], item); used.add(item); }
    }
  }
  return pairs;
};
const plural = (count: number, one: string, many: string) => `${count.toLocaleString("en")} ${count === 1 ? one : many}`;

export const planImport = ({ reading, budget, switches, addLookalikes, source, deletedIds = new Set(), connection, normalizeName = clean, currency, removeOlder, removeUnused, isNewSheet, kinds: knownKinds = {}, kindChoices = {} }: PlanInput): SheetPlan => {
  const tag = source === "csv" ? fileTag(reading) : sheetTag(reading.spreadsheetId);
  const isSheet = source === "google_sheet";
  const isFirstImport = !isSheet || !connection?.lastRefreshAt;
  const isOwn = (id: string) => id.startsWith(`${tag}-`);
  const kinds = (["expense", "income"] as const).filter((kind) => switches[kind === "expense" ? "expenses" : "income"]);

  // ── Categories ──
  const current: Record<EntryKind, ExpenseCategory[]> = { expense: budget.expenseCategories, income: budget.incomeCategories };
  const created: Record<EntryKind, ExpenseCategory[]> = { expense: [], income: [] };
  const categoryMap: SheetConnection["categoryMap"] = {};
  const known = connection?.categoryMap || {};
  const mapKey = (kind: EntryKind, name: string) => `${kind}:${key(normalizeName(name))}`;
  const find = (kind: EntryKind, name: string) => {
    const linkedId = known[mapKey(kind, name)]?.id;
    return current[kind].find((item) => item.id === linkedId) || [...current[kind], ...created[kind]].find((item) => key(item.name) === key(normalizeName(name)));
  };
  const findOrCreate = (kind: EntryKind, name: string) => {
    const existing = find(kind, name);
    if (existing) return existing;
    const category = { id: `cat-${hash(mapKey(kind, name))}`, name: normalizeName(name), target_amount: 0 };
    created[kind].push(category);
    return category;
  };
  const targets: SheetPlan["targets"] = [];
  if (switches.categories) for (const { kind, name, target } of reading.categories) {
    const before = known[mapKey(kind, name)];
    // Seen at the last import and gone now: it was deleted in the app, so leave it out.
    if (before && !find(kind, name)) { categoryMap[mapKey(kind, name)] = before; continue; }
    const category = findOrCreate(kind, name);
    const useTarget = switches.targets && target !== null;
    categoryMap[mapKey(kind, name)] = { id: category.id, target: useTarget ? target : before?.target ?? null };
    // A target that did not change in the sheet stays as it was set in the app.
    if (!useTarget || (before && before.target === target) || category.target_amount === target) continue;
    if (created[kind].includes(category)) category.target_amount = target!;
    else if (!targets.some((item) => item.category.id === category.id)) targets.push({ kind, category: { ...category, target_amount: target! }, oldTarget: category.target_amount });
  }
  for (const [name, value] of Object.entries(known)) categoryMap[name] ??= value;

  // ── Entries ──
  const existing = { expense: budget.transactions.map((item) => ({ id: item.id, date: item.date, name: item.vendor, amount: item.amount, category: item.category_name, notes: item.notes || "", source: item.import_source, sourceId: item.source_id, currency: item.currency })),
    income: budget.income.map((item) => ({ id: item.id, date: item.date, name: item.source, amount: item.amount, category: item.category, notes: item.notes || "", source: item.import_source, sourceId: item.source_id, currency: item.currency })) };
  const plan: SheetPlan = {
    tag, title: reading.title, isFirstImport, transactions: [], income: [], hide: { transactions: [], income: [] }, stored: { transactions: [], income: [] }, newCategories: created, targets, categoryMap,
    added: 0, changed: 0, removed: 0, unchanged: 0, changes: { added: [], changed: [], removed: [] }, lookalikes: 0, deletedInApp: 0, linked: 0, olderUnmatched: 0, warnings: [], unusedCategories: { expense: [], income: [] }, deleteCategories: { expense: [], income: [] }, kindReview: [], kinds: {},
  };
  const sheetRows = withIds(reading.entries, tag);
  for (const kind of kinds) {
    const hide = kind === "expense" ? plan.hide.transactions : plan.hide.income;
    type Existing = typeof existing.expense[number];
    const own = existing[kind].filter((item) => isOwn(item.id));
    const ownIds = new Set(own.map((item) => item.id));
    const byLooks = (items: Existing[]) => { const found = new Map<string, Existing[]>(); for (const item of items) { const same = looks(kind, item.date, item.name, item.amount); found.set(same, [...(found.get(same) || []), item]); } return found; };
    const older = new Set(isSheet ? existing[kind].filter((item) => !isOwn(item.id) && isOlder(item)) : []);
    // Entries of another Google Sheet. At the first import of this one, those it holds too move over to it.
    const moving = new Set(isSheet && isFirstImport ? existing[kind].filter((item) => !isOwn(item.id) && item.id.startsWith("gs-")) : []);
    const rows = sheetRows.filter(({ entry }) => entry.kind === kind);
    const rowIds = new Set(rows.map(({ id }) => id));
    let waiting = rows.filter(({ id }) => {
      if (ownIds.has(id)) { plan.unchanged += 1; plan.stored[kind === "expense" ? "transactions" : "income"].push(id); return false; }
      if (!isFirstImport && deletedIds.has(id)) { plan.deletedInApp += 1; return false; }
      return true;
    });
    const save = (id: string, item: EntryValues, category: ExpenseCategory) => {
      const shared = { id, date: item.date, amount: item.amount, currency: item.currency || currency, category_id: category.id, notes: item.notes, import_source: source, source_id: tag };
      if (kind === "expense") plan.transactions.push({ ...shared, vendor: item.name, category_name: category.name });
      else plan.income.push({ ...shared, source: item.name, category: category.name });
      return plain({ ...item, currency: shared.currency, category: category.name });
    };
    const categoryOf = (entry: SheetEntry) => findOrCreate(kind, clean(entry.category) || FALLBACK[kind]);

    // ── Entries of an earlier sheet or version take over the id of their row, so there is never a second copy ──
    /** `keepApp`: the app's values win. Otherwise the sheet's do, and the review shows what that changes. */
    const link = (id: string, entry: SheetEntry, match: Existing, keepApp: boolean) => {
      older.delete(match); moving.delete(match); hide.push(match.id); plan.linked += 1;
      if (keepApp) { save(id, match, find(kind, match.category) || findOrCreate(kind, match.category || FALLBACK[kind])); return; }
      const after = save(id, { ...entry, notes: entry.notes || match.notes, currency: entry.currency || match.currency }, categoryOf(entry));
      plan.changed += 1; plan.changes.changed.push({ kind, before: plain(match), after });
    };
    const differs = (entry: SheetEntry, match: Existing) => key(normalizeName(entry.category)) !== key(match.category) || (entry.notes !== "" && key(entry.notes) !== key(match.notes));
    if (moving.size > 0) {
      const linkedBefore = plan.linked;
      const days = rows.map(({ entry }) => entry.date).sort();
      const shared = [...moving].filter((item) => item.date >= days[0] && item.date <= days[days.length - 1]).length;
      // The same row in both sheets, even when the entry was edited in the app since.
      const byRow = new Map<string, Existing[]>();
      for (const item of moving) { const row = item.id.split("-").slice(2).join("-"); byRow.set(row, [...(byRow.get(row) || []), item]); }
      waiting = waiting.filter(({ id, entry }) => { const match = byRow.get(id.slice(tag.length + 1))?.shift(); if (match) link(id, entry, match, true); return !match; });
      const same = byLooks([...moving]);
      waiting = waiting.filter(({ id, entry }) => { const match = same.get(looks(kind, entry.date, entry.name, entry.amount))?.shift(); if (match) link(id, entry, match, !differs(entry, match)); return !match; });
      // Closest matches only when this is clearly a copy of that sheet.
      if (plan.linked - linkedBefore >= shared / 2) {
        const pairs = pairUp([...moving], waiting, true);
        waiting = waiting.filter((row) => { const match = pairs.get(row); if (match) link(row.id, row.entry, match, false); return !match; });
      }
    }
    if (older.size > 0) {
      const byOlderId = new Map<string, Existing[]>();
      for (const item of older) { const id = (item.sourceId || "").replace(/^(sheet-\w+-\w+)-\d+$/, "$1"); if (/^sheet-/.test(id)) byOlderId.set(id, [...(byOlderId.get(id) || []), item]); }
      waiting = waiting.filter(({ id, entry }) => {
        const match = [entry.category, normalizeName(entry.category)].flatMap((category) => byOlderId.get(olderId(kind, entry, category)) || []).find((item) => older.has(item));
        if (match) link(id, entry, match, true);
        return !match;
      });
      const same = byLooks([...older]);
      waiting = waiting.filter(({ id, entry }) => {
        const match = same.get(looks(kind, entry.date, entry.name, entry.amount))?.shift();
        if (!match) return true;
        // Still exactly as the older version saved it, so a difference comes from the sheet.
        const untouched = (match.sourceId || "").startsWith(olderId(kind, match));
        link(id, entry, match, !(untouched && differs(entry, match)));
        return false;
      });
      if (isFirstImport) {
        const pairs = pairUp([...older], waiting, isNewSheet);
        waiting = waiting.filter((row) => { const match = pairs.get(row); if (match) link(row.id, row.entry, match, false); return !match; });
      }
      plan.olderUnmatched += older.size;
      if (removeOlder) for (const item of older) { hide.push(item.id); plan.removed += 1; plan.changes.removed.push({ kind, before: plain(item) }); }
    }

    // ── New rows, and rows that left the sheet ──
    const linked = new Set(hide);
    const others = byLooks(existing[kind].filter((item) => !isOwn(item.id) && !older.has(item) && !linked.has(item.id)));
    const fresh = waiting.filter(({ entry }) => {
      const same = others.get(looks(kind, entry.date, entry.name, entry.amount));
      if (!same?.length) return true;
      same.shift(); plan.lookalikes += 1;
      return addLookalikes;
    });
    const gone = isSheet ? own.filter((item) => !rowIds.has(item.id)) : [];
    hide.push(...gone.map((item) => item.id));
    const edited = pairUp(gone, fresh); const kept = new Set(edited.values());
    for (const row of fresh) {
      const after = save(row.id, row.entry, categoryOf(row.entry)); const before = edited.get(row);
      if (before) plan.changes.changed.push({ kind, before: plain(before), after }); else plan.changes.added.push({ kind, after });
    }
    for (const item of gone) if (!kept.has(item)) plan.changes.removed.push({ kind, before: plain(item) });
    const removed = gone.length - edited.size;
    plan.changed += edited.size; plan.removed += removed; plan.added += fresh.length - edited.size;
    const [one, many] = kind === "expense" ? ["expense", "expenses"] : ["income entry", "income entries"];
    if (own.length > 0 && rows.length === 0) plan.warnings.push(`No ${many} were found in the sheet this time. The tab may be missing, renamed or empty. All ${plural(own.length, one, many)} from this sheet would be removed.`);
    else if (removed > Math.max(5, own.length * 0.1)) plan.warnings.push(`${plural(removed, one, many)} of the ${own.length.toLocaleString("en")} that came from this sheet would be removed. That is more than usual.`);
  }
  if (!isFirstImport && plan.removed > 0) for (const tab of connection!.tabs) {
    if (!reading.lists.some((list) => list.tabTitle === tab.title && list.count > 0)) plan.warnings.push(`The ${tab.title} tab was there at the last import and is missing or empty now.`);
  }
  for (const kind of ["expense", "income"] as const) {
    const hidden = new Set(kind === "expense" ? plan.hide.transactions : plan.hide.income);
    const left = kind === "expense" ? budget.transactions.map((item) => ({ id: item.id, category_id: item.category_id, name: item.category_name })) : budget.income.map((item) => ({ id: item.id, category_id: item.category_id, name: item.category }));
    const saved = kind === "expense" ? plan.transactions.map((item) => ({ category_id: item.category_id, name: item.category_name })) : plan.income.map((item) => ({ category_id: item.category_id, name: item.category }));
    const inUse = [...left.filter((item) => !hidden.has(item.id)), ...saved];
    const ids = new Set(inUse.map((item) => item.category_id));
    const names = new Set([...inUse.map((item) => item.name), ...reading.categories.filter((item) => item.kind === kind).map((item) => normalizeName(item.name)), ...reading.entries.filter((item) => item.kind === kind).map((item) => normalizeName(item.category))].map(key));
    plan.unusedCategories[kind] = current[kind].filter((item) => !item.target_amount && !ids.has(item.id) && !names.has(key(item.name)) && STARTING_CATEGORIES[kind].some((name) => sameCategory(name, item.name)));
    if (removeUnused) plan.deleteCategories[kind] = plan.unusedCategories[kind];
  }
  if (switches.categories) for (const { kind, name, group } of reading.categories) {
    if (kind !== "expense") continue;
    // A category that was renamed in the app goes by its name there.
    const own = find(kind, name)?.name || normalizeName(name); const id = categoryKey(own); const saved = knownKinds[id];
    if (plan.kindReview.some((item) => item.key === id)) continue;
    const suggested = group || suggestKind(own); const value = kindChoices[id] || suggested;
    if (!saved) { plan.kindReview.push({ key: id, name: own, kind: value }); plan.kinds[id] = { kind: value, by: kindChoices[id] ? "app" : group ? "sheet" : "name" }; }
    else if (saved.by !== "app" && group && (saved.kind !== group || saved.by !== "sheet")) plan.kinds[id] = { kind: group, by: "sheet" };
  }
  return plan;
};

export const hasChanges = (plan: SheetPlan) =>
  plan.transactions.length + plan.income.length + plan.hide.transactions.length + plan.hide.income.length + plan.newCategories.expense.length + plan.newCategories.income.length + plan.targets.length + plan.deleteCategories.expense.length + plan.deleteCategories.income.length > 0;

/** A refresh goes straight through unless it removes something, finds new look-alikes, or needs an answer. */
export const needsReview = (reading: SheetReading, plan: SheetPlan, connection?: SheetConnection | null) =>
  plan.isFirstImport || (plan.added > 50 && plan.added > plan.unchanged) || plan.removed > 0 || plan.warnings.length > 0 || plan.lookalikes > (connection?.lookalikes || 0) || reading.lists.some((list) => list.needsHelp?.length || list.unclearDate);

/** What to remember after an import. */
export const nextConnection = ({ removeOlder: _older, removeUnused: _unused, kindChoices: _kinds, ...connection }: SheetConnection, reading: SheetReading, plan: SheetPlan): SheetConnection => ({
  ...connection, title: reading.title, lastRefreshAt: new Date().toISOString(), categoryMap: plan.categoryMap, lookalikes: plan.lookalikes,
  tabs: reading.lists.filter((list) => list.count > 0 && connection.corrections[list.id]?.kind !== "ignore").map((list) => ({ title: list.tabTitle, kind: list.kind })),
});

/** Entries that came in through the older version's sheet import. */
export const hasOlderEntries = (budget: Budget) => [...budget.transactions, ...budget.income].some((item) => isOlder({ id: item.id, source: item.import_source, sourceId: item.source_id }));

export const ALL_SWITCHES: ImportSwitches = { expenses: true, income: true, categories: true, targets: true };

/** The connected sheet. One that was set up in the older version counts too, but still has to be reviewed once. */
export const getConnection = (state: SheetState | null | undefined): SheetConnection | null => {
  if (state?.connection !== undefined) return state.connection;
  if (!state?.spreadsheetId) return null;
  return {
    spreadsheetId: state.spreadsheetId, url: state.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${state.spreadsheetId}`, title: state.spreadsheetTitle || "Google Sheet",
    access: "google", corrections: {}, switches: ALL_SWITCHES, addLookalikes: false, lastRefreshAt: null, tabs: [], categoryMap: {}, lookalikes: 0,
  };
};

/** For backups and restores: which sheet was connected, without the history of imports into this account. */
export const portableState = (state: SheetState | null | undefined): SheetState | null => {
  if (!state) return null;
  const { pending: _pending, undo: _undo, ...rest } = state;
  return rest;
};
