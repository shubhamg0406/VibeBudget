import React, { useState } from "react";
import { Download } from "lucide-react";
import { useFirebase } from "../../contexts/FirebaseContext";
import { buildCsvZip, buildExcel, datedName, download, EXPORT_LISTS, type ExportList } from "../../utils/exportData";
import { card, Notice, primaryButton, Screen, secondaryButton } from "./ui";

export const ExportScreen: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const { transactions, income, expenseCategories, incomeCategories, preferences } = useFirebase();
  const data = { transactions, income, expenseCategories, incomeCategories, baseCurrency: preferences.baseCurrency };
  const [lists, setLists] = useState<ExportList[]>(EXPORT_LISTS.map((list) => list.id));
  const [summary, setSummary] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "danger"; text: string } | null>(null);

  const run = async (format: "xlsx" | "zip") => {
    setBusy(true); setMessage(null);
    try {
      download(datedName("export", format), format === "xlsx" ? await buildExcel(lists, data, summary) : await buildCsvZip(lists, data));
      setMessage({ tone: "success", text: "Your file is ready. Look in your downloads." });
    } catch (error) { setMessage({ tone: "danger", text: error instanceof Error ? error.message : "The file could not be made." }); }
    finally { setBusy(false); }
  };

  return (
    <Screen title="Export" intro="Save your entries and categories as a spreadsheet. To move everything to another account, use Backup and restore." onBack={onBack}>
      <button onClick={() => void run("xlsx")} disabled={busy || lists.length === 0} className={`${primaryButton} w-full text-base`}><Download size={18} /> Download as Excel</button>
      <button onClick={() => void run("zip")} disabled={busy || lists.length === 0} className={`${secondaryButton} w-full`}>Download as CSV files (zip)</button>
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      <details className={`${card} px-4`}>
        <summary className="flex min-h-[52px] cursor-pointer items-center text-[15px] font-semibold">Choose what to include</summary>
        <div className="pb-3">
          {EXPORT_LISTS.map((list) => (
            <label key={list.id} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
              <input type="checkbox" checked={lists.includes(list.id)} onChange={(event) => setLists((current) => event.target.checked ? [...current, list.id] : current.filter((id) => id !== list.id))} className="h-5 min-h-0 w-5 accent-[var(--color-fintech-accent)]" />
              {list.label} ({data[list.id].length.toLocaleString("en")})
            </label>
          ))}
          <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
            <input type="checkbox" checked={summary} onChange={(event) => setSummary(event.target.checked)} className="h-5 min-h-0 w-5 accent-[var(--color-fintech-accent)]" /> A summary tab in the Excel file
          </label>
        </div>
      </details>
    </Screen>
  );
};
