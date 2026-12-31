import React, { useMemo, useState } from "react";
import { useFirebase } from "../../contexts/FirebaseContext";
import type { RecurringRule } from "../../types";
import { convertToBaseCurrency } from "../../utils/currencyUtils";
import { getTodayStr } from "../../utils/dateUtils";
import { formatMoney } from "../../utils/money";
import { Dialog, dangerButton, quietButton } from "./Dialog";
import { shortDay } from "./rows";

/** Entries that repeat every month: what comes in the next 30 days, and a way to pause or stop each. Hidden without any. */
export const Repeating: React.FC = () => {
  const { recurringRules, getUpcomingRecurring, updateRecurringRule, deleteRecurringRule, preferences } = useFirebase();
  const [isOpen, setIsOpen] = useState(false); const [stopping, setStopping] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [problem, setProblem] = useState("");
  const today = getTodayStr(); const currency = preferences?.baseCurrency || "CAD";
  // A stopped rule has an end date in the past. A paused one can go on again.
  const rules = recurringRules.filter((rule) => rule.is_active || !rule.end_date || rule.end_date > today);
  const upcoming = useMemo(() => (isOpen ? getUpcomingRecurring(30) : []), [isOpen, recurringRules]);
  if (rules.length === 0 && !isOpen) return null;

  const nameOf = (rule: RecurringRule) => rule.vendor || rule.source || "Repeating entry";
  const total = (type: "expense" | "income") => upcoming.filter((item) => item.type === type).reduce((sum, item) => sum + convertToBaseCurrency(item.amount, rules.find((rule) => rule.id === item.rule_id)?.original_currency, preferences), 0);
  const run = async (action: () => Promise<void>) => { setBusy(true); setProblem(""); try { await action(); setStopping(null); } catch (error) { console.error("Failed to change a repeating entry", error); setProblem("Not changed. Check your connection and try again."); } finally { setBusy(false); } };

  return (
    <>
      <button type="button" onClick={() => setIsOpen(true)} className="min-h-11 text-[15px] font-semibold text-fintech-accent">Repeating ({rules.length})</button>
      {isOpen && (
        <Dialog title="Repeating entries" onClose={() => { setIsOpen(false); setStopping(null); }}>
          <div className="min-h-0 overflow-y-auto px-5 pb-5">
            <p className="text-[15px] text-fintech-muted">{upcoming.length === 0 ? "Nothing comes in the next 30 days." : `Next 30 days: ${formatMoney(total("expense"), currency)} going out, ${formatMoney(total("income"), currency)} coming in.`}</p>
            {problem && <p role="alert" className="mt-2 text-sm font-semibold text-fintech-danger">{problem}</p>}
            <ul className="mt-3 overflow-hidden rounded-xl border border-[var(--app-border)]">
              {rules.map((rule) => {
                const next = upcoming.find((item) => item.rule_id === rule.id);
                return (
                  <li key={rule.id} className="space-y-2 border-t border-[var(--app-border)] px-3.5 py-3 first:border-t-0">
                    <div className="flex items-start justify-between gap-3">
                      <span className="min-w-0"><span className="block truncate text-base font-medium">{nameOf(rule)}</span><span className="block text-sm text-fintech-muted">{rule.is_active ? `Day ${rule.day_of_month} of every month${next ? `, next on ${shortDay(next.projected_date)}` : ""}` : "Paused"}</span></span>
                      <span className={`shrink-0 font-semibold tabular-nums ${rule.type === "income" ? "text-fintech-success" : ""}`}>{rule.type === "income" ? "+" : ""}{formatMoney(rule.amount, rule.original_currency || currency)}</span>
                    </div>
                    {stopping === rule.id ? (
                      <div className="flex flex-wrap items-center gap-2"><span className="w-full text-sm">Stop for good? Entries already added stay.</span>
                        <button type="button" autoFocus disabled={busy} className={dangerButton} onClick={() => void run(() => deleteRecurringRule(rule.id))}>Stop repeating</button>
                        <button type="button" disabled={busy} className={quietButton} onClick={() => setStopping(null)}>Keep</button></div>
                    ) : (
                      <div className="flex gap-2">
                        <button type="button" disabled={busy} aria-label={`${rule.is_active ? "Pause" : "Resume"} ${nameOf(rule)}`} className={quietButton} onClick={() => void run(() => updateRecurringRule(rule.id, { is_active: !rule.is_active }))}>{rule.is_active ? "Pause" : "Resume"}</button>
                        <button type="button" disabled={busy} aria-label={`Stop ${nameOf(rule)}`} className={dangerButton} onClick={() => setStopping(rule.id)}>Stop</button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        </Dialog>
      )}
    </>
  );
};
