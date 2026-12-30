import type { Income, Transaction } from "../types";
import { listDeletedIds, listLiveIds, listUsedCategories, loadSheetState, patchBatch, patchRows, saveExpenseCategories, saveIncomeCategories, stageIncome, stageTransactions, type BudgetTable } from "../lib/budgetDb";
import type { SheetPlan } from "./plan";
import type { ImportJournal, SheetConnection, SheetState } from "./types";

/**
 * Saves an import so that it either happens completely or not at all. New rows are first written
 * hidden and only shown once all of them are stored. The journal is saved before anything else, so
 * an import that was cut off, for example by a closed tab, is taken back the next time the app opens.
 */

type SaveState = (patch: SheetState) => Promise<void>;
/** Another window may take back an import that shows no sign of life for this long. */
export const PENDING_LIMIT_MS = 2 * 60_000;
const SIGN_OF_LIFE_MS = 20_000;

class TakenBackError extends Error {}

/** Renews the journal's time during a long import, so that no other window takes it for a cut-off one. */
const signOfLife = (uid: string, journal: ImportJournal, saveState: SaveState) => {
  let last = Date.now();
  return async (now = false) => {
    if (!now && Date.now() - last < SIGN_OF_LIFE_MS) return;
    // A computer that slept can come back after another window took the import back.
    if ((await loadSheetState(uid))?.pending?.batchId !== journal.batchId) throw new TakenBackError("Another window took this import back.");
    last = Date.now();
    await saveState({ pending: { ...journal, at: new Date(last).toISOString() } });
  };
};

/** Compares the database with the plan. What the plan expects is no proof that it is stored. */
export const checkStored = async (uid: string, plan: SheetPlan) => {
  for (const table of ["transactions", "income"] as const) {
    const expected = [...plan.stored[table], ...plan[table].map((item) => item.id)];
    if (expected.length + plan.hide[table].length === 0) continue;
    const live = await listLiveIds(table, uid);
    const missing = expected.filter((id) => !live.has(id)).length; const extra = plan.hide[table].filter((id) => live.has(id)).length;
    if (missing + extra > 0) throw new Error(`${(expected.length - missing).toLocaleString("en")} of ${expected.length.toLocaleString("en")} ${table === "income" ? "income entries" : "expenses"} were stored${extra > 0 ? `, and ${extra.toLocaleString("en")} that should be gone were still there` : ""}. Your budget may have changed on another device. Please try again.`);
  }
};

const CATEGORY_TABLE = { expense: "categories", income: "income_categories" } as const satisfies Record<string, BudgetTable>;

export const applyPlan = async (uid: string, plan: SheetPlan, state: SheetState | null, saveState: SaveState, connection?: SheetConnection): Promise<ImportJournal> => {
  const batchId = crypto.randomUUID();
  const journal: ImportJournal = {
    batchId, at: new Date().toISOString(), title: plan.title, tag: plan.tag, added: plan.added, changed: plan.changed, removed: plan.removed, hidden: plan.hide,
    newCategories: { expense: plan.newCategories.expense.map((item) => item.id), income: plan.newCategories.income.map((item) => item.id) },
    deletedCategories: { expense: plan.deleteCategories.expense.map((item) => item.id), income: plan.deleteCategories.income.map((item) => item.id) },
    oldTargets: plan.targets.map(({ kind, category, oldTarget }) => ({ kind, id: category.id, target: oldTarget })),
    ...(connection ? { previous: state?.connection || null } : {}),
  };
  await saveState({ pending: journal });
  const alive = signOfLife(uid, journal, saveState); const afterBatch = () => alive();
  try {
    await stageTransactions(uid, plan.transactions.map((item): Transaction => ({ ...item, import_batch_id: batchId })), afterBatch);
    await stageIncome(uid, plan.income.map((item): Income => ({ ...item, import_batch_id: batchId })), afterBatch);
    // Everything so far is hidden. From here on the budget changes.
    await alive(true);
    const changed = (kind: "expense" | "income") => [...plan.newCategories[kind], ...plan.targets.filter((item) => item.kind === kind).map((item) => item.category)];
    await saveExpenseCategories(uid, changed("expense"));
    await saveIncomeCategories(uid, changed("income"));
    if (plan.transactions.length > 0) await patchBatch("transactions", uid, batchId, { deleted: false });
    if (plan.income.length > 0) await patchBatch("income", uid, batchId, { deleted: false });
    await hideOrShow(uid, journal, true, afterBatch);
    for (const kind of ["expense", "income"] as const) await patchRows(CATEGORY_TABLE[kind], uid, await unusedCategories(uid, kind, journal.deletedCategories![kind]), { deleted: true });
    await checkStored(uid, plan);
    await saveState({ pending: null, undo: journal, ...(connection ? { connection } : {}) });
    return journal;
  } catch (error) {
    if (error instanceof TakenBackError) {
      // The other window put everything back. Only rows written after that are left, still hidden.
      for (const table of ["transactions", "income"] as const) await patchBatch(table, uid, batchId, { deleted: true, source_id: null });
      throw new Error("Nothing was imported: another window took this import back. Please try again.");
    }
    const reason = error instanceof Error ? error.message : "The import failed.";
    try { await revertImport(uid, journal, state, saveState); } catch {
      throw new Error(`The import did not finish (${reason}). It will be taken back the next time the app opens with a connection.`);
    }
    throw new Error(`Nothing was imported: ${reason}`);
  }
};

/**
 * Hides the rows an import replaces or removes, or shows them again. This sheet's own rows lose their
 * source id while hidden, so they do not count as deleted in the app. Rows of the older version keep
 * theirs, because it is what links them to the sheet.
 */
const hideOrShow = async (uid: string, { hidden, tag }: ImportJournal, hide: boolean, afterBatch?: () => Promise<void>) => {
  for (const table of ["transactions", "income"] as const) {
    const own = (id: string) => id.startsWith(`${tag}-`);
    await patchRows(table, uid, hidden[table].filter(own), { deleted: hide, source_id: hide ? null : tag }, afterBatch);
    await patchRows(table, uid, hidden[table].filter((id) => !own(id)), { deleted: hide }, afterBatch);
  }
};

/** Puts the budget back to how it was before an import. Safe to run more than once. */
export const takeBack = async (uid: string, journal: ImportJournal, afterBatch?: () => Promise<void>) => {
  await hideOrShow(uid, journal, false, afterBatch);
  await patchBatch("transactions", uid, journal.batchId, { deleted: true, source_id: null });
  await patchBatch("income", uid, journal.batchId, { deleted: true, source_id: null });
  for (const kind of ["expense", "income"] as const) await patchRows(CATEGORY_TABLE[kind], uid, journal.deletedCategories?.[kind] || [], { deleted: false });
  for (const { kind, id, target } of journal.oldTargets) await patchRows(CATEGORY_TABLE[kind], uid, [id], { target_amount: target });
  for (const kind of ["expense", "income"] as const) await patchRows(CATEGORY_TABLE[kind], uid, await unusedCategories(uid, kind, journal.newCategories[kind]), { deleted: true });
};

/** Takes an import back and forgets it, including what it remembered about the sheet. */
export const revertImport = async (uid: string, journal: ImportJournal, state: SheetState | null, saveState: SaveState) => {
  let last = Date.now();
  await takeBack(uid, journal, async () => {
    if (Date.now() - last < SIGN_OF_LIFE_MS) return;
    last = Date.now(); await saveState({ pending: { ...journal, at: new Date(last).toISOString() } });
  });
  const connection = journal.previous || (state?.connection ? { ...state.connection, lastRefreshAt: null, tabs: [], categoryMap: {}, lookalikes: 0 } : undefined);
  await saveState({ pending: null, ...(journal.previous !== undefined && connection ? { connection } : {}) });
};

const unusedCategories = async (uid: string, kind: "expense" | "income", ids: string[]) => {
  if (ids.length === 0) return [];
  const used = await listUsedCategories(kind === "expense" ? "transactions" : "income", uid, ids);
  return ids.filter((id) => !used.has(id));
};

export const loadDeletedSheetRows = async (uid: string, tag: string) =>
  new Set([...await listDeletedIds("transactions", uid, tag), ...await listDeletedIds("income", uid, tag)]);
