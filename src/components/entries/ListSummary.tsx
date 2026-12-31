import React, { useMemo } from "react";
import { totalsOf, type Flow } from "../../utils/money";
import { COLORS, panel, plural } from "../money/parts";
import { CategoryIcon, categoryLook } from "../common/CategoryIcon";
import { barWidth } from "../../utils/barWidth";
import { isFiltered, topOf, type ListFilter, type Row } from "./rows";

const FLOWS: Array<[Flow, string]> = [["spent", "Spent"], ["made", "Income"], ["invested", "Invested"]];
const TOP_TITLES: Record<Flow, string> = { spent: "Most spent on", made: "Most came from", invested: "Most invested in" };
const SHOWN = 6;

/** What the listed entries add up to, beside the list on a wide screen. A tap filters the list, a second tap takes it back. */
export const ListSummary: React.FC<{ rows: Row[]; filter: ListFilter; onChange: (part: Partial<ListFilter>) => void; money: (value: number) => string }> = ({ rows, filter, onChange, money }) => {
  const totals = useMemo(() => totalsOf(rows), [rows]);
  const listed = FLOWS.filter(([id]) => rows.some((row) => row.flow === id));
  const flow = filter.flow || listed[0]?.[0] || "spent";
  // Within one category, its shops say more.
  const by = filter.category ? "shop" : "category";
  const top = useMemo(() => topOf(rows, flow, by), [rows, flow, by]); const most = top[0]?.amount || 1;
  // Only a whole time has something left over, not a selection of entries.
  const isWhole = !filter.flow && !filter.category && !filter.shop && !filter.q && filter.min === undefined && filter.max === undefined;
  const row = "flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-2 text-left hover:bg-[var(--app-hover)]"; const on = "bg-[var(--app-accent-soft)]";

  return (
    <aside aria-label="Summary of the list" className="sticky top-16 max-h-[calc(100dvh-5rem)] space-y-3 self-start overflow-y-auto">
      <section className={`${panel} p-3`}>
        <h2 className="px-2 pb-1 text-lg font-semibold leading-snug">In this list</h2>
        {!isFiltered(filter) && <p className="px-2 text-sm text-fintech-muted">{plural(rows.length, "entry", "entries")}</p>}
        {listed.map(([id, name]) => (
          <button key={id} type="button" aria-pressed={filter.flow === id} onClick={() => onChange({ flow: filter.flow === id ? undefined : id })} className={`${row} ${filter.flow === id ? on : ""}`}>
            <span className="flex items-center gap-2"><span aria-hidden className="h-2.5 w-2.5 rounded-[3px]" style={{ background: COLORS[id] }} />{name}</span><span className="font-bold tabular-nums">{money(totals[id])}</span>
          </button>
        ))}
        {isWhole && <p className="mt-1 flex min-h-11 items-center justify-between gap-3 border-t border-[var(--app-border)] px-2"><span>Left over</span><span className="font-bold tabular-nums">{money(totals.leftOver)}</span></p>}
      </section>
      {top.length > 0 && (
        <section className={`${panel} p-3`}>
          <h2 className="px-2 pb-1 text-lg font-semibold leading-snug">{by === "shop" ? "Shops" : TOP_TITLES[flow]}</h2>
          {top.slice(0, SHOWN).map((item) => {
            const isOn = by === "shop" && Boolean(filter.shop);
            return (
              <button key={item.key} type="button" aria-pressed={isOn} onClick={() => onChange(by === "shop" ? { shop: isOn ? undefined : item.name } : { flow, category: item.name })} className={`${row} ${isOn ? on : ""} py-1.5`}>
                {by === "category" && <CategoryIcon name={item.name} flow={flow} size={32} />}
                <span className="min-w-0 flex-1">
                  <span className="flex justify-between gap-3"><span className="truncate">{item.name}</span><span className="shrink-0 font-semibold tabular-nums">{money(item.amount)}</span></span>
                  <span aria-hidden className="mt-1 block h-1.5 rounded-full bg-[var(--app-track)]"><span className="block h-full rounded-full" style={{ width: barWidth((Math.max(0, item.amount) / Math.max(0.01, most)) * 100, 2), background: by === "category" ? categoryLook(item.name, flow).ink : COLORS[flow] }} /></span>
                </span>
              </button>
            );
          })}
          {filter.category && <button type="button" onClick={() => onChange({ category: undefined, shop: undefined })} className="min-h-11 px-2 text-[15px] font-semibold text-fintech-accent">All categories</button>}
          {top.length > SHOWN && <p className="px-2 pt-1 text-sm text-fintech-muted">And {top.length - SHOWN} more, {money(totalsOf(rows.filter((item) => item.flow === flow && !top.slice(0, SHOWN).some((shown) => shown.key === (by === "shop" ? item.shop : item.categoryKey))))[flow])}</p>}
        </section>
      )}
    </aside>
  );
};
