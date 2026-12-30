import React, { useState } from "react";
import { Eraser } from "lucide-react";
import { useFirebase } from "../../contexts/FirebaseContext";
import { lastBackupAt } from "../../utils/exportData";
import { useFullBackup } from "./BackupScreen";
import { FALLBACK_CATEGORY, sameCategory, STARTING_CATEGORIES } from "../../utils/startingCategories";
import { timeAgo } from "./timeAgo";
import { card, ConfirmDialog, Notice, Row, Screen, secondaryButton } from "./ui";

export const ClearDataScreen: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const { transactions, income, expenseCategories, incomeCategories, sheetConnection, wipeData } = useFirebase();
  const saveBackup = useFullBackup();
  const [backedUp, setBackedUp] = useState(lastBackupAt);
  const [chosen, setChosen] = useState<string | null>(null);
  const [done, setDone] = useState("");
  const plural = (value: number, one: string, many: string) => `${value.toLocaleString("en")} ${value === 1 ? one : many}`;
  const refreshNote = sheetConnection ? " Entries from your Google Sheet come back when you import it again." : "";
  const expenseCount = plural(transactions.length, "expense", "expenses");
  const incomeCount = plural(income.length, "income entry", "income entries");

  const categoryItems = (["expense", "income"] as const).flatMap((kind) => {
    const isExpense = kind === "expense";
    const categories = isExpense ? expenseCategories : incomeCategories;
    const names = isExpense ? transactions.map((entry) => entry.category_name) : income.map((entry) => entry.category);
    const entries = isExpense ? expenseCount : incomeCount;
    const used = categories.filter((category) => names.some((name) => sameCategory(name, category.name)));
    const starting = STARTING_CATEGORIES[kind].length;
    const kept = used.filter((category) => !STARTING_CATEGORIES[kind].some((name) => sameCategory(name, category.name))).length;
    const total = plural(categories.length, "category", "categories");
    const [verb, move] = names.length === 1 ? ["uses", "moves"] : ["use", "move"];
    const id = isExpense ? "ExpenseCategories" : "IncomeCategories";
    return [
      {
        id: `delete${id}`, label: `Delete all ${kind} categories`, state: total,
        loses: `All ${kind} categories and their targets are removed. ${names.length === 0 ? "No entry uses them, so none are left." : `${entries} still ${verb} a category and ${move} to “${FALLBACK_CATEGORY[kind]}”, the only one that is left.`} A sheet import creates the sheet's own categories.`,
        done: names.length === 0 ? `${total} deleted. None are left.` : `${total} deleted. ${entries} moved to “${FALLBACK_CATEGORY[kind]}”.`,
      },
      {
        id: isExpense ? "expenseCategories" : "incomeCategories", label: `Go back to the starting ${kind} categories`, state: plural(starting, "category", "categories"),
        loses: `Your own ${kind} categories and all ${kind} targets are removed, and the ${starting} starting categories come back.${kept > 0 ? ` ${plural(kept, "other category stays because entries use it", "other categories stay because entries use them")}.` : ""} Entries stay.`,
        done: `Done. The ${starting} starting categories are back.${kept > 0 ? ` ${plural(kept, "other stays because entries use it", "others stay because entries use them")}.` : ""}`,
      },
    ];
  });
  const items = [
    { id: "expenses", label: "Clear all expenses", state: expenseCount, loses: `${transactions.length === 1 ? "1 expense is" : `All ${expenseCount} are`} removed. Income, categories and targets stay.${refreshNote}`, done: `${expenseCount} cleared.` },
    { id: "income", label: "Clear all income", state: incomeCount, loses: `${income.length === 1 ? "1 income entry is" : `All ${incomeCount} are`} removed. Expenses, categories and targets stay.${refreshNote}`, done: `${incomeCount} cleared.` },
    ...categoryItems,
  ];
  const item = items.find((entry) => entry.id === chosen);

  return (
    <Screen title="Clear data" intro="Start over without deleting your account. The app cannot undo this." onBack={onBack}>
      {done && <Notice tone="success">{done}</Notice>}
      <section className={`${card} flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between`}>
        <p className="text-sm">{backedUp ? `Last backup on this device: ${timeAgo(backedUp)}.` : "You have no backup on this device yet."}</p>
        <button onClick={() => { saveBackup(); setBackedUp(lastBackupAt()); }} className={secondaryButton}>Save a backup first</button>
      </section>
      <div className={`${card} divide-y divide-[var(--app-border)] overflow-hidden`}>{items.map((entry) => <Row key={entry.id} tone="danger" icon={<Eraser size={20} />} label={entry.label} state={entry.state} onClick={() => { setDone(""); setChosen(entry.id); }} />)}</div>
      {item && (
        <ConfirmDialog title={`${item.label}?`} confirmLabel={item.label} busyLabel="Clearing…" typeToConfirm="DELETE" onCancel={() => setChosen(null)} onConfirm={async () => { const message = item.done; await wipeData(item.id); setChosen(null); setDone(message); }}>
          <p><strong>What you lose:</strong> {item.loses}</p>{!backedUp && <p>You have not saved a backup on this device.</p>}
        </ConfirmDialog>
      )}
    </Screen>
  );
};
