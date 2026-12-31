import React, { useId, useMemo, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronUp } from "lucide-react";
import { Link } from "react-router-dom";
import { useFirebase } from "../contexts/FirebaseContext";
import { useMoney } from "../hooks/useMoney";
import type { SetAside } from "../types";
import { categoryKey, kindOf } from "../utils/categoryKinds";
import { getTodayStr } from "../utils/dateUtils";
import { findBills, monthName, shiftDays, shopKey, shortDate, type Bill, type Entry } from "../utils/money";
import { isActive, monthlyFor, setAsideNow, type Cost } from "../utils/setAside";
import { CategoryIcon, categoryLook } from "./common/CategoryIcon";
import { Dialog, field, primaryButton, quietButton } from "./entries/Dialog";
import { evaluateAmount } from "./entries/amount";
import { GoalForm, GoalList, type GoalPlan } from "./Goals";
import { Bar, Section } from "./money/parts";

const textButton = "font-semibold text-fintech-accent";
const EVERY: Array<[SetAside["every"], string]> = [[12, "Every year"], [6, "Every 6 months"], [3, "Every 3 months"], [0, "Only once"]];
type Plan = Pick<SetAside, "name" | "category" | "kind" | "amount" | "due" | "every" | "saved">;

/** Adds a cost, or changes the plan of one. */
const CostForm: React.FC<{ cost?: Cost; categories: string[]; today: string; money: (value: number, digits?: number) => string; onSave: (plan: Plan) => Promise<boolean>; onClose: () => void }> = ({ cost, categories, today, money, onSave, onClose }) => {
  const id = useId(); const [isSaving, setIsSaving] = useState(false); const [problem, setProblem] = useState("");
  const [name, setName] = useState(cost?.name || ""); const [amount, setAmount] = useState(cost ? String(cost.amount) : ""); const [due, setDue] = useState(cost?.due || ""); const [every, setEvery] = useState<SetAside["every"]>(cost?.every ?? 12);
  const [category, setCategory] = useState(""); const [kind, setKind] = useState<SetAside["kind"]>("bill"); const [saved, setSaved] = useState("");
  const value = evaluateAmount(amount) || 0; const already = saved.trim() ? evaluateAmount(saved) : 0; const month = today.slice(0, 7);
  const wrong = !name.trim() ? "Give it a name." : !(value > 0) ? "Enter an amount above zero." : !due ? "Choose the day it is due." : due < today && due !== cost?.due ? "Choose a day from today on."
    : !cost && !category ? "Choose a category." : already === null || already < 0 ? "Enter what you already set aside, or leave it empty." : "";
  const monthly = !cost && !wrong ? monthlyFor(value, already || 0, due, month, every) : 0;
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); if (wrong) { setProblem(wrong); return; }
    setIsSaving(true); setProblem("");
    if (await onSave({ name: name.trim(), category, kind, amount: value, due, every, saved: already || 0 })) onClose(); else { setIsSaving(false); setProblem("That was not saved. Please try again."); }
  };
  const label = "mb-1 block text-sm font-semibold";
  return (
    <Dialog title={cost ? `Change ${cost.name}` : "Add a cost"} onClose={onClose}>
      <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4 overflow-y-auto px-5 pb-5 pt-2">
        <div><label htmlFor={`${id}-name`} className={label}>Name</label><input id={`${id}-name`} data-autofocus value={name} maxLength={80} onChange={(event) => setName(event.target.value)} placeholder="Car insurance" className={field} /></div>
        <div className="grid grid-cols-2 gap-3">
          <div className="min-w-0"><label htmlFor={`${id}-amount`} className={label}>Amount</label><input id={`${id}-amount`} inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} className={field} /></div>
          <div className="min-w-0"><label htmlFor={`${id}-due`} className={label}>Next due</label><input id={`${id}-due`} type="date" value={due} onChange={(event) => setDue(event.target.value)} className={field} /></div>
        </div>
        <div><label htmlFor={`${id}-every`} className={label}>How often</label><select id={`${id}-every`} value={every} onChange={(event) => setEvery(Number(event.target.value) as SetAside["every"])} className={field}>{EVERY.map(([months, text]) => <option key={months} value={months}>{text}</option>)}</select></div>
        {!cost && <>
          <div><label htmlFor={`${id}-category`} className={label}>Category</label><select id={`${id}-category`} value={category} onChange={(event) => setCategory(event.target.value)} className={field}><option value="">Choose one</option>{categories.map((item) => <option key={item}>{item}</option>)}</select></div>
          <fieldset><legend className={label}>How you pay it</legend>
            {([["bill", "One bill", "Such as insurance or property tax."], ["purchases", "Several purchases", "Such as gifts or a trip. Everything in this category counts, from the month before it is due."]] as const).map(([item, text, detail]) => (
              <label key={item} className="flex min-h-11 items-start gap-3 py-1.5"><input type="radio" name={`${id}-kind`} checked={kind === item} onChange={() => setKind(item)} className="mt-0.5 h-5 w-5 shrink-0 accent-fintech-accent" /><span>{text}<span className="block text-sm text-fintech-muted">{detail}</span></span></label>
            ))}
          </fieldset>
          <div><label htmlFor={`${id}-saved`} className={label}>Already set aside <span className="font-normal text-fintech-muted">(if any)</span></label><input id={`${id}-saved`} inputMode="decimal" value={saved} onChange={(event) => setSaved(event.target.value)} className={field} /></div>
        </>}
        {cost ? <p className="text-sm text-fintech-muted">What you set aside so far stays. This month and the months ahead change.</p>
          : !wrong && <p role="status" className="text-sm">{due.slice(0, 7) > month ? <>That is <strong>{money(monthly)}</strong> a month until {shortDate(due)}.</> : every ? <>It is due this month, so it comes out of this month. For the next time you set aside <strong>{money(monthly)}</strong> a month.</> : "It is due this month, so there is nothing to set aside for it."}</p>}
        {problem && <p role="alert" className="text-sm font-semibold text-fintech-danger">{problem}</p>}
        <div className="flex gap-3"><button type="submit" disabled={isSaving} className={`${primaryButton} flex-1`}>{isSaving ? "Saving" : cost ? "Save" : "Set aside for this"}</button><button type="button" onClick={onClose} className={quietButton}>Cancel</button></div>
      </form>
    </Dialog>
  );
};

/** Everything money is set aside for: savings goals, and costs that do not come every month. */
export const MoneySetAside: React.FC = () => {
  const { ledger, money } = useMoney(); const { preferences, updatePreferences, expenseCategories } = useFirebase();
  const [open, setOpen] = useState<string | null>(null); const [picking, setPicking] = useState<string | null>(null); const [form, setForm] = useState<Cost | "new" | null>(null); const [goalForm, setGoalForm] = useState<Cost | "new" | null>(null); const [error, setError] = useState("");
  const today = getTodayStr(); const month = today.slice(0, 7);
  const now = useMemo(() => setAsideNow(ledger, today), [ledger, today]);
  const running = now.costs.filter(isActive); const goals = running.filter((cost) => cost.kind === "goal").sort((a, b) => (a.due || "9").localeCompare(b.due || "9") || a.name.localeCompare(b.name));
  const taken = useMemo(() => new Set(now.costs.flatMap((item) => item.payments.map(({ entry }) => entry))), [now]);
  const active = running.filter((cost) => cost.kind !== "goal").sort((a, b) => a.due.localeCompare(b.due) || a.name.localeCompare(b.name)); const ended = now.costs.filter((cost) => !isActive(cost));
  const found = useMemo(() => findBills(ledger, today).filter((bill) => bill.sure && !bill.stopped && (bill.cycle === "quarter" || bill.cycle === "year") && !now.costs.some((cost) => cost.shops.has(bill.id.split("|")[1]))), [ledger, today, now]);
  const categories = expenseCategories.filter((item) => kindOf(item.name, preferences.categoryKinds) !== "invested").map((item) => item.name).sort((a, b) => a.localeCompare(b));
  const whole = (value: number) => money(value, 0); const exact = (value: number) => money(value, Number.isInteger(value) ? 0 : 2);
  const date = (day: string) => `${shortDate(day)}${day > shiftDays(today, -300) && day < shiftDays(today, 300) ? "" : `, ${day.slice(0, 4)}`}`;

  const save = async (item: Omit<SetAside, "updated">) => {
    setError("");
    try { await updatePreferences({ setAside: [...(preferences.setAside || []).filter((other) => other?.id !== item.id), { ...item, updated: new Date().toISOString() }] }); return true; }
    catch { setError("That was not saved. Please try again."); return false; }
  };
  // The plan as it was saved, without the category name that the ledger filled in.
  const change = (cost: Cost, values: Partial<SetAside>) => save({ ...(preferences.setAside?.find((item) => item?.id === cost.id) || cost.item), ...values });
  const idOf = (category: string) => expenseCategories.find((item) => categoryKey(item.name) === categoryKey(category))?.id;
  const start = (plan: Plan, shop = shopKey(plan.name)) => save({ ...plan, id: crypto.randomUUID(), categoryId: idOf(plan.category), shops: plan.kind === "bill" ? [shop] : undefined, start: month });
  const saveGoal = (goal: Cost | "new", { name, amount, due, monthly, saved }: GoalPlan) => (goal === "new"
    ? save({ id: crypto.randomUUID(), name, category: "", kind: "goal", amount, due, monthly, every: 0, start: month, saved })
    : change(goal, { name, reachedSeen: undefined, changes: [...(goal.item.changes || []), { from: month, amount, every: 0, due, monthly }] }));
  const undoFinish = (goal: Cost) => { const marks = { ...goal.item.marks }; for (const { entry } of goal.payments) delete marks[entry.id]; return change(goal, { finished: undefined, marks }); };
  const accept = (bill: Bill) => start({ name: bill.name, category: bill.category, kind: "bill", amount: bill.amount, due: bill.next, every: bill.cycle === "year" ? 12 : 3 }, bill.id.split("|")[1]);
  const plan = (cost: Cost, amount: number, every: SetAside["every"], due = cost.due) => ({ changes: [...(cost.item.changes || []), { from: month, amount, every, ...(due !== cost.due ? { move: [cost.due, due] as [string, string] } : {}) }] });
  const mark = (cost: Cost, entry: Entry, value: boolean) => { const { [entry.id]: chosen, ...rest } = cost.item.marks || {}; return change(cost, { marks: value || !chosen ? { ...rest, [entry.id]: value } : rest }); };
  const restart = (cost: Cost) => { const { off: _off, changes: _changes, skipped: _skipped, marks: _marks, ...item } = cost.item; return change(cost, { ...item, off: undefined, changes: undefined, skipped: undefined, marks: undefined, months: undefined, out: undefined, finished: undefined, reachedSeen: undefined, monthly: cost.monthly, amount: cost.amount, every: cost.every, due: cost.due, start: month, saved: 0 }); };
  const skippedNow = (cost: Cost) => Object.entries(cost.item.skipped || {}).filter(([, when]) => when === month).map(([day]) => day);
  const undoSkip = (cost: Cost) => change(cost, { skipped: Object.fromEntries(Object.entries(cost.item.skipped || {}).filter(([, when]) => when !== month)) });

  const status = (cost: Cost) => {
    const isPartPaid = cost.paid > 0; const total = isPartPaid ? `${whole(cost.saved)} set aside and ${whole(cost.paid)} paid, of ${whole(cost.amount)}` : `${whole(cost.saved)} of ${whole(cost.amount)}`;
    if (cost.state === "due") return `${total}${isPartPaid ? "" : " set aside"}, due ${date(cost.due)}${cost.setAside > 0 ? `. ${whole(cost.setAside)} this month for the next time` : ""}`;
    if (cost.startsAgain) return `Paid. Saving starts again in ${monthName(cost.startsAgain)}, next due ${date(cost.due)}`;
    if (isPartPaid) return `${cost.setAside > 0 ? `${whole(cost.setAside)} a month. ` : ""}${total}, due ${date(cost.due)}`;
    return cost.setAside > 0 ? `Set aside ${whole(cost.setAside)} a month, ${total} so far, due ${date(cost.due)}` : `${total} set aside, nothing more needed, due ${date(cost.due)}`;
  };

  const row = (cost: Cost) => {
    const isOpen = open === cost.id; const last = cost.payments[cost.payments.length - 1]; const price = cost.kind === "bill" && last && !last.chosen && Math.abs(last.entry.amount - cost.amount) > cost.amount * 0.01 ? last.entry.amount : null;
    const choices = picking === cost.id ? ledger.entries.filter((entry) => entry.flow === "spent" && entry.amount > 0 && entry.categoryKey === cost.categoryKey && !taken.has(entry) && entry.date > shiftDays(today, -300) && entry.date <= today && (cost.kind === "purchases" || entry.date.slice(0, 7) >= cost.item.start)).slice(-8).reverse() : [];
    const undo = skippedNow(cost).length > 0;
    return (
      <li key={cost.id}>
        <button onClick={() => { setOpen(isOpen ? null : cost.id); setPicking(null); }} aria-expanded={isOpen} className="flex min-h-[72px] w-full items-center gap-3 px-4 py-3 text-left hover:bg-[var(--app-hover)]">
          <CategoryIcon name={cost.category} />
          <span className="min-w-0 flex-1 leading-snug">
            <span className="flex items-start gap-3"><span className="line-clamp-2 min-w-0 flex-1 break-words font-medium">{cost.name}</span><span className="shrink-0 font-semibold">{exact(cost.amount)}</span>{isOpen ? <ChevronUp aria-hidden size={18} className="mt-0.5 shrink-0 text-fintech-muted" /> : <ChevronDown aria-hidden size={18} className="mt-0.5 shrink-0 text-fintech-muted" />}</span>
            <span className="my-1.5 block"><Bar percent={((cost.saved + cost.paid) / cost.amount) * 100} color={categoryLook(cost.category).ink} /></span>
            <span className="block text-sm text-fintech-muted">{status(cost)}.</span>
            {price !== null && <span className="block text-sm font-semibold">It was {exact(price)} last time.</span>}
          </span>
        </button>
        {isOpen && (
          <div className="px-4 pb-3 text-sm">
            {cost.payments.length > 0 && <ul className="divide-y divide-[var(--app-border)] border-y border-[var(--app-border)]">{cost.payments.slice(-5).reverse().map(({ entry, used }) => (
              <li key={entry.id} className="flex min-h-11 items-center justify-between gap-3"><span className="min-w-0 py-1.5">Paid {exact(entry.amount)} at {entry.name} on {date(entry.date)}{used < entry.amount ? <span className="text-fintech-muted">, {exact(used)} of it set aside</span> : ""}</span><button onClick={() => void mark(cost, entry, false)} aria-label={`Not from this: ${entry.name} on ${date(entry.date)}`} className={`${textButton} shrink-0`}>Not from this</button></li>
            ))}</ul>}
            <div className="flex flex-wrap gap-x-5">
              <button onClick={() => setForm(cost)} className={textButton}>Change</button>
              {price !== null && <button onClick={() => void change(cost, plan(cost, price, cost.every))} className={textButton}>Plan for {exact(price)}</button>}
              <button onClick={() => setPicking(picking === cost.id ? null : cost.id)} aria-expanded={picking === cost.id} className={textButton}>Paid with another purchase</button>
              {cost.state === "due" && <button onClick={() => void change(cost, { skipped: { ...cost.item.skipped, [cost.due]: month } })} className={textButton}>Not this time</button>}
              {undo && <button onClick={() => void undoSkip(cost)} className={textButton}>Undo “not this time”</button>}
              <button onClick={() => void change(cost, { off: month })} className={textButton}>Turn off</button>
            </div>
            {picking === cost.id && (choices.length === 0 ? <p className="text-fintech-muted">No other purchases in {cost.category} yet.</p> : <ul aria-label={`Purchases in ${cost.category}`} className="divide-y divide-[var(--app-border)] border-t border-[var(--app-border)]">{choices.map((entry) => (
              <li key={entry.id} className="flex min-h-11 items-center justify-between gap-3"><span className="min-w-0 py-1.5">{entry.name}, {date(entry.date)}, {exact(entry.amount)}</span><button onClick={() => void mark(cost, entry, true).then((done) => done && setPicking(null))} aria-label={`Paid from this: ${entry.name} on ${date(entry.date)}`} className={`${textButton} shrink-0`}>Paid from this</button></li>
            ))}</ul>)}
          </div>
        )}
      </li>
    );
  };

  return (
    <div className="space-y-4">
      <div>
        <Link to="/reports" className={`${textButton} -ml-1 inline-flex min-h-11 items-center gap-0.5`}><ChevronLeft aria-hidden size={20} />Reports</Link>
        <h2 className="text-xl font-semibold">Money set aside</h2>
        <p className="max-w-2xl text-fintech-muted">A little each month, for what you save for and for costs that do not come every month.</p>
      </div>

      {running.length > 0 && (
        <section aria-label="Set aside" className="plum-panel px-4 py-5 sm:px-6">
          <div className="flex flex-wrap items-end gap-x-12 gap-y-3">
            <div><p className="text-sm text-fintech-muted">Set aside this month</p><p className="font-display text-[2.75rem] font-semibold leading-none tracking-tight sm:text-[3.5rem]">{whole(now.setAside)}</p></div>
            <div><p className="text-sm text-fintech-muted">In all</p><p className="font-display text-3xl font-semibold leading-none tracking-tight">{whole(now.reserved)}</p></div>
          </div>
          <p className="mt-3 text-sm text-fintech-muted">This is a plan. The money is still in your account, and it does not count as spent.</p>
        </section>
      )}
      {error && <p role="alert" className="text-sm font-semibold text-fintech-danger">{error}</p>}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start">
        <div className="min-w-0 space-y-4">
        <GoalList goals={goals} ledger={ledger} taken={taken} today={today} money={money} onAdd={() => setGoalForm("new")} onEdit={setGoalForm} change={change} />
        <Section title="Yearly costs" action={<button onClick={() => setForm("new")} className={`${textButton} -my-1.5 text-sm`}>Add a cost</button>}>
          {active.length === 0 ? <p className="px-4 py-3.5 text-fintech-muted">Nothing yet. {found.length > 0 ? "Start with one that was found in your entries, or add your own." : "Add one, such as insurance, property tax or gifts."}</p> : <ul className="divide-y divide-[var(--app-border)]">{active.map(row)}</ul>}
        </Section>
        </div>
        {(found.length > 0 || ended.length > 0) && <div className="min-w-0 space-y-4">
          {found.length > 0 && <Section title="Found in your entries" note="Nothing is set aside before you choose it."><ul className="divide-y divide-[var(--app-border)]">{found.map((bill) => {
            const every = bill.cycle === "year" ? 12 : 3; const monthly = monthlyFor(bill.amount, 0, bill.next, month, every);
            return <li key={bill.key} className="flex items-center gap-3 px-4 py-2.5"><CategoryIcon name={bill.category} /><span className="min-w-0 flex-1 leading-snug">
              <span className="flex items-start gap-3"><span className="line-clamp-2 min-w-0 flex-1 break-words font-medium">{bill.name}</span><span className="shrink-0 font-semibold">{exact(bill.amount)}</span></span>
              <span className="block text-sm text-fintech-muted">{bill.next.slice(0, 7) > month ? `${whole(monthly)} a month until ${date(bill.next)}` : `Due ${date(bill.next)}, then ${whole(monthly)} a month`}</span>
              <button onClick={() => void accept(bill)} aria-label={`Set aside for ${bill.name}`} className={`${textButton} text-sm`}>Set aside for this</button>
            </span></li>;
          })}</ul></Section>}
          {ended.length > 0 && <Section title="Turned off or finished"><ul className="divide-y divide-[var(--app-border)]">{ended.map((cost) => (
            <li key={cost.id} className="px-4 py-2 text-sm"><p className="pt-1 text-base font-medium">{cost.name}</p>
              <p className="text-fintech-muted">{cost.state === "done" ? (cost.kind === "goal" ? `Used in ${monthName(cost.item.finished!)}.` : "Finished.") : `Turned off in ${monthName(cost.item.off!)}.`}{cost.givenBack > 0 ? ` ${exact(cost.givenBack)} went back to what you can spend.` : ""}{cost.kept > 0 ? ` The ${exact(cost.kept)} you already had is not added there.` : ""}</p>
              <div className="flex flex-wrap gap-x-5">
                {cost.state === "off" && (cost.item.off === month ? <button onClick={() => void change(cost, { off: undefined })} aria-label={`Undo: ${cost.name}`} className={textButton}>Undo</button> : <button onClick={() => void restart(cost)} aria-label={`Turn on again: ${cost.name}`} className={textButton}>Turn on again</button>)}
                {cost.state === "done" && cost.item.finished === month && <button onClick={() => void undoFinish(cost)} aria-label={`Undo: ${cost.name}`} className={textButton}>Undo</button>}
                {cost.state === "done" && skippedNow(cost).length > 0 && <button onClick={() => void undoSkip(cost)} className={textButton}>Undo “not this time”</button>}
                {(cost.state === "done" ? cost.givenBack === 0 && cost.used === 0 : cost.item.off !== month) && <button onClick={() => void change(cost, { removed: true })} aria-label={`Remove ${cost.name}`} className={textButton}>Remove</button>}
              </div></li>
          ))}</ul></Section>}
        </div>}
      </div>

      {goalForm && <GoalForm goal={goalForm === "new" ? undefined : goalForm} month={month} money={money} onClose={() => setGoalForm(null)} onSave={(plan) => saveGoal(goalForm, plan)} />}
      {form && <CostForm cost={form === "new" ? undefined : form} categories={categories} today={today} money={money} onClose={() => setForm(null)}
        onSave={(values) => (form === "new" ? start(values) : change(form, { name: values.name, ...plan(form, values.amount, values.every, values.due) }))} />}
    </div>
  );
};
