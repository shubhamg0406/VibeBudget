import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Plus, ScanLine } from "lucide-react";
import { Link, useLocation, useNavigate, useNavigationType } from "react-router-dom";
import { useFirebase } from "../contexts/FirebaseContext";
import { useBreakpoint } from "../hooks/useBreakpoint";
import { useMoney } from "../hooks/useMoney";
import type { ExpenseCategory, Income, IncomeCategory, Transaction } from "../types";
import { categoryKey } from "../utils/categoryKinds";
import { getCategoryDropdownNames } from "../utils/categoryOptions";
import { getTodayStr } from "../utils/dateUtils";
import { totalsOf, type Flow } from "../utils/money";
import { BulkAddModal } from "./BulkAddModal";
import { AddEntry } from "./entries/AddEntry";
import { Dialog, primaryButton, quietButton } from "./entries/Dialog";
import { Duplicates, useDuplicates } from "./entries/Duplicates";
import { describeFilter, EntryFilters } from "./entries/EntryFilters";
import { EntryList } from "./entries/EntryList";
import { buildRows, filterRows, groupDays, isFiltered, readListFilter, writeListFilter, type ListFilter, type Row } from "./entries/rows";
import { Repeating } from "./entries/Repeating";
import { SheetRefresh } from "./entries/SheetRefresh";
import { StatusBar, useStatus } from "./entries/StatusBar";
import { useEntryActions } from "./entries/useEntryActions";
import { Equation, panel, plural } from "./money/parts";
import { TransactionEntry } from "./TransactionEntry";

interface TransactionsViewProps { transactions: Transaction[]; income: Income[]; expenseCategories: ExpenseCategory[]; incomeCategories: IncomeCategory[]; onRefresh: () => void }

const linkButton = "inline-flex min-h-11 items-center gap-1.5 text-[15px] font-semibold text-fintech-accent";
const entriesText = (count: number) => plural(count, "entry", "entries");

/** Every entry by day, with one search and filters that live in the address. */
export const TransactionsView: React.FC<TransactionsViewProps> = ({ transactions, income, expenseCategories, incomeCategories, onRefresh }) => {
  const { preferences } = useFirebase(); const { ledger, money } = useMoney(); const { isDesktop } = useBreakpoint();
  const navigate = useNavigate(); const { pathname, search } = useLocation(); const isBack = useNavigationType() === "POP";
  const { remove, setCategory } = useEntryActions(); const { status, say, clear } = useStatus();
  const [isAdding, setIsAdding] = useState(false); const [isScanning, setIsScanning] = useState(false); const [showsDuplicates, setShowsDuplicates] = useState(false);
  const [editing, setEditing] = useState<Row | null>(null);
  const today = getTodayStr(); const baseCurrency = preferences?.baseCurrency || "CAD";

  // ── The filter: the address, except for the search text, which reaches the address a moment after typing.
  const filter = useMemo(() => readListFilter(search), [search]);
  const [query, setQuery] = useState(filter.q || ""); const written = useRef(filter.q || ""); const timer = useRef(0);
  useEffect(() => { if ((filter.q || "") !== written.current) { written.current = filter.q || ""; window.clearTimeout(timer.current); setQuery(written.current); } }, [filter.q]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const write = (next: ListFilter) => {
    window.clearTimeout(timer.current); written.current = next.q || "";
    navigate(pathname + writeListFilter(next), { replace: true });
  };
  const change = (part: Partial<ListFilter>) => {
    const next = { ...filter, q: query.trim() || undefined, ...part };
    // A category of another type would leave nothing.
    if (part.flow && next.category && !ledger.categories.some((item) => item.key === categoryKey(next.category!) && item.flow === part.flow)) next.category = undefined;
    write(next);
  };
  const latest = useRef(change); latest.current = change;
  const onQuery = (text: string) => { setQuery(text); window.clearTimeout(timer.current); timer.current = window.setTimeout(() => latest.current({}), 300); };
  const clearFilter = () => { setQuery(""); write({}); };

  // ── The rows.
  const rows = useMemo(() => buildRows(ledger, transactions, income), [ledger, transactions, income]);
  const searched = useDeferredValue(query);
  const active = useMemo<ListFilter>(() => ({ ...filter, q: searched.trim() || undefined }), [filter, searched]);
  const shown = useMemo(() => filterRows(rows, active), [rows, active]);
  const days = useMemo(() => groupDays(shown, active.sort), [shown, active.sort]);
  const totals = useMemo(() => totalsOf(shown), [shown]);
  const filtered = isFiltered(active);
  const flows = useMemo(() => (["made", "spent", "invested"] as Flow[]).filter((flow) => shown.some((row) => row.flow === flow)), [shown]);
  const categories = useMemo(() => {
    const found = new Map<string, string>();
    for (const item of [...ledger.categories.map(({ key, name, flow }) => ({ key, name, flow })), ...rows.map((row) => ({ key: row.categoryKey, name: row.category, flow: row.flow }))]) if ((!filter.flow || item.flow === filter.flow) && !found.has(item.key)) found.set(item.key, item.name);
    return [...found].map(([key, name]) => ({ key, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [ledger, rows, filter.flow]);
  const duplicates = useDuplicates(transactions);

  // ── Selecting several, on a wide screen.
  const [isSelecting, setIsSelecting] = useState(false); const [selected, setSelected] = useState<Set<string>>(new Set()); const lastPicked = useRef<number | null>(null); const [isChanging, setIsChanging] = useState(false);
  const order = useMemo(() => days.flatMap((day) => day.rows), [days]);
  const picked = useMemo(() => (isSelecting ? order.filter((row) => selected.has(row.key)) : []), [isSelecting, order, selected]);
  const stopSelecting = useCallback(() => { setIsSelecting(false); setSelected(new Set()); lastPicked.current = null; }, []);
  useEffect(() => { if (!isDesktop) stopSelecting(); }, [isDesktop, stopSelecting]);
  useEffect(() => { lastPicked.current = null; }, [order]);
  const toggle = useCallback((row: Row, index: number, isRange: boolean) => {
    const from = isRange && lastPicked.current !== null ? lastPicked.current : index; lastPicked.current = index;
    setSelected((current) => {
      const next = new Set(current); const adds = !current.has(row.key);
      for (const item of order.slice(Math.min(from, index), Math.max(from, index) + 1)) if (adds) next.add(item.key); else next.delete(item.key);
      return next;
    });
  }, [order]);
  const selection = useMemo(() => (isSelecting ? { keys: selected, toggle } : undefined), [isSelecting, selected, toggle]);
  const pickedType = picked.length > 0 && picked.every((row) => row.type === picked[0].type) ? picked[0].type : null;

  // ── Changes, each with a way back.
  const undoWith = (undo: () => Promise<void>, done: string) => ({ label: "Undo", run: () => { clear(); void undo().then(() => say({ text: done }), (error) => { console.error("Failed to undo", error); say({ text: "Not undone. Check your connection and try again.", tone: "problem", action: undoWith(undo, done) }); }); } });
  const removeRows = async (list: Row[], stopRepeating = false) => {
    const undo = await remove(list, stopRepeating); onRefresh();
    say({ text: list.length === 1 ? `Deleted ${list[0].name}${stopRepeating ? " and its monthly repeat" : ""}.` : `Deleted ${entriesText(list.length)}.`, action: undoWith(undo, list.length === 1 ? `${list[0].name} is back.` : `${entriesText(list.length)} are back.`) });
  };
  const inBulk = async (action: () => Promise<void>) => {
    setIsChanging(true);
    try { await action(); stopSelecting(); } catch (error) { console.error("Failed to change entries", error); say({ text: "Not everything was changed. Check your connection and try again.", tone: "problem" }); } finally { setIsChanging(false); }
  };
  const moveTo = (name: string) => inBulk(async () => {
    const list = picked; const undo = await setCategory(list, name); onRefresh();
    say({ text: `${entriesText(list.length)} moved to ${name}.`, action: undoWith(undo, "The categories are back as they were.") });
  });

  const fullFilter = describeFilter(active, (value) => money(value, value % 1 ? 2 : 0));
  return (
    <div className="mx-auto max-w-4xl space-y-3 pb-24">
      <div className="flex flex-wrap items-center gap-x-5">
        <p className="mr-auto text-sm text-fintech-muted">{rows.length > 0 && entriesText(rows.length)}</p>
        {isDesktop && rows.length > 0 && <button type="button" aria-pressed={isSelecting} onClick={() => (isSelecting ? stopSelecting() : setIsSelecting(true))} className={linkButton}>{isSelecting ? "Stop selecting" : "Select"}</button>}
        <Repeating />
        <button type="button" onClick={() => setIsScanning(true)} className={linkButton}><ScanLine aria-hidden size={17} />Scan receipt</button>
        {isDesktop && rows.length > 0 && <button type="button" onClick={() => setIsAdding(true)} className={`${primaryButton} inline-flex items-center gap-1.5`}><Plus aria-hidden size={18} />Add</button>}
      </div>

      {rows.length > 0 && <EntryFilters filter={active} query={query} onQuery={onQuery} onChange={change} onClear={clearFilter} categories={categories} today={today} count={shown.length} />}

      {filtered && (
        <section aria-label="Shown entries" className={`${panel} sticky top-0 z-20 flex items-center justify-between gap-3 py-1.5 pl-4 pr-2 shadow-sm`}>
          <div className="min-w-0 py-1">
            <p className="line-clamp-2 break-words text-[15px] font-semibold">{fullFilter}</p>
            <p aria-live="polite" className="text-sm tabular-nums text-fintech-muted">{flows.length === 1 ? `${entriesText(shown.length)}, ${money(totals[flows[0]])} in total` : entriesText(shown.length)}</p>
          </div>
          <button type="button" onClick={clearFilter} className="min-h-11 shrink-0 rounded-lg px-3 text-[15px] font-semibold text-fintech-accent hover:bg-[var(--app-ghost)]">Show all</button>
        </section>
      )}
      {!filtered && <SheetRefresh />}
      {!filtered && duplicates.length > 0 && (
        <p className="flex flex-wrap items-center gap-x-3 text-sm text-fintech-muted">{plural(duplicates.length, "entry looks", "entries look")} like a duplicate.<button type="button" onClick={() => setShowsDuplicates(true)} className={linkButton}>Review</button></p>
      )}
      {filtered && flows.length > 1 && <div className={`${panel} px-4 py-2`}><Equation totals={totals} money={money} /></div>}

      {rows.length === 0 ? (
        <section className={`${panel} px-5 py-8 text-center`}>
          <h2 className="text-lg font-bold">No entries yet</h2>
          <p className="mx-auto mt-1 max-w-sm text-[15px] text-fintech-muted">Add what you spend and what you make. You can also bring in a list you already have.</p>
          <div className="mx-auto mt-5 flex max-w-xs flex-col gap-3">
            <button type="button" onClick={() => setIsAdding(true)} className={primaryButton}>Add your first entry</button>
            <Link to="/settings/import" className={`${quietButton} flex items-center justify-center`}>Import a file</Link>
            <Link to="/settings/google-sheet" className={`${quietButton} flex items-center justify-center`}>Connect a Google Sheet</Link>
          </div>
        </section>
      ) : shown.length === 0 ? (
        <section className="px-4 py-12 text-center"><h2 className="text-lg font-bold">Nothing found</h2><p className="mt-1 text-[15px] text-fintech-muted">Try another word, or show all entries.</p></section>
      ) : (
        <EntryList key="list" days={days} today={today} baseCurrency={baseCurrency} address={writeListFilter({ ...filter, q: undefined })} returning={isBack || !isFiltered(filter)} onOpen={setEditing} selection={selection} />
      )}

      {!filtered && shown.length > 0 && <section aria-label="Totals" className={`${panel} px-4 py-3`}><p className="text-sm text-fintech-muted">All {entriesText(shown.length)}</p><Equation totals={totals} money={money} /></section>}

      {!isDesktop && rows.length > 0 && <button type="button" onClick={() => setIsAdding(true)} className="fixed bottom-[calc(var(--mobile-nav-offset)+8px)] right-4 z-40 inline-flex min-h-14 items-center gap-1.5 rounded-2xl bg-fintech-accent px-5 text-base font-semibold text-white shadow-lg"><Plus aria-hidden size={20} />Add</button>}

      {isSelecting && (
        <section aria-label="Selected entries" className="fixed bottom-6 left-60 right-0 z-50 flex justify-center px-6">
          <div className="flex w-full max-w-4xl flex-wrap items-center gap-3 rounded-2xl border border-[var(--app-border-strong)] bg-[var(--app-panel)] px-4 py-3 shadow-xl">
            <p role="status" className="mr-auto text-[15px] font-semibold">{picked.length === 0 ? "Pick entries. Hold Shift to pick a range." : `${entriesText(picked.length)} selected`}</p>
            {picked.length < shown.length && <button type="button" onClick={() => setSelected(new Set(order.map((row) => row.key)))} className={linkButton}>Select all {shown.length.toLocaleString("en")}</button>}
            {picked.length > 0 && (pickedType
              ? <select aria-label="Change category" value="" disabled={isChanging} onChange={(event) => void moveTo(event.target.value)} className={quietButton}><option value="" disabled>Change category</option>{getCategoryDropdownNames(pickedType, expenseCategories, incomeCategories).map((name) => <option key={name} value={name}>{name}</option>)}</select>
              : <span className="text-sm text-fintech-muted">Pick only expenses or only income to change the category.</span>)}
            {picked.length > 0 && <button type="button" disabled={isChanging} onClick={() => void inBulk(() => removeRows(picked))} className="min-h-12 rounded-xl border border-fintech-danger/40 px-4 text-[15px] font-semibold text-fintech-danger disabled:opacity-60">{isChanging ? "Working…" : "Delete"}</button>}
            <button type="button" onClick={stopSelecting} className={quietButton}>Done</button>
          </div>
        </section>
      )}

      <AddEntry isOpen={isAdding} onClose={() => setIsAdding(false)} afterSaving={(saved) => {
        onRefresh();
        const isShown = !filtered || (!active.shop && !active.q && active.min === undefined && active.max === undefined && (!active.start || saved.date >= active.start) && (!active.end || saved.date <= active.end) && (!active.category || categoryKey(active.category) === categoryKey(saved.category)) && (!active.flow || (active.flow === "made") === (saved.type === "income")));
        return isShown ? undefined : { action: { label: "Show all", run: clearFilter } };
      }} />
      {editing && (
        <Dialog title={editing.type === "income" ? "Edit income" : "Edit expense"} onClose={() => setEditing(null)}>
          <TransactionEntry key={editing.key} entry={editing} onSaved={() => { setEditing(null); onRefresh(); say({ text: "Saved." }); }} onDelete={async (stopRepeating) => { await removeRows([editing], stopRepeating); setEditing(null); }} />
        </Dialog>
      )}
      {showsDuplicates && duplicates.length > 0 && (
        <Duplicates groups={duplicates} baseCurrency={baseCurrency} onClose={() => setShowsDuplicates(false)} onDelete={async (ids) => { const extra = new Set(ids); await removeRows(rows.filter((row) => row.type === "expense" && extra.has(String(row.raw.id)))); setShowsDuplicates(false); }} />
      )}
      {isScanning && <BulkAddModal expenseCategories={expenseCategories} incomeCategories={incomeCategories} onClose={() => setIsScanning(false)} onRefresh={() => { onRefresh(); setIsScanning(false); }} />}
      <StatusBar status={status} onClose={clear} />
    </div>
  );
};
