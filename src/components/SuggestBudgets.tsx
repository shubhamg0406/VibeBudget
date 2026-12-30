import React, { useEffect, useId, useRef, useState } from "react";
import { useFirebase } from "../contexts/FirebaseContext";
import { categoryKey } from "../utils/categoryKinds";
import type { BudgetSuggestion } from "../utils/money";
import { plural, Section } from "./money/parts";

const read = (text: string) => (/^\d+([.,]\d{1,2})?$/.test(text.trim()) ? Number(text.trim().replace(",", ".")) : NaN);

/** Suggested budgets to change or untick. Nothing is saved before the button is pressed. */
export const SuggestBudgets: React.FC<{ suggestions: BudgetSuggestion[]; money: (value: number) => string; onClose: (saved: number) => void }> = ({ suggestions, money, onClose }) => {
  const { expenseCategories, updateExpenseCategoryTarget } = useFirebase();
  const [rows, setRows] = useState(() => suggestions.map((item) => ({ ...item, text: String(item.amount), isUsed: true })));
  const [saved, setSaved] = useState(0); const [isSaving, setIsSaving] = useState(false); const [error, setError] = useState("");
  const top = useRef<HTMLDivElement>(null); const id = useId();
  useEffect(() => { top.current?.focus(); top.current?.scrollIntoView?.({ block: "start" }); }, []);

  const change = (key: string, values: Partial<(typeof rows)[number]>) => setRows((list) => list.map((row) => (row.key === key ? { ...row, ...values } : row)));
  const used = rows.filter((row) => row.isUsed); const isWrong = (row: (typeof rows)[number]) => row.isUsed && !(read(row.text) > 0);
  const save = async () => {
    setIsSaving(true); setError(""); let count = saved;
    try {
      for (const row of used) {
        const category = expenseCategories.find((item) => categoryKey(item.name) === row.key); if (!category) throw new Error("gone");
        await updateExpenseCategoryTarget(category.id, read(row.text));
        count += 1; setSaved(count); setRows((list) => list.filter((item) => item.key !== row.key));
      }
      onClose(count);
    } catch { setError(`${count > 0 ? `${plural(count, "budget")} saved, but the rest was not` : "That was not saved"}. Please try again.`); setIsSaving(false); }
  };

  return (
    <div ref={top} tabIndex={-1} className="outline-none">
      <Section title="Suggested budgets" note="From your usual month. Change or untick what you like. Budgets you already have stay as they are.">
        <ul className="divide-y divide-[var(--app-border)]">
          {rows.map((row) => (
            <li key={row.key} className="flex items-center gap-3 px-4 py-2">
              <label className="flex min-h-11 min-w-0 flex-1 items-center gap-3">
                <input type="checkbox" checked={row.isUsed} disabled={isSaving} onChange={(event) => change(row.key, { isUsed: event.target.checked })} className="h-5 w-5 shrink-0 accent-fintech-accent" />
                <span className="min-w-0"><span className="block truncate">{row.name}</span><span className="block text-sm text-fintech-muted">usually {money(row.usual)}</span></span>
              </label>
              <input aria-label={`Budget for ${row.name}`} inputMode="decimal" value={row.text} disabled={isSaving || !row.isUsed} aria-invalid={isWrong(row)} aria-describedby={isWrong(row) ? `${id}-wrong` : undefined} onChange={(event) => change(row.key, { text: event.target.value })} className="w-28 shrink-0 text-right text-base disabled:opacity-50" />
            </li>
          ))}
        </ul>
        <div className="px-4 py-3">
          {used.some(isWrong) ? <p id={`${id}-wrong`} role="alert" className="text-sm text-fintech-danger">Enter an amount above zero, or untick the category.</p>
            : <p className="text-sm text-fintech-muted">Together {money(used.reduce((total, row) => total + read(row.text), 0))} a month.</p>}
          {error && <p role="alert" className="text-sm text-fintech-danger">{error}</p>}
          <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-2">
            <button onClick={() => void save()} disabled={isSaving || used.length === 0 || used.some(isWrong)} className="rounded-xl bg-fintech-accent px-4 text-sm font-semibold text-white disabled:opacity-50">{isSaving ? "Saving" : `Save ${plural(used.length, "budget")}`}</button>
            <button onClick={() => onClose(saved)} disabled={isSaving} className="font-semibold text-fintech-accent">Cancel</button>
          </div>
        </div>
      </Section>
    </div>
  );
};
