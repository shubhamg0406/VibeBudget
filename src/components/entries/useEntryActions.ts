import { useFirebase } from "../../contexts/FirebaseContext";
import type { Income, Transaction } from "../../types";
import { categoryKey } from "../../utils/categoryKinds";
import type { Row } from "./rows";

const refs = (rows: Row[]) => rows.map(({ type, raw }) => ({ type, id: raw.id }));

type EntryRef = { type: "expense" | "income"; id: string };
interface BulkActions {
  deleteEntries: (refs: EntryRef[]) => Promise<void>;
  restoreEntries: (items: { expenses: Transaction[]; income: Income[] }) => Promise<void>;
  setEntriesCategory: (refs: EntryRef[], category: { id: string; name: string }) => Promise<void>;
}
/** TEMPORARY: one by one, until the context has these. */
const oneByOne = (context: ReturnType<typeof useFirebase>): BulkActions => ({
  deleteEntries: async (items) => { for (const { type, id } of items) await (type === "expense" ? context.deleteTransaction : context.deleteIncome)(id); },
  restoreEntries: async ({ expenses, income }) => { for (const item of expenses) await context.addTransaction(item); for (const item of income) await context.addIncome(item); },
  setEntriesCategory: async (items, { id, name }) => { for (const item of items) await (item.type === "expense" ? context.updateTransaction(item.id, { category_id: id, category_name: name }) : context.updateIncome(item.id, { category_id: id, category: name })); },
});

/** Changes to one or many entries. Each returns the way back. */
export const useEntryActions = () => {
  const context = useFirebase();
  const { expenseCategories, incomeCategories, recurringRules, deleteRecurringRule, updateRecurringRule } = context;
  const { deleteEntries, restoreEntries, setEntriesCategory } = { ...oneByOne(context), ...context } as BulkActions;

  const remove = async (rows: Row[], stopRepeating = false) => {
    const rule = stopRepeating ? recurringRules.find((item) => item.id === rows[0]?.raw.recurring_rule_id && item.is_active) : undefined;
    await deleteEntries(refs(rows));
    if (rule) await deleteRecurringRule(rule.id);
    return async () => {
      await restoreEntries({ expenses: rows.filter((row) => row.type === "expense").map((row) => row.raw as Transaction), income: rows.filter((row) => row.type === "income").map((row) => row.raw as Income) });
      if (rule) await updateRecurringRule(rule.id, { is_active: true, end_date: rule.end_date });
    };
  };

  /** All rows are of one type. */
  const setCategory = async (rows: Row[], name: string) => {
    const list = rows[0].type === "expense" ? expenseCategories : incomeCategories;
    const idOf = (category: string) => list.find((item) => categoryKey(item.name) === categoryKey(category))?.id || "";
    await setEntriesCategory(refs(rows), { id: idOf(name), name });
    return async () => {
      const before = new Map<string, { id: string; name: string; rows: Row[] }>();
      for (const row of rows) {
        const own = { id: row.raw.category_id || "", name: row.type === "expense" ? (row.raw as Transaction).category_name : (row.raw as Income).category }; const key = `${own.id}|${own.name}`;
        const group = before.get(key); if (group) group.rows.push(row); else before.set(key, { ...own, rows: [row] });
      }
      for (const group of before.values()) await setEntriesCategory(refs(group.rows), { id: group.id, name: group.name });
    };
  };
  return { remove, setCategory };
};
