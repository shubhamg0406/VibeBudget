import React, { useState } from "react";
import { Eraser } from "lucide-react";
import { useFirebase } from "../../contexts/FirebaseContext";
import { lastBackupAt } from "../../utils/exportData";
import { useFullBackup } from "./BackupScreen";
import { timeAgo } from "./timeAgo";
import { card, ConfirmDialog, Notice, Row, Screen, secondaryButton } from "./ui";

export const ClearDataScreen: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const { transactions, income, expenseCategories, incomeCategories, sheetConnection, wipeData } = useFirebase();
  const saveBackup = useFullBackup();
  const [backedUp, setBackedUp] = useState(lastBackupAt);
  const [chosen, setChosen] = useState<string | null>(null);
  const [done, setDone] = useState("");
  const count = (value: number) => value.toLocaleString("en");
  const refreshNote = sheetConnection ? " Entries from your Google Sheet come back when you import it again." : "";
  const items = [
    { id: "expenses", label: "Clear all expenses", state: `${count(transactions.length)} expenses`, loses: `All ${count(transactions.length)} expenses are removed. Income, categories and targets stay.${refreshNote}` },
    { id: "income", label: "Clear all income", state: `${count(income.length)} income entries`, loses: `All ${count(income.length)} income entries are removed. Expenses, categories and targets stay.${refreshNote}` },
    { id: "expenseCategories", label: "Reset expense categories", state: `${expenseCategories.length} categories`, loses: "Your own expense categories and all their targets are removed, and the starting list comes back. Expenses stay." },
    { id: "incomeCategories", label: "Reset income categories", state: `${incomeCategories.length} categories`, loses: "Income categories that no entry uses are removed, and all income targets are cleared. Income entries stay." },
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
        <ConfirmDialog title={`${item.label}?`} confirmLabel={item.label} busyLabel="Clearing…" typeToConfirm="DELETE" onCancel={() => setChosen(null)} onConfirm={async () => { await wipeData(item.id); setChosen(null); setDone("Done."); }}>
          <p><strong>What you lose:</strong> {item.loses}</p>{!backedUp && <p>You have not saved a backup on this device.</p>}
        </ConfirmDialog>
      )}
    </Screen>
  );
};
