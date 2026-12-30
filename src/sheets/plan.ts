import type { ExpenseCategory, Income, IncomeCategory, Transaction } from "../types";
import type { EntryKind, ImportSwitches, SheetConnection, SheetEntry, SheetReading, SheetState } from "./types";
import { clean, key } from "./values";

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
}

export interface SheetPlan {
  tag: string; title: string; isFirstImport: boolean;
  transactions: Transaction[]; income: Income[];
  hide: { transactions: string[]; income: string[] };
  newCategories: { expense: ExpenseCategory[]; income: IncomeCategory[] };
  targets: Array<{ kind: EntryKind; category: ExpenseCategory; oldTarget: number }>;
  categoryMap: SheetConnection["categoryMap"];
  added: number; changed: number; removed: number; unchanged: number;
  lookalikes: number; deletedInApp: number;
  /** Entries of the older Google Sheets version that are linked to their row, and those that match none. */
  linked: number; olderUnmatched: number;
  /** Reasons to stop and ask before removing entries. */
  warnings: string[];
}

const FALLBACK: Record<EntryKind, string> = { expense: "Misc.", income: "Other" };
const looks = (kind: EntryKind, date: string, name: string, amount: number) => [kind, date, key(name), Number(amount).toFixed(2)].join("\u0001");
const plural = (count: number, one: string, many: string) => `${count.toLocaleString("en")} ${count === 1 ? one : many}`;

export const planImport = ({ reading, budget, switches, addLookalikes, source, deletedIds = new Set(), connection, normalizeName = clean }: PlanInput): SheetPlan => {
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
  const existing = { expense: budget.transactions.map((item) => ({ id: item.id, date: item.date, name: item.vendor, amount: item.amount, category: item.category_name, notes: item.notes || "", source: item.import_source })),
    income: budget.income.map((item) => ({ id: item.id, date: item.date, name: item.source, amount: item.amount, category: item.category, notes: item.notes || "", source: item.import_source })) };
  const plan: SheetPlan = {
    tag, title: reading.title, isFirstImport, transactions: [], income: [], hide: { transactions: [], income: [] }, newCategories: created, targets, categoryMap,
    added: 0, changed: 0, removed: 0, unchanged: 0, lookalikes: 0, deletedInApp: 0, linked: 0, olderUnmatched: 0, warnings: [],
  };
  const sheetRows = withIds(reading.entries, tag);
  for (const kind of kinds) {
    const hide = kind === "expense" ? plan.hide.transactions : plan.hide.income;
    const own = existing[kind].filter((item) => isOwn(item.id));
    const ownIds = new Set(own.map((item) => item.id));
    const others = new Map<string, Array<typeof existing.expense[number]>>();
    let older = 0;
    for (const item of existing[kind]) {
      if (isOwn(item.id)) continue;
      if (isSheet && item.source === "google_sheet" && !item.id.startsWith("gs-")) older += 1;
      const same = looks(kind, item.date, item.name, item.amount);
      others.set(same, [...(others.get(same) || []), item]);
    }
    const rows = sheetRows.filter(({ entry }) => entry.kind === kind);
    const rowIds = new Set(rows.map(({ id }) => id));
    const fresh: Array<{ id: string; entry: SheetEntry }> = [];
    for (const { entry, id } of rows) {
      if (ownIds.has(id)) { plan.unchanged += 1; continue; }
      if (!isFirstImport && deletedIds.has(id)) { plan.deletedInApp += 1; continue; }
      const same = others.get(looks(kind, entry.date, entry.name, entry.amount)) || [];
      const olderIndex = isSheet ? same.findIndex((item) => item.source === "google_sheet" && !item.id.startsWith("gs-")) : -1;
      let category = findOrCreate(kind, clean(entry.category) || FALLBACK[kind]); let notes = entry.notes;
      if (olderIndex >= 0) {
        // The older version already imported this row. Replace it, keeping what was changed in the app.
        const [match] = same.splice(olderIndex, 1);
        hide.push(match.id); plan.linked += 1; older -= 1;
        category = find(kind, match.category) || category; notes = match.notes || notes;
      } else if (same.length > 0) {
        same.shift(); plan.lookalikes += 1;
        if (!addLookalikes) continue;
      }
      if (olderIndex < 0) fresh.push({ id, entry });
      const shared = { id, date: entry.date, amount: entry.amount, currency: entry.currency, category_id: category.id, notes, import_source: source, source_id: tag };
      if (kind === "expense") plan.transactions.push({ ...shared, vendor: entry.name, category_name: category.name });
      else plan.income.push({ ...shared, source: entry.name, category: category.name });
    }
    plan.olderUnmatched += older;

    // ── Rows that left the sheet ──
    const gone = isSheet ? own.filter((item) => !rowIds.has(item.id)) : [];
    hide.push(...gone.map((item) => item.id));
    // A removed row and a new one that share most fields are one edited row.
    const pairKeys = (date: string, name: string, amount: number, category: string) => [`1${date}\u0001${key(name)}`, `2${key(name)}\u0001${amount.toFixed(2)}\u0001${key(category)}`, `3${date}\u0001${amount.toFixed(2)}`];
    const waiting = new Map<string, Set<string>>();
    for (const { id, entry } of fresh) for (const pair of pairKeys(entry.date, entry.name, entry.amount, entry.category)) waiting.set(pair, (waiting.get(pair) || new Set()).add(id));
    const paired = new Set<string>(); let changed = 0;
    for (const item of gone) {
      const match = pairKeys(item.date, item.name, Number(item.amount), item.category).flatMap((pair) => [...(waiting.get(pair) || [])]).find((id) => !paired.has(id));
      if (match) { paired.add(match); changed += 1; }
    }
    const removed = gone.length - changed;
    plan.changed += changed; plan.removed += removed; plan.added += fresh.length - changed;
    const [one, many] = kind === "expense" ? ["expense", "expenses"] : ["income entry", "income entries"];
    if (own.length > 0 && rows.length === 0) plan.warnings.push(`No ${many} were found in the sheet this time. The tab may be missing, renamed or empty. All ${plural(own.length, one, many)} from this sheet would be removed.`);
    else if (removed > Math.max(5, own.length * 0.1)) plan.warnings.push(`${plural(removed, one, many)} of the ${own.length.toLocaleString("en")} that came from this sheet would be removed. That is more than usual.`);
  }
  if (!isFirstImport && plan.removed > 0) for (const tab of connection!.tabs) {
    if (!reading.lists.some((list) => list.tabTitle === tab.title && list.count > 0)) plan.warnings.push(`The ${tab.title} tab was there at the last import and is missing or empty now.`);
  }
  return plan;
};

export const hasChanges = (plan: SheetPlan) =>
  plan.transactions.length + plan.income.length + plan.hide.transactions.length + plan.hide.income.length + plan.newCategories.expense.length + plan.newCategories.income.length + plan.targets.length > 0;

/** A refresh goes straight through unless it removes something, finds new look-alikes, or needs an answer. */
export const needsReview = (reading: SheetReading, plan: SheetPlan, connection?: SheetConnection | null) =>
  plan.isFirstImport || (plan.added > 50 && plan.added > plan.unchanged) || plan.removed > 0 || plan.warnings.length > 0 || plan.lookalikes > (connection?.lookalikes || 0) || reading.lists.some((list) => list.needsHelp?.length || list.unclearDate);

/** What to remember after an import. */
export const nextConnection = (connection: SheetConnection, reading: SheetReading, plan: SheetPlan): SheetConnection => ({
  ...connection, title: reading.title, lastRefreshAt: new Date().toISOString(), categoryMap: plan.categoryMap, lookalikes: plan.lookalikes,
  tabs: reading.lists.filter((list) => list.count > 0 && connection.corrections[list.id]?.kind !== "ignore").map((list) => ({ title: list.tabTitle, kind: list.kind })),
});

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
