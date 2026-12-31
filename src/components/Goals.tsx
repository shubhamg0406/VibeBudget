import React, { useId, useState } from "react";
import { ChevronDown, ChevronUp, Flag } from "lucide-react";
import type { SetAside } from "../types";
import { monthName, shiftDays, shortDate, type Entry, type Ledger } from "../utils/money";
import { goalMonthly, goalReachedIn, type Cost } from "../utils/setAside";
import { Dialog, field, primaryButton, quietButton } from "./entries/Dialog";
import { evaluateAmount } from "./entries/amount";
import { Bar, Section } from "./money/parts";

const textButton = "font-semibold text-fintech-accent"; const label = "mb-1 block text-sm font-semibold";
type Money = (value: number, digits?: number) => string;
export type GoalPlan = { name: string; amount: number; due: string; monthly: number; saved: number };
const isMonth = (value: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
const longMonth = (date: string) => `${monthName(date)} ${date.slice(0, 4)}`;

/** Adds a goal, or changes its plan. */
export const GoalForm: React.FC<{ goal?: Cost; month: string; money: Money; onSave: (plan: GoalPlan) => Promise<boolean>; onClose: () => void }> = ({ goal, month, money, onSave, onClose }) => {
  const id = useId(); const [isSaving, setIsSaving] = useState(false); const [problem, setProblem] = useState("");
  const [name, setName] = useState(goal?.name || ""); const [amount, setAmount] = useState(goal ? String(goal.amount) : ""); const [saved, setSaved] = useState("");
  const [hasDate, setHasDate] = useState(goal ? goal.due !== "" : true); const [until, setUntil] = useState(goal?.due.slice(0, 7) || ""); const [monthly, setMonthly] = useState(goal?.monthly ? String(goal.monthly) : "");
  const value = evaluateAmount(amount) || 0; const already = saved.trim() ? evaluateAmount(saved) : 0; const each = evaluateAmount(monthly) || 0;
  const wrong = !name.trim() ? "Give it a name." : !(value > 0) ? "Enter an amount above zero." : hasDate && !isMonth(until) ? "Choose a month." : hasDate && until < month ? "Choose this month or a later one."
    : !hasDate && !(each > 0) ? "Enter how much to set aside each month." : already === null || already < 0 ? "Enter what you already saved, or leave it empty." : "";
  const plan = { name: name.trim(), amount: value, due: hasDate ? `${until}-01` : "", monthly: hasDate ? 0 : each, saved: already || 0 };
  // The money that is there now, without this month's part, which is worked out again.
  const there = goal ? goal.saved + goal.paid - goal.setAside : already || 0; const need = Math.max(0, value - there);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); if (wrong) { setProblem(wrong); return; }
    setIsSaving(true); setProblem(""); if (await onSave(plan)) onClose(); else { setIsSaving(false); setProblem("That was not saved. Please try again."); }
  };
  return (
    <Dialog title={goal ? `Change ${goal.name}` : "Add a goal"} onClose={onClose}>
      <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4 overflow-y-auto px-5 pb-5 pt-2">
        <div><label htmlFor={`${id}-name`} className={label}>Name</label><input id={`${id}-name`} data-autofocus value={name} maxLength={80} onChange={(event) => setName(event.target.value)} placeholder="New laptop" className={field} /></div>
        <div className="grid grid-cols-2 gap-3">
          <div className="min-w-0"><label htmlFor={`${id}-amount`} className={label}>Amount</label><input id={`${id}-amount`} inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} className={field} /></div>
          {!goal && <div className="min-w-0"><label htmlFor={`${id}-saved`} className={label}>Already saved</label><input id={`${id}-saved`} inputMode="decimal" value={saved} onChange={(event) => setSaved(event.target.value)} placeholder="0" className={field} /></div>}
        </div>
        <fieldset><legend className={label}>How you get there</legend>
          {([[true, "By a month"], [false, "With an amount each month"]] as const).map(([item, text]) => <label key={text} className="flex min-h-11 items-center gap-3"><input type="radio" name={`${id}-how`} checked={hasDate === item} onChange={() => setHasDate(item)} className="h-5 w-5 shrink-0 accent-fintech-accent" />{text}</label>)}
          {hasDate ? <input type="month" aria-label="By which month" value={until} min={month} placeholder="2027-12" onChange={(event) => setUntil(event.target.value)} className={`${field} mt-1`} />
            : <input aria-label="Amount each month" inputMode="decimal" value={monthly} onChange={(event) => setMonthly(event.target.value)} className={`${field} mt-1`} />}
        </fieldset>
        {!wrong && <p role="status" className="text-sm">{need <= 0 ? "You already have enough for this." : hasDate ? <>That is <strong>{money(goalMonthly(need, plan.due, 0, month))}</strong> a month until {longMonth(plan.due)}.</> : <>You get there in <strong>{longMonth(goalReachedIn(need, each, month))}</strong>.</>}</p>}
        {goal && <p className="text-sm text-fintech-muted">What you set aside so far stays. This month and the months ahead change.</p>}
        {problem && <p role="alert" className="text-sm font-semibold text-fintech-danger">{problem}</p>}
        <div className="flex gap-3"><button type="submit" disabled={isSaving} className={`${primaryButton} flex-1`}>{isSaving ? "Saving" : goal ? "Save" : "Add goal"}</button><button type="button" onClick={onClose} className={quietButton}>Cancel</button></div>
      </form>
    </Dialog>
  );
};

const AmountDialog: React.FC<{ title: string; note: string; most: number; money: Money; onSave: (amount: number) => Promise<boolean>; onClose: () => void }> = ({ title, note, most, money, onSave, onClose }) => {
  const id = useId(); const [text, setText] = useState(""); const [problem, setProblem] = useState("");
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); const value = evaluateAmount(text);
    if (value === null || value <= 0 || value > most + 0.004) { setProblem(`Enter an amount up to ${money(most)}.`); return; }
    if (await onSave(value)) onClose(); else setProblem("That was not saved. Please try again.");
  };
  return <Dialog title={title} onClose={onClose}><form onSubmit={(event) => void submit(event)} noValidate className="space-y-3 px-5 pb-5 pt-2">
    <p className="text-sm text-fintech-muted">{note}</p>
    <div><label htmlFor={id} className={label}>Amount</label><input id={id} data-autofocus inputMode="decimal" value={text} onChange={(event) => setText(event.target.value)} className={field} /></div>
    {problem && <p role="alert" className="text-sm font-semibold text-fintech-danger">{problem}</p>}
    <div className="flex gap-3"><button type="submit" className={`${primaryButton} flex-1`}>Save</button><button type="button" onClick={onClose} className={quietButton}>Cancel</button></div>
  </form></Dialog>;
};

interface GoalListProps { goals: Cost[]; ledger: Ledger; taken: Set<Entry>; today: string; money: Money; onAdd: () => void; onEdit: (goal: Cost) => void; change: (goal: Cost, values: Partial<SetAside>) => Promise<boolean> }

/** What someone saves for. Months without anything set aside are fine: the plan spreads the rest. */
export const GoalList: React.FC<GoalListProps> = ({ goals, ledger, taken, today, money, onAdd, onEdit, change }) => {
  const [open, setOpen] = useState<string | null>(null); const [using, setUsing] = useState(false); const [asking, setAsking] = useState<{ goal: Cost; what: "month" | "out" } | null>(null);
  const month = today.slice(0, 7); const whole = (value: number) => money(value, 0); const exact = (value: number) => money(value, Number.isInteger(value) ? 0 : 2);
  const without = (values: Record<string, number> | undefined) => { const { [month]: _now, ...rest } = values || {}; return rest; };

  const status = (goal: Cost) => {
    const total = `${whole(goal.saved)}${goal.paid > 0 ? ` set aside and ${whole(goal.paid)} paid,` : ""} of ${whole(goal.amount)}`; const need = goal.amount - goal.saved - goal.paid;
    if (goal.isReached) return `Reached. ${total}, and nothing more is set aside`;
    if (goal.due && goal.due.slice(0, 7) < month) return `${total}. ${longMonth(goal.due)} has passed. Choose a new month under Change to go on`;
    const end = goal.due ? `by ${longMonth(goal.due)}` : `you get there in ${longMonth(goalReachedIn(need, goal.monthly, month, 1))}`;
    const later = goal.due ? (goal.due.slice(0, 7) > month ? goalMonthly(need, goal.due, 0, month, 1) : 0) : goal.monthly;
    if (goal.item.months?.[month] === undefined) return `Set aside ${whole(goal.setAside)} a month, ${total}, ${end}`;
    return `${goal.setAside > 0 ? `${whole(goal.setAside)} this month` : "Skipped this month"}, ${total}, ${end}${later > 0 ? `. From next month ${whole(later)} a month` : ""}`;
  };

  const row = (goal: Cost) => {
    const isOpen = open === goal.id; const isChanged = goal.item.months?.[month] !== undefined; const isOut = goal.item.out?.[month] !== undefined;
    const purchases = isOpen && using ? ledger.entries.filter((entry) => entry.flow === "spent" && entry.amount > 0 && !taken.has(entry) && entry.date <= today && entry.date >= shiftDays(today, -62) && entry.date.slice(0, 7) >= goal.item.start).sort((a, b) => b.amount - a.amount).slice(0, 8) : [];
    const finish = (entry?: Entry) => void change(goal, { finished: month, ...(entry ? { marks: { ...goal.item.marks, [entry.id]: true } } : {}) });
    return (
      <li key={goal.id}>
        <button onClick={() => { setOpen(isOpen ? null : goal.id); setUsing(false); }} aria-expanded={isOpen} className="flex min-h-[72px] w-full items-center gap-3 px-4 py-3 text-left hover:bg-[var(--app-hover)]">
          <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] bg-[var(--app-accent-soft)] text-fintech-accent"><Flag size={18} /></span>
          <span className="min-w-0 flex-1 leading-snug">
            <span className="flex items-start gap-3"><span className="line-clamp-2 min-w-0 flex-1 break-words font-medium">{goal.name}</span><span className="shrink-0 font-semibold">{exact(goal.amount)}</span>{isOpen ? <ChevronUp aria-hidden size={18} className="mt-0.5 shrink-0 text-fintech-muted" /> : <ChevronDown aria-hidden size={18} className="mt-0.5 shrink-0 text-fintech-muted" />}</span>
            <span className="my-1.5 block"><Bar percent={((goal.saved + goal.paid) / goal.amount) * 100} color="var(--color-fintech-accent)" /></span>
            <span className="block text-sm text-fintech-muted">{status(goal)}.</span>
          </span>
        </button>
        {isOpen && (
          <div className="px-4 pb-3 text-sm">
            <div className="flex flex-wrap gap-x-5">
              {goal.saved > 0 && <button onClick={() => setUsing(!using)} aria-expanded={using} className={textButton}>Mark as used</button>}
              {isChanged ? <button onClick={() => void change(goal, { months: without(goal.item.months) })} className={textButton}>Back to the plan this month</button> : goal.setAside > 0 && <>
                <button onClick={() => void change(goal, { months: { ...goal.item.months, [month]: 0 } })} className={textButton}>Skip this month</button>
                <button onClick={() => setAsking({ goal, what: "month" })} className={textButton}>Different amount this month</button></>}
              {isOut ? <button onClick={() => void change(goal, { out: without(goal.item.out) })} className={textButton}>Undo taking money out</button> : goal.saved > 0 && <button onClick={() => setAsking({ goal, what: "out" })} className={textButton}>Take money out</button>}
              <button onClick={() => onEdit(goal)} className={textButton}>Change</button>
              <button onClick={() => void change(goal, { off: month })} className={textButton}>Turn off</button>
            </div>
            {using && <div className="border-t border-[var(--app-border)] pt-2">
              <p className="text-fintech-muted">Which purchase was it? It is then paid from this goal and not from this month.</p>
              <ul aria-label="Purchases" className="divide-y divide-[var(--app-border)]">{purchases.map((entry) => <li key={entry.id} className="flex min-h-11 items-center justify-between gap-3"><span className="min-w-0 py-1.5">{entry.name}, {shortDate(entry.date)}, {exact(entry.amount)}</span><button onClick={() => finish(entry)} aria-label={`This one: ${entry.name} on ${shortDate(entry.date)}`} className={`${textButton} shrink-0`}>This one</button></li>)}</ul>
              <button onClick={() => finish()} className={textButton}>It is not in this list</button>
            </div>}
          </div>
        )}
      </li>
    );
  };

  return (
    <Section title="Goals" action={<button onClick={onAdd} className={`${textButton} -my-1.5 text-sm`}>Add a goal</button>}>
      {goals.length === 0 ? <p className="px-4 py-3.5 text-fintech-muted">Save for something, such as an emergency fund, a trip or a new laptop.</p> : <ul className="divide-y divide-[var(--app-border)]">{goals.map(row)}</ul>}
      {asking && <AmountDialog title={asking.what === "month" ? "This month" : "Take money out"} money={money} onClose={() => setAsking(null)}
        most={asking.what === "month" ? asking.goal.amount - asking.goal.paid - asking.goal.saved + asking.goal.setAside : asking.goal.saved}
        note={asking.what === "month" ? "How much you set aside this month. The months ahead change with it." : `Up to ${exact(asking.goal.saved)}. What you set aside here goes back to what you can spend this month. Money you already had before is not added there.`}
        onSave={(amount) => change(asking.goal, asking.what === "month" ? { months: { ...asking.goal.item.months, [month]: amount } } : { out: { ...asking.goal.item.out, [month]: amount } })} />}
    </Section>
  );
};
