import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { useFirebase } from "../contexts/FirebaseContext";
import { useMoney } from "../hooks/useMoney";
import type { Income, Transaction } from "../types";
import { categoryKey, kindOf } from "../utils/categoryKinds";
import { CategoryIcon } from "./common/CategoryIcon";
import { getCategoryDropdownNames } from "../utils/categoryOptions";
import { convertToBaseCurrency, CURRENCIES, getCurrencySymbol } from "../utils/currencyUtils";
import { getTodayStr } from "../utils/dateUtils";
import { formatMoney } from "../utils/money";
import { addMonthsToKey } from "../utils/recurring";
import { FALLBACK_CATEGORY } from "../utils/startingCategories";
import { evaluateAmount } from "./entries/amount";
import { dangerButton, field, primaryButton, quietButton } from "./entries/Dialog";
import { keepDraft, readDraft, type Draft } from "./entries/draft";
import type { EntryType } from "./entries/rows";
import { ShopField } from "./entries/ShopField";
import { automaticIds, findShop, learnShops } from "./entries/suggest";

export interface SavedEntry { type: EntryType; name: string; amount: number; currency: string; category: string; date: string }

interface TransactionEntryProps {
  /** The entry to change. Without one, the form adds a new entry. */
  entry?: { type: EntryType; raw: Transaction | Income };
  onSaved: (saved: SavedEntry) => void;
  /** Deletes the entry, and with `stopRepeating` also its monthly rule. */
  onDelete?: (stopRepeating: boolean) => Promise<void>;
}

const label = "mb-1 block text-sm text-fintech-muted";
const chip = "min-h-11 max-w-full truncate rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-panel)] px-3.5 text-[15px] font-semibold hover:bg-[var(--app-ghost)]";
const dayOf = (date: string) => Math.min(28, Math.max(1, Number(date.slice(8, 10)) || 1));

const startWith = (entry: TransactionEntryProps["entry"], baseCurrency: string): Draft => {
  if (!entry) return { type: "expense", amount: "", isRefund: false, shop: "", category: { expense: null, income: null }, date: null, notes: "", currency: baseCurrency, repeats: false, repeatDay: null, repeatEnd: "" };
  const { type, raw } = entry; const isExpense = type === "expense"; const amount = Number(raw.amount) || 0; const formula = (raw as Transaction).amount_formula;
  const isRefund = isExpense && amount < 0;
  return {
    type, isRefund, amount: formula && !isRefund && evaluateAmount(formula) === amount ? formula : String(isRefund ? -amount : amount), shop: (isExpense ? (raw as Transaction).vendor : (raw as Income).source) || "",
    category: { expense: null, income: null, [type]: (isExpense ? (raw as Transaction).category_name : (raw as Income).category) || "" } as Draft["category"],
    date: raw.date, notes: raw.notes || "", currency: raw.currency || baseCurrency, repeats: false, repeatDay: null, repeatEnd: "",
  };
};

/** Amount, shop, category, date. Everything that is rarely needed is under More. */
export const TransactionEntry: React.FC<TransactionEntryProps> = ({ entry, onSaved, onDelete }) => {
  const { user, preferences, transactions, income, expenseCategories, incomeCategories, addTransaction, updateTransaction, addIncome, updateIncome, createRecurringRule } = useFirebase();
  const { ledger } = useMoney();
  const baseCurrency = preferences?.baseCurrency || "CAD"; const today = getTodayStr();
  const owner = user?.uid || ""; const draftId = entry ? `${entry.type}:${entry.raw.id}` : "new";
  const original = useMemo(() => startWith(entry, baseCurrency), []);
  const [restored, setRestored] = useState(() => readDraft(owner, draftId));
  const [draft, setDraft] = useState<Draft>(restored || original);
  const [isMoreOpen, setIsMoreOpen] = useState(Boolean(draft.notes || draft.repeats || draft.isRefund || draft.currency !== baseCurrency));
  const [problem, setProblem] = useState<{ at: "amount" | "shop" | "category" | "date" | "save"; text: string } | null>(null);
  const [busy, setBusy] = useState<"saving" | "deleting" | null>(null);
  const [asksAboutRule, setAsksAboutRule] = useState(false);
  const isBusy = useRef(false); const isDone = useRef(false);
  /** The entry is saved but its monthly repeat is not: the next try must not add the entry again. */
  const savedEntry = useRef<SavedEntry | null>(null);
  const amountRef = useRef<HTMLInputElement>(null); const shopRef = useRef<HTMLInputElement>(null); const categoryRef = useRef<HTMLSelectElement & HTMLInputElement>(null); const dateRef = useRef<HTMLInputElement>(null);
  const id = useId(); const errorId = `${id}-error`;

  const { type } = draft; const isExpense = type === "expense";
  const change = (part: Partial<Draft>) => { setProblem(null); setDraft((current) => ({ ...current, ...part })); };
  useEffect(() => { if (!isDone.current) keepDraft(owner, draftId, JSON.stringify(draft) === JSON.stringify(original) ? null : draft); }, [draft]);

  const categories = isExpense ? expenseCategories : incomeCategories;
  const shops = useMemo(() => { const known = new Set(categories.map((item) => categoryKey(item.name))); return learnShops(ledger.entries, type, today, (key) => known.has(key), automaticIds(isExpense ? transactions : income)); }, [ledger, type, categories, transactions, income, today]);
  const suggested = findShop(shops, draft.shop)?.category || null;
  const category = draft.category[type] ?? suggested ?? "";
  const names = useMemo(() => getCategoryDropdownNames(type, expenseCategories, incomeCategories), [type, expenseCategories, incomeCategories]);
  // The same name in other capitals is the same category. One that no longer exists stays selectable.
  const selected = names.find((name) => categoryKey(name) === categoryKey(category)) || category;
  const categoryFlow = !isExpense ? "made" : kindOf(selected, preferences?.categoryKinds) === "invested" ? "invested" : "spent";
  const options = selected && !names.includes(selected) ? [selected, ...names] : names;
  const usual = draft.shop.trim() || entry ? [] : shops.slice(0, 4);

  const typed = evaluateAmount(draft.amount);
  const amount = typed === null ? null : draft.isRefund && isExpense ? -Math.abs(typed) : typed;
  const isSum = typed !== null && /[-+*/(−×÷]/.test(draft.amount.trim().replace(/^[-−]/, ""));
  const isForeign = draft.currency !== baseCurrency;
  const date = draft.date ?? today;
  const canRepeat = !entry || (!entry.raw.recurring_rule_id && !entry.raw.is_recurring_instance);
  const isRepeated = Boolean(entry?.raw.is_recurring_instance && entry.raw.recurring_rule_id);

  /** Puts a sign where the cursor is, and keeps the number pad open. */
  const typeSign = (sign: string) => {
    const input = amountRef.current; if (!input) return;
    const at = input.selectionStart ?? input.value.length; input.focus(); input.setRangeText(sign, at, input.selectionEnd ?? at, "end");
    // The field already shows this, so the cursor stays behind the sign.
    change({ amount: input.value });
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isBusy.current) return;
    const stop = (at: "amount" | "shop" | "category" | "date", text: string) => { setProblem({ at, text }); ({ amount: amountRef, shop: shopRef, category: categoryRef, date: dateRef })[at].current?.focus(); };
    if (amount === null) return stop("amount", draft.amount.trim() ? "This amount cannot be read. Use digits, such as 12.50." : "Type the amount.");
    if (amount === 0 && !entry) return stop("amount", "Type an amount above zero.");
    const name = draft.shop.trim();
    if (!name) return stop("shop", isExpense ? "Type the shop." : "Type where the money came from.");
    if (!selected.trim() && names.length > 0) return stop("category", "Choose a category.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return stop("date", "Choose a date.");

    isBusy.current = true; setBusy("saving"); setProblem(null);
    const categoryName = selected.trim() || FALLBACK_CATEGORY[type];
    const isSameCategory = entry && categoryKey(categoryName) === categoryKey(original.category[type] || "");
    const categoryId = (isSameCategory && entry.raw.category_id) || categories.find((item) => categoryKey(item.name) === categoryKey(categoryName))?.id || "";
    const { notes, currency } = draft; const saved: SavedEntry = { type, name, amount, currency, category: categoryName, date };
    try {
      if (!savedEntry.current) {
        const shared = { date, amount, currency, category_id: categoryId, notes };
        if (isExpense) {
          const body = { ...shared, vendor: name, category_name: categoryName };
          const formula = (entry?.raw as Transaction | undefined)?.amount_formula;
          if (entry) await updateTransaction(entry.raw.id, formula && formula !== draft.amount ? { ...body, amount_formula: undefined } : body); else await addTransaction(body);
        } else {
          const body = { ...shared, source: name, category: categoryName };
          if (entry) await updateIncome(entry.raw.id, body); else await addIncome(body);
        }
        savedEntry.current = saved;
      }
      if (draft.repeats && canRepeat) await createRecurringRule({
        type, amount, notes, category_id: categoryId || undefined, original_currency: currency, original_amount: amount, is_active: true,
        ...(isExpense ? { vendor: name, category_name: categoryName } : { source: name, category: categoryName }),
        day_of_month: draft.repeatDay ?? dayOf(date), end_date: draft.repeatEnd || undefined,
        // An existing entry repeats from its next date on. Past months are never filled in.
        start_date: entry ? today : date, last_generated_month: entry ? addMonthsToKey(today.slice(0, 7), -1) : today.slice(0, 7),
      });
      isDone.current = true; keepDraft(owner, draftId, null);
      onSaved(savedEntry.current);
    } catch (error) {
      console.error("Failed to save an entry", error);
      setProblem({ at: "save", text: savedEntry.current ? "The entry is saved, but its monthly repeat is not. Try again." : "Not saved. Check your connection and try again. What you typed is still here." });
    } finally { isBusy.current = false; setBusy(null); }
  };

  const remove = async (stopRepeating: boolean) => {
    if (!onDelete || isBusy.current) return;
    isBusy.current = true; setBusy("deleting"); setProblem(null);
    try { await onDelete(stopRepeating); isDone.current = true; keepDraft(owner, draftId, null); }
    catch (error) { console.error("Failed to delete an entry", error); setProblem({ at: "save", text: "Not deleted. Check your connection and try again." }); }
    finally { isBusy.current = false; setBusy(null); }
  };

  const error = (at: string) => problem?.at === at && <p id={errorId} role="alert" className="mt-1.5 text-sm font-semibold text-fintech-danger">{problem.text}</p>;
  const invalid = (at: string) => (problem?.at === at ? { "aria-invalid": true, "aria-describedby": errorId } as const : {});

  return (
    <form onSubmit={save} noValidate className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 pb-4 pt-1">
        {!entry && (
          <div role="group" aria-label="Kind of entry" className="grid grid-cols-2 gap-1 rounded-xl bg-[var(--app-ghost)] p-1">
            {(["expense", "income"] as const).map((value) => (
              <button key={value} type="button" aria-pressed={type === value} onClick={() => { change({ type: value }); amountRef.current?.focus(); }}
                className={`min-h-11 rounded-lg text-[15px] font-semibold ${type === value ? "bg-[var(--app-panel)] text-fintech-accent shadow-sm" : "text-fintech-muted"}`}>
                {value === "expense" ? "Expense" : "Income"}
              </button>
            ))}
          </div>
        )}
        {restored && (
          <p className="flex items-center justify-between gap-3 text-sm text-fintech-muted">
            {entry ? "Your unsaved changes are back." : "This is what you typed before."}
            <button type="button" className="min-h-11 shrink-0 font-semibold text-fintech-accent" onClick={() => { setDraft(original); setRestored(null); setProblem(null); amountRef.current?.focus(); }}>{entry ? "Undo them" : "Start over"}</button>
          </p>
        )}

        <div>
          <div className="flex items-end justify-between gap-3 pointer-coarse:-mt-2 pointer-coarse:mb-1">
            <label htmlFor={`${id}-amount`} className={label}>Amount</label>
            {/* A phone's number pad has no signs. They come with the first digit; their room is always there, so nothing moves. */}
            <div role="group" aria-label="Signs for a sum" className={`mb-2 hidden gap-1.5 pointer-coarse:flex ${/\d/.test(draft.amount) ? "" : "invisible"}`}>
              {([["+", "Plus"], ["−", "Minus"], ["÷", "Divided by"]] as const).map(([sign, name]) => <button key={sign} type="button" aria-label={name} onMouseDown={(event) => event.preventDefault()} onClick={() => typeSign(sign)} className="h-11 w-11 rounded-xl border border-[var(--app-border-strong)] text-lg font-semibold text-fintech-muted">{sign}</button>)}
            </div>
          </div>
          <div className="relative">
            <span aria-hidden className="absolute left-3.5 top-1/2 -translate-y-1/2 font-display text-2xl font-semibold text-fintech-muted">{getCurrencySymbol(draft.currency)}</span>
            <input id={`${id}-amount`} ref={amountRef} data-autofocus={!entry || undefined} value={draft.amount} onChange={(event) => change({ amount: event.target.value })} inputMode="decimal" enterKeyHint="next" autoComplete="off" placeholder="0.00" {...invalid("amount")}
              onKeyDown={(event) => { if (event.key === "Enter" && !draft.shop.trim()) { event.preventDefault(); shopRef.current?.focus(); } }}
              className={`${field} min-h-16 !text-3xl font-display font-semibold tabular-nums ${getCurrencySymbol(draft.currency).length > 1 ? "!pl-14" : "!pl-10"}`} />
          </div>
          {(isSum || (isForeign && amount !== null)) && amount !== null && (
            <p aria-live="polite" className="mt-1.5 text-sm text-fintech-muted">
              {isSum && `= ${formatMoney(amount, draft.currency)}`}{isSum && isForeign && ", "}
              {isForeign && `${draft.currency}, about ${formatMoney(convertToBaseCurrency(amount, draft.currency, preferences), baseCurrency)} ${baseCurrency}`}
            </p>
          )}
          {error("amount")}
        </div>

        <div>
          <ShopField label={isExpense ? "Shop" : "From"} placeholder={isExpense ? "Shop or person" : "Employer or person"} value={draft.shop} shops={shops} onChange={(shop) => change({ shop })} inputRef={shopRef} invalid={problem?.at === "shop"} errorId={errorId} />
          {usual.length > 0 && (
            <div role="group" aria-label="Often used" className="mt-2 flex flex-wrap gap-2">
              {usual.map((shop) => <button key={shop.key} type="button" className={chip} onClick={() => { change({ shop: shop.name }); if (!draft.amount.trim()) amountRef.current?.focus(); }}>{shop.name}</button>)}
            </div>
          )}
          {error("shop")}
        </div>

        <div>
          <label htmlFor={`${id}-category`} className={label}>Category</label>
          {names.length === 0
            ? <input id={`${id}-category`} ref={categoryRef} value={category} onChange={(event) => change({ category: { ...draft.category, [type]: event.target.value } })} placeholder={`Type one, or leave empty for ${FALLBACK_CATEGORY[type]}`} className={field} {...invalid("category")} />
            : (
              <div className="relative">
              {selected && <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2"><CategoryIcon name={selected} flow={categoryFlow} size={32} /></span>}
              <select id={`${id}-category`} ref={categoryRef} value={selected} onChange={(event) => change({ category: { ...draft.category, [type]: event.target.value } })} className={`${field} ${selected ? "!pl-12" : ""}`} {...invalid("category")}>
                <option value="" disabled>Choose a category</option>
                {options.map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
              </div>
            )}
          {draft.category[type] === null && suggested && <p className="mt-1.5 text-sm text-fintech-muted">Chosen from your earlier entries.</p>}
          {error("category")}
        </div>

        <div>
          <label htmlFor={`${id}-date`} className={label}>Date{date === today && " (today)"}</label>
          <input id={`${id}-date`} ref={dateRef} type="date" value={date} onChange={(event) => change({ date: event.target.value === today && !entry ? null : event.target.value })} className={`${field} appearance-none`} {...invalid("date")} />
          {error("date")}
        </div>

        <div className="border-t border-[var(--app-border)]">
          <button type="button" aria-expanded={isMoreOpen} aria-controls={`${id}-more`} onClick={() => setIsMoreOpen(!isMoreOpen)} className="flex min-h-12 w-full items-center justify-between text-[15px] font-semibold">
            More<span className="text-sm font-normal text-fintech-muted">{isMoreOpen ? "Show less" : ["Notes", "currency", isExpense && "refund", canRepeat && "repeat"].filter(Boolean).join(", ")}</span>
          </button>
          <div id={`${id}-more`} hidden={!isMoreOpen} className="space-y-4 pt-1">
            <div><label htmlFor={`${id}-notes`} className={label}>Notes</label><textarea id={`${id}-notes`} rows={2} value={draft.notes} onChange={(event) => change({ notes: event.target.value })} className={`${field} py-3`} /></div>
            <div><label htmlFor={`${id}-currency`} className={label}>Currency</label>
              <select id={`${id}-currency`} value={draft.currency} onChange={(event) => change({ currency: event.target.value })} className={field}>
                {!CURRENCIES.some((item) => item.code === draft.currency) && <option value={draft.currency}>{draft.currency}</option>}
                {CURRENCIES.map((item) => <option key={item.code} value={item.code}>{item.code}, {item.name}</option>)}
              </select></div>
            {isExpense && <Check checked={draft.isRefund} onChange={(isRefund) => change({ isRefund })} title="This is a refund" note="Money that came back. It lowers what you spent." />}
            {canRepeat && <Check checked={draft.repeats} onChange={(repeats) => change({ repeats })} title="Repeat monthly" note={entry ? "Starts with the next date. Past months are not filled in." : "Added by itself every month."} />}
            {canRepeat && draft.repeats && (
              <div className="grid grid-cols-2 gap-3">
                <div><label htmlFor={`${id}-day`} className={label}>On day</label>
                  <select id={`${id}-day`} value={draft.repeatDay ?? dayOf(date)} onChange={(event) => change({ repeatDay: Number(event.target.value) })} className={field}>{Array.from({ length: 28 }, (_, index) => <option key={index} value={index + 1}>{index + 1}</option>)}</select></div>
                <div className="min-w-0"><label htmlFor={`${id}-end`} className={label}>Until (optional)</label><input id={`${id}-end`} type="date" value={draft.repeatEnd} onChange={(event) => change({ repeatEnd: event.target.value })} className={`${field} min-w-0 appearance-none`} /></div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Outside the scrolling part, so Save stays above the on-screen keyboard. */}
      <div className="shrink-0 border-t border-[var(--app-border)] px-5 pb-4 pt-3">
        {problem?.at === "save" && <p role="alert" className="mb-3 text-sm font-semibold text-fintech-danger">{problem.text}</p>}
        {asksAboutRule ? (
          <div role="group" aria-label="Delete a repeating entry" className="space-y-2">
            <p className="text-sm">This entry repeats every month.</p>
            <button type="button" autoFocus disabled={busy !== null} onClick={() => void remove(false)} className={`${dangerButton} w-full`}>Delete only this one</button>
            <button type="button" disabled={busy !== null} onClick={() => void remove(true)} className={`${dangerButton} w-full`}>Delete it and stop repeating</button>
            <button type="button" disabled={busy !== null} onClick={() => setAsksAboutRule(false)} className={`${quietButton} w-full`}>Keep it</button>
          </div>
        ) : (
          <div className="flex gap-3">
            {entry && onDelete && <button type="button" disabled={busy !== null} onClick={() => (isRepeated ? setAsksAboutRule(true) : void remove(false))} className={dangerButton}>{busy === "deleting" ? "Deleting…" : "Delete"}</button>}
            <button type="submit" disabled={busy !== null} className={`${primaryButton} flex-1`}>{busy === "saving" ? "Saving…" : "Save"}</button>
          </div>
        )}
      </div>
    </form>
  );
};

const Check: React.FC<{ checked: boolean; onChange: (checked: boolean) => void; title: string; note: string }> = ({ checked, onChange, title, note }) => {
  const id = useId();
  return (
    <div className="flex min-h-12 items-center gap-3">
      <input id={id} type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} aria-describedby={`${id}-note`} className="h-5 !min-h-5 w-5 shrink-0 accent-[var(--color-fintech-accent)]" />
      <label htmlFor={id} className="flex-1 cursor-pointer py-1 text-[15px] font-semibold">{title}<span id={`${id}-note`} className="block text-sm font-normal text-fintech-muted">{note}</span></label>
    </div>
  );
};
