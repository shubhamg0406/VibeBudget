import type { ExpenseCategory, ImportSource, Income, IncomeCategory, RecurringRule, Transaction } from "../types";
import { fetchAllRows } from "../utils/fetchAllRows";
import { supabase } from "./supabase";

/** Reads and writes for the budget tables. Every function throws when Supabase reports an error. */

export type BudgetTable = "categories" | "income_categories" | "transactions" | "income" | "recurring_rules";

const WRITE_CHUNK = 500;
const ID_CHUNK = 100;

const now = () => new Date().toISOString();

const chunk = <T,>(items: T[], size: number): T[][] => {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) chunks.push(items.slice(index, index + size));
  return chunks;
};

const check = (error: { message: string; code?: string } | null) => {
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
};

export const requireUserId = async (): Promise<string> => {
  const { data } = await supabase.auth.getSession();
  const id = data.session?.user?.id;
  if (!id) throw new Error("Sign in with Google first.");
  return id;
};

// Every row lists every column: in a bulk write PostgREST fills a column that some rows
// leave out with null. `deleted: false` brings back a row that is imported again.
const categoryRow = (item: ExpenseCategory | IncomeCategory) => ({
  id: item.id, name: item.name, target_amount: item.target_amount || 0, deleted: false,
});

const transactionRow = (item: Transaction) => ({
  id: item.id, date: item.date, vendor: item.vendor || "", amount: Number(item.amount) || 0,
  amount_formula: item.amount_formula ?? null, currency: item.currency ?? null,
  category_id: item.category_id || "", category_name: item.category_name || "", notes: item.notes || "",
  import_source: item.import_source ?? null, source_id: item.source_id ?? null, import_batch_id: item.import_batch_id ?? null,
  raw_description: item.raw_description ?? null, status: item.status ?? null,
  recurring_rule_id: item.recurring_rule_id ?? null, is_recurring_instance: item.is_recurring_instance ?? false, deleted: false,
});

const incomeRow = (item: Income) => ({
  id: item.id, date: item.date, source: item.source || "", amount: Number(item.amount) || 0,
  currency: item.currency ?? null, category_id: item.category_id ?? null, category: item.category || "", notes: item.notes ?? "",
  import_source: item.import_source ?? null, source_id: item.source_id ?? null, import_batch_id: item.import_batch_id ?? null,
  raw_description: item.raw_description ?? null, status: item.status ?? null,
  recurring_rule_id: item.recurring_rule_id ?? null, is_recurring_instance: item.is_recurring_instance ?? false, deleted: false,
});

const recurringRuleRow = (item: RecurringRule) => ({
  id: item.id, type: item.type, amount: Number(item.amount) || 0, vendor: item.vendor ?? null, source: item.source ?? null,
  category_id: item.category_id ?? null, category_name: item.category_name ?? null, category: item.category ?? null,
  notes: item.notes ?? null, original_currency: item.original_currency ?? null, original_amount: item.original_amount ?? null,
  day_of_month: item.day_of_month, frequency: item.frequency || "monthly", start_date: item.start_date,
  end_date: item.end_date ?? null, last_generated_month: item.last_generated_month || "", is_active: item.is_active, deleted: false,
  created_at: item.created_at || now(),
});

const upsert = async (table: BudgetTable, uid: string, rows: Array<Record<string, unknown>>, ignoreDuplicates = false) => {
  const updated_at = now();
  for (const part of chunk(rows, WRITE_CHUNK)) {
    const { error } = await supabase.from(table).upsert(
      part.map((row) => ({ ...row, user_id: uid, updated_at })), { onConflict: "id,user_id", ignoreDuplicates });
    check(error);
  }
};

export const saveExpenseCategories = (uid: string, items: ExpenseCategory[], ignoreDuplicates = false) => upsert("categories", uid, items.map(categoryRow), ignoreDuplicates);
export const saveIncomeCategories = (uid: string, items: IncomeCategory[], ignoreDuplicates = false) => upsert("income_categories", uid, items.map(categoryRow), ignoreDuplicates);
export const saveTransactions = (uid: string, items: Transaction[], ignoreDuplicates = false) =>
  upsert("transactions", uid, items.map(transactionRow), ignoreDuplicates);
export const saveIncome = (uid: string, items: Income[], ignoreDuplicates = false) =>
  upsert("income", uid, items.map(incomeRow), ignoreDuplicates);
export const saveRecurringRules = (uid: string, items: RecurringRule[]) => upsert("recurring_rules", uid, items.map(recurringRuleRow));

/** Writes rows that stay hidden until `patchBatch` shows them, so a cut-off import never shows half of itself. */
export const stageTransactions = (uid: string, items: Transaction[]) => upsert("transactions", uid, items.map((item) => ({ ...transactionRow(item), deleted: true })));
export const stageIncome = (uid: string, items: Income[]) => upsert("income", uid, items.map((item) => ({ ...incomeRow(item), deleted: true })));

/** Changes every row of one import in a single step. */
export const patchBatch = async (table: "transactions" | "income", uid: string, batchId: string, patch: Record<string, unknown>) => {
  const { error } = await supabase.from(table).update({ ...patch, updated_at: now() }).eq("user_id", uid).eq("import_batch_id", batchId);
  check(error);
};

/** Changes only the given columns, so an edit cannot overwrite newer values with a stale copy. */
export const patchRows = async (table: BudgetTable, uid: string, ids: string[], patch: Record<string, unknown>) => {
  // supabase-js drops undefined, which would leave a cleared field unchanged.
  const values = Object.fromEntries(Object.entries(patch).map(([key, value]) => [key, value === undefined ? null : value]));
  for (const part of chunk(ids, ID_CHUNK)) {
    const { error } = await supabase.from(table).update({ ...values, updated_at: now() }).eq("user_id", uid).in("id", part);
    check(error);
  }
};

/** Deleting hides a row instead of removing it, so other devices and later imports know about it. */
export const softDeleteRows = (table: BudgetTable, uid: string, ids: string[]) => patchRows(table, uid, ids, { deleted: true });

/** Hides every live row of a table. Forgetting the source id lets the same data be imported again. */
export const wipeTable = async (table: "transactions" | "income", uid: string) => {
  const { error } = await supabase.from(table).update({ deleted: true, source_id: null, updated_at: now() }).eq("user_id", uid);
  check(error);
};

export const renameCategoryOnRows = async (kind: "expense" | "income", uid: string, categoryId: string, name: string) => {
  const { error } = kind === "expense"
    ? await supabase.from("transactions").update({ category_name: name, updated_at: now() }).eq("user_id", uid).eq("category_id", categoryId)
    : await supabase.from("income").update({ category: name, updated_at: now() }).eq("user_id", uid).eq("category_id", categoryId);
  check(error);
};

/** Moves every live entry to one category. */
export const moveAllToCategory = async (kind: "expense" | "income", uid: string, { id, name }: { id: string; name: string }) => {
  const { error } = await supabase.from(kind === "expense" ? "transactions" : "income")
    .update({ category_id: id, [kind === "expense" ? "category_name" : "category"]: name, updated_at: now() }).eq("user_id", uid).eq("deleted", false);
  check(error);
};

/** Deletes every category except these, including ones made on another device. */
export const deleteOtherCategories = async (table: "categories" | "income_categories", uid: string, keep: string[]) => {
  const saved = await loadTable<{ id: string }>(table, uid);
  await softDeleteRows(table, uid, saved.map((item) => item.id).filter((id) => !keep.includes(id)));
};

/** Whether a table holds any row of this person, deleted ones included. */
export const hasAnyRow = async (table: BudgetTable, uid: string) => {
  const { data, error } = await supabase.from(table).select("id").eq("user_id", uid).limit(1);
  check(error);
  return (data || []).length > 0;
};

export const loadTable = <T,>(table: BudgetTable, uid: string): Promise<T[]> =>
  fetchAllRows<T>(() => supabase.from(table).select("*").eq("user_id", uid).eq("deleted", false));

/** Ids of rows from one sheet that were deleted in the app. */
export const listDeletedIds = async (table: "transactions" | "income", uid: string, sourceId: string) =>
  (await fetchAllRows<{ id: string }>(() => supabase.from(table).select("id").eq("user_id", uid).eq("deleted", true).eq("source_id", sourceId))).map((row) => row.id);

/** Which of these categories still have entries. */
export const listUsedCategories = async (table: "transactions" | "income", uid: string, categoryIds: string[]) => {
  const used = new Set<string>();
  for (const part of chunk(categoryIds, ID_CHUNK)) {
    const rows = await fetchAllRows<{ category_id: string }>(() => supabase.from(table).select("id,category_id").eq("user_id", uid).eq("deleted", false).in("category_id", part));
    rows.forEach((row) => used.add(row.category_id));
  }
  return used;
};

/** Rows from this source that the user deleted, so that a new pull does not bring them back. */
export const loadDeletedImports = async (uid: string, source: ImportSource) => {
  const load = <T,>(table: "transactions" | "income") => fetchAllRows<T>(() => supabase.from(table).select("*")
    .eq("user_id", uid).eq("deleted", true).eq("import_source", source).not("source_id", "is", null));
  const [transactions, income] = await Promise.all([load<Transaction>("transactions"), load<Income>("income")]);
  return { transactions, income };
};

// ─── Transactions cache ──────────────────────────────────────────────
// Thousands of rows load slowly on a phone, so they are cached and only changes are
// fetched. The cache is disposable: any doubt leads to a full reload.

interface SyncState { cursor: string; fullSyncAt: number }

const CACHE_PREFIX = "vb_transactions_cache";
const SYNC_PREFIX = "vb_tx_sync_v2";
const FULL_SYNC_INTERVAL_MS = 24 * 60 * 60 * 1000;
// Rows are stamped by the clock of the device that wrote them, and clocks disagree.
const CLOCK_SKEW_MS = 10 * 60 * 1000;

const readJson = <T,>(key: string): T | null => {
  try { return JSON.parse(localStorage.getItem(key) || "null") as T | null; } catch { return null; }
};

export const clearTransactionsCache = (uid: string) => {
  localStorage.removeItem(`${CACHE_PREFIX}:${uid}`);
  localStorage.removeItem(`${SYNC_PREFIX}:${uid}`);
  localStorage.removeItem(`vb_tx_last_sync:${uid}`);
};

export const readTransactionsCache = (uid: string): Transaction[] => {
  // Caches written before v2 can be cut off at 1,000 rows. Do not show them.
  if (!localStorage.getItem(`${SYNC_PREFIX}:${uid}`)) return [];
  const cached = readJson<Transaction[]>(`${CACHE_PREFIX}:${uid}`);
  return Array.isArray(cached) ? cached : [];
};

export const writeTransactionsCache = (uid: string, items: Transaction[], sync?: SyncState) => {
  const state = sync || readJson<SyncState>(`${SYNC_PREFIX}:${uid}`);
  try {
    if (!state) return;
    localStorage.setItem(`${CACHE_PREFIX}:${uid}`, JSON.stringify(items));
    localStorage.setItem(`${SYNC_PREFIX}:${uid}`, JSON.stringify(state));
  } catch {
    clearTransactionsCache(uid); // Storage is full: load everything next time.
  }
};

export const syncTransactions = async (uid: string): Promise<Transaction[]> => {
  const state = readJson<SyncState>(`${SYNC_PREFIX}:${uid}`);
  const cached = readTransactionsCache(uid);
  const isIncremental = Boolean(state && cached.length > 0 && Date.now() - state.fullSyncAt < FULL_SYNC_INTERVAL_MS);

  let rows: Transaction[];
  if (isIncremental) {
    const since = new Date(new Date(state!.cursor).getTime() - CLOCK_SKEW_MS).toISOString();
    const changed = await fetchAllRows<Transaction>(() =>
      supabase.from("transactions").select("*").eq("user_id", uid).gt("updated_at", since));
    const byId = new Map(cached.map((item) => [item.id, item]));
    for (const item of changed) { if (item.deleted) byId.delete(item.id); else byId.set(item.id, item); }
    rows = [...byId.values()];
  } else {
    rows = await loadTable<Transaction>("transactions", uid);
  }

  const cursor = rows.reduce((latest, item) => {
    const time = item.updated_at ? new Date(item.updated_at).toISOString() : "";
    return time > latest ? time : latest;
  }, isIncremental ? state!.cursor : "");
  if (cursor) writeTransactionsCache(uid, rows, { cursor, fullSyncAt: isIncremental ? state!.fullSyncAt : Date.now() });
  else clearTransactionsCache(uid);
  return rows;
};
