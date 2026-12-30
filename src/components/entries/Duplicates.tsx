import React, { useEffect, useState } from "react";
import type { Transaction } from "../../types";
import { detectDuplicateGroups } from "../../utils/duplicateDetection";
import { formatMoney } from "../../utils/money";
import { Dialog, primaryButton, quietButton } from "./Dialog";
import { shortDay } from "./rows";

const SHOWN = 50;

/** Looks for duplicates once the page is quiet, so it never holds up the list. */
export const useDuplicates = (transactions: Transaction[]) => {
  const [groups, setGroups] = useState<Transaction[][]>([]);
  useEffect(() => { const timer = window.setTimeout(() => setGroups(detectDuplicateGroups(transactions)), 300); return () => window.clearTimeout(timer); }, [transactions]);
  return groups;
};

/** Entries in which every field is the same. One of each stays. */
export const Duplicates: React.FC<{ groups: Transaction[][]; baseCurrency: string; onClose: () => void; onDelete: (ids: string[]) => Promise<void> }> = ({ groups, baseCurrency, onClose, onDelete }) => {
  const [kept, setKept] = useState<Set<string>>(new Set()); const [busy, setBusy] = useState(false); const [problem, setProblem] = useState("");
  const extras = groups.filter((group) => !kept.has(group[0].id)).flatMap((group) => group.slice(1).map((item) => item.id));
  const remove = async () => {
    setBusy(true); setProblem("");
    try { await onDelete(extras); } catch (error) { console.error("Failed to delete duplicates", error); setProblem("Not deleted. Check your connection and try again."); } finally { setBusy(false); }
  };
  return (
    <Dialog title="Possible duplicates" onClose={onClose}>
      <div className="min-h-0 overflow-y-auto px-5 pb-4">
        <p className="text-[15px] text-fintech-muted">In these entries every detail is the same. One of each stays. Untick the ones you made on purpose.</p>
        <ul className="mt-3 overflow-hidden rounded-xl border border-[var(--app-border)]">
          {groups.slice(0, SHOWN).map((group) => {
            const [item] = group; const isChecked = !kept.has(item.id);
            return (
              <li key={item.id} className="border-t border-[var(--app-border)] first:border-t-0">
                <label className="flex min-h-15 cursor-pointer items-center gap-3 px-3.5 py-2">
                  <input type="checkbox" checked={isChecked} onChange={() => setKept((current) => { const next = new Set(current); if (!next.delete(item.id)) next.add(item.id); return next; })} className="h-5 !min-h-5 w-5 shrink-0 accent-[var(--color-fintech-accent)]" />
                  <span className="min-w-0 flex-1"><span className="block truncate text-base font-medium">{item.vendor}</span><span className="block truncate text-sm text-fintech-muted">{shortDay(item.date)} · {item.category_name} · {group.length} times</span></span>
                  <span className="shrink-0 font-semibold tabular-nums">{formatMoney(item.amount, item.currency || baseCurrency)}</span>
                </label>
              </li>
            );
          })}
        </ul>
        {groups.length > SHOWN && <p className="mt-2 text-sm text-fintech-muted">And {(groups.length - SHOWN).toLocaleString("en")} more, treated the same way.</p>}
      </div>
      <div className="shrink-0 border-t border-[var(--app-border)] px-5 pb-4 pt-3">
        {problem && <p role="alert" className="mb-3 text-sm font-semibold text-fintech-danger">{problem}</p>}
        <div className="flex gap-3">
          <button type="button" onClick={onClose} className={quietButton}>Keep all</button>
          <button type="button" disabled={busy || extras.length === 0} onClick={() => void remove()} className={`${primaryButton} flex-1`}>{busy ? "Deleting…" : `Delete ${extras.length.toLocaleString("en")} extra`}</button>
        </div>
      </div>
    </Dialog>
  );
};
