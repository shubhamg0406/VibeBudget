import React, { useId, useState } from "react";
import { Search, X } from "lucide-react";
import type { Flow } from "../../utils/money";
import { categoryKey } from "../../utils/categoryKinds";
import { Dialog, field, primaryButton, quietButton } from "./Dialog";
import { FLOW_NAMES, PERIODS, periodLabel, periodOf, periodRange, type ListFilter, type PeriodId, type Sort } from "./rows";

interface EntryFiltersProps {
  filter: ListFilter; query: string; onQuery: (query: string) => void; onChange: (part: Partial<ListFilter>) => void; onClear: () => void;
  categories: Array<{ key: string; name: string }>; today: string; count: number; money: (value: number) => string;
  /** Shown at the end of the filters on a wide screen. */
  actions?: React.ReactNode;
}

const base = "min-h-11 rounded-xl border px-3 text-[15px] font-semibold";
const on = "border-fintech-accent/40 bg-[var(--app-accent-soft)] text-fintech-accent"; const off = "border-[var(--app-border-strong)] bg-[var(--app-panel)] hover:bg-[var(--app-ghost)]";
const SORT_NAMES: Record<Sort, string> = { newest: "Newest first", oldest: "Oldest first", largest: "Largest first", smallest: "Smallest first" };

export const EntryFilters: React.FC<EntryFiltersProps> = ({ filter, query, onQuery, onChange, onClear, categories, today, count, money, actions }) => {
  const [isOpen, setIsOpen] = useState(false); const id = useId();
  const period = periodOf(filter, today); const hasPeriod = Boolean(filter.start || filter.end);
  const chips = hiddenFilters(filter, today, money); const more = chips.filter((chip) => chip.key !== "shop").length;
  const category = filter.category ? categories.find((item) => item.key === categoryKey(filter.category!))?.name || filter.category : "";
  const amount = (value: string) => { const number = Number(value); return value.trim() && Number.isFinite(number) && number >= 0 ? number : undefined; };

  return (
    <>
      {/* The only part that stays in view while scrolling. */}
      <div className="sticky top-0 z-20 bg-[var(--app-shell)] py-1">
        <div className="relative">
        <Search aria-hidden size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-fintech-muted" />
        <input type="search" aria-label="Search entries" placeholder="Search shop, note or amount" value={query} onChange={(event) => onQuery(event.target.value)} enterKeyHint="search" autoComplete="off"
          onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
          className={`${field} !pl-10 !pr-12 [&::-webkit-search-cancel-button]:hidden`} />
        {query && <button type="button" aria-label="Clear the search" onClick={() => onQuery("")} className="absolute right-0.5 top-0.5 flex h-11 w-11 items-center justify-center rounded-lg text-fintech-muted"><X size={18} /></button>}
        </div>
      </div>
      <div className="flex flex-col gap-2 lg:flex-row lg:flex-wrap">
        <div role="group" aria-label="Type" className="flex gap-1.5 sm:gap-2">
          {([undefined, "spent", "made", "invested"] as Array<Flow | undefined>).map((flow) => (
            <button key={flow || "all"} type="button" aria-pressed={filter.flow === flow} onClick={() => onChange({ flow })} className={`${base} flex-auto lg:flex-none ${filter.flow === flow ? on : off}`}>{flow ? FLOW_NAMES[flow] : "All"}</button>
          ))}
        </div>
        <div className="flex min-w-0 gap-1.5 sm:gap-2">
          <select aria-label="Period" value={period || (hasPeriod ? "custom" : "")} className={`${base} min-w-0 flex-1 truncate !rounded-xl max-sm:!pl-2 max-sm:!pr-0 lg:w-44 lg:flex-none ${hasPeriod ? `!border-fintech-accent/40 !bg-[var(--app-accent-soft)] !text-fintech-accent` : off}`}
            onChange={(event) => { const { value } = event.target; if (value === "custom") setIsOpen(true); else onChange(value ? periodRange(value as PeriodId, today) : { start: undefined, end: undefined }); }}>
            <option value="">All time</option>
            {PERIODS.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
            <option value="custom">{hasPeriod && !period ? "Chosen dates" : "Choose dates…"}</option>
          </select>
          <select aria-label="Category" value={category} onChange={(event) => onChange({ category: event.target.value || undefined })} className={`${base} min-w-0 flex-1 truncate !rounded-xl max-sm:!pl-2 max-sm:!pr-0 lg:w-48 lg:flex-none ${category ? `!border-fintech-accent/40 !bg-[var(--app-accent-soft)] !text-fintech-accent` : off}`}>
            {/* Closed, a phone has room for one word. */}
            <option value="">{category ? "All categories" : "Category"}</option>
            {category && !categories.some((item) => item.name === category) && <option value={category}>{category}</option>}
            {categories.map((item) => <option key={item.key} value={item.name}>{item.name}</option>)}
          </select>
          <button type="button" onClick={() => setIsOpen(true)} className={`${base} shrink-0 ${more ? on : off}`}>More{more > 0 && <span> ({more})</span>}</button>
        </div>
        {actions && <div className="ml-auto flex items-center gap-5">{actions}</div>}
      </div>
      {chips.length > 0 && (
        <div role="group" aria-label="More filters" className="flex flex-wrap gap-2">
          {chips.map((chip) => <button key={chip.key} type="button" aria-label={`Remove ${chip.text}`} onClick={() => onChange(chip.without)} className={`${base} ${on} inline-flex max-w-full items-center gap-1.5`}><span className="truncate">{chip.text}</span><X aria-hidden size={16} className="shrink-0" /></button>)}
        </div>
      )}

      {isOpen && (
        <Dialog title="Filter and sort" onClose={() => setIsOpen(false)}>
          <form onSubmit={(event) => { event.preventDefault(); setIsOpen(false); }} className="space-y-4 overflow-y-auto px-5 pb-5 pt-1">
            <div className="grid grid-cols-2 gap-3">
              <Labelled id={`${id}-start`} name="From date"><input id={`${id}-start`} type="date" value={filter.start || ""} max={filter.end} onChange={(event) => onChange({ start: event.target.value || undefined })} className={`${field} min-w-0 appearance-none !px-2.5`} /></Labelled>
              <Labelled id={`${id}-end`} name="To date"><input id={`${id}-end`} type="date" value={filter.end || ""} min={filter.start} onChange={(event) => onChange({ end: event.target.value || undefined })} className={`${field} min-w-0 appearance-none !px-2.5`} /></Labelled>
              <Labelled id={`${id}-min`} name="Amount from"><input id={`${id}-min`} inputMode="decimal" defaultValue={filter.min ?? ""} onChange={(event) => onChange({ min: amount(event.target.value) })} className={field} placeholder="0" /></Labelled>
              <Labelled id={`${id}-max`} name="Amount to"><input id={`${id}-max`} inputMode="decimal" defaultValue={filter.max ?? ""} onChange={(event) => onChange({ max: amount(event.target.value) })} className={field} placeholder="Any" /></Labelled>
            </div>
            <Labelled id={`${id}-sort`} name="Order">
              <select id={`${id}-sort`} value={filter.sort || "newest"} onChange={(event) => onChange({ sort: event.target.value === "newest" ? undefined : event.target.value as Sort })} className={field}>{Object.entries(SORT_NAMES).map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select>
            </Labelled>
            <div className="flex gap-3">
              <button type="button" onClick={() => { onClear(); setIsOpen(false); }} className={quietButton}>Clear all</button>
              <button type="submit" className={`${primaryButton} flex-1`}>{count === 0 ? "Nothing found" : `Show ${count.toLocaleString("en")} ${count === 1 ? "entry" : "entries"}`}</button>
            </div>
          </form>
        </Dialog>
      )}
    </>
  );
};

const Labelled: React.FC<{ id: string; name: string; children: React.ReactNode }> = ({ id, name, children }) => <div className="min-w-0"><label htmlFor={id} className="mb-1 block text-sm text-fintech-muted">{name}</label>{children}</div>;

/** The active filters that no control shows in full, each with the change that removes it. */
export const hiddenFilters = (filter: ListFilter, today: string, money: (value: number) => string): Array<{ key: string; text: string; without: Partial<ListFilter> }> => {
  const { shop, start, end, min, max, sort } = filter;
  return [
    ...(shop ? [{ key: "shop", text: shop, without: { shop: undefined } }] : []),
    ...((start || end) && !periodOf(filter, today) ? [{ key: "dates", text: periodLabel(filter), without: { start: undefined, end: undefined } }] : []),
    ...(min !== undefined || max !== undefined ? [{ key: "amount", text: min === undefined ? `Up to ${money(max!)}` : max === undefined ? `From ${money(min)}` : `${money(min)} to ${money(max)}`, without: { min: undefined, max: undefined } }] : []),
    ...(sort && sort !== "newest" ? [{ key: "sort", text: SORT_NAMES[sort], without: { sort: undefined } }] : []),
  ];
};
