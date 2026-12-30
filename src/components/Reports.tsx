import React, { useMemo, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { useMoney } from "../hooks/useMoney";
import { getTodayStr } from "../utils/dateUtils";
import {
  baselinesFor, byMonth, compareCategories, entriesLink, monthRange, lastMonths, rangeOf, savingsRate, shortDate, totalsIn, wholeMonths, yearByMonth,
  type CategoryChange, type CompareWith, type Flow, type Ledger, type Period, type Range, type Totals,
} from "../utils/money";
import { addMonthsToKey, listMonthsInclusive } from "../utils/recurring";
import { Bar, COLORS, Equation, panel, plural, Section } from "./money/parts";

const LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthName = (month: string) => LONG[Number(month.slice(5, 7)) - 1];
const longMonth = (month: string) => `${monthName(month)} ${month.slice(0, 4)}`;
const longDate = (date: string) => `${shortDate(date)} ${date.slice(0, 4)}`;
const isDate = (value: string | null): value is string => /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(value || "");

const readPeriod = (query: URLSearchParams, today: string): Period => {
  const month = query.get("month") || ""; const year = query.get("year") || ""; const start = query.get("start"); const end = query.get("end");
  if (isDate(start) && isDate(end)) return start <= end ? { type: "custom", start, end } : { type: "custom", start: end, end: start };
  if (/^\d{4}$/.test(year)) return { type: "year", year: Number(year) };
  return { type: "month", month: /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : today.slice(0, 7) };
};
const COMPARE: Record<Period["type"], Array<[CompareWith, string]>> = {
  month: [["usual", "your usual month"], ["before", "the month before"], ["year", "the same month last year"]],
  year: [["year", "the year before"]],
  custom: [["before", "the days before"], ["year", "the same days last year"]],
};

const segment = (active: boolean) => `flex-1 rounded-lg px-3 text-sm font-semibold ${active ? "bg-fintech-accent text-white" : "text-fintech-muted hover:text-[var(--app-text)]"}`;
const textButton = "inline-flex items-center gap-1 text-sm font-semibold text-fintech-accent";

/** Made next to what went out, month by month. A tap opens that month. */
const Trend: React.FC<{ rows: Array<Totals & { month: string }>; selected?: string; money: (value: number, digits?: number) => string; onPick: (month: string) => void }> = ({ rows, selected, money, onPick }) => {
  const top = Math.max(1, ...rows.map((row) => Math.max(row.made, Math.max(0, row.spent) + Math.max(0, row.invested))));
  const height = (value: number) => `${Math.max(value > 0 ? 1.5 : 0, (value / top) * 100)}%`;
  const [hovered, setHovered] = useState<string | null>(null);
  const shown = rows.find((row) => row.month === (hovered || selected)) || rows[rows.length - 1];
  return (
    <div className="mt-2">
      <p className="text-[13px] tabular-nums text-fintech-muted" aria-live="polite"><span className="font-semibold text-[var(--app-text)]">{longMonth(shown.month)}</span>: made {money(shown.made, 0)}, spent {money(shown.spent, 0)}, invested {money(shown.invested, 0)}</p>
      <div className="mt-2 flex gap-1 border-b border-[var(--app-border-strong)]" onMouseLeave={() => setHovered(null)}>
        {rows.map((row) => (
          <button key={row.month} onClick={() => onPick(row.month)} onMouseEnter={() => setHovered(row.month)} onFocus={() => setHovered(row.month)} onBlur={() => setHovered(null)}
            aria-label={`${longMonth(row.month)}: made ${money(row.made)}, spent ${money(row.spent)}, invested ${money(row.invested)}`}
            className={`flex h-36 min-w-0 flex-1 items-end justify-center gap-0.5 rounded-t-md ${row.month === selected ? "bg-[var(--app-ghost)]" : "hover:bg-[var(--app-ghost)]"}`}>
            <span className="w-2/5 max-w-4 rounded-t" style={{ height: height(row.made), background: COLORS.made }} />
            <span className="flex h-full w-2/5 max-w-4 flex-col justify-end gap-0.5">
              {row.invested > 0 && <span className="rounded-t" style={{ height: height(row.invested), background: COLORS.invested }} />}
              {row.spent > 0 && <span className={row.invested > 0 ? "" : "rounded-t"} style={{ height: height(row.spent), background: COLORS.spent }} />}
            </span>
          </button>
        ))}
      </div>
      <div aria-hidden className="mt-1 flex gap-1 text-center text-[11px] text-fintech-muted">{rows.map((row) => <span key={row.month} className={`min-w-0 flex-1 ${row.month === selected ? "font-bold text-[var(--app-text)]" : ""}`}>{monthName(row.month).slice(0, rows.length > 8 ? 1 : 3)}</span>)}</div>
      <div className="mt-2 flex gap-4 text-[13px] text-fintech-muted">{(["made", "spent", "invested"] as const).map((flow) => <span key={flow} className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: COLORS[flow] }} />{flow === "made" ? "Made" : flow === "spent" ? "Spent" : "Invested"}</span>)}</div>
    </div>
  );
};

/** One category over the last twelve months, with its budget as a line. */
const History: React.FC<{ ledger: Ledger; category: CategoryChange; until: string; money: (value: number, digits?: number) => string }> = ({ ledger, category, until, money }) => {
  const rows = useMemo(() => {
    const first = ledger.entries[0]?.date.slice(0, 7) || until; const from = [addMonthsToKey(until, -11), first].sort().pop()!;
    return listMonthsInclusive(from, until).map((month) => ({ month, amount: compareCategories(ledger, monthRange(month), category.flow, [], (entry) => entry.categoryKey === category.key).find((item) => item.key === category.key)?.amount || 0 }));
  }, [ledger, category.key, category.flow, until]);
  if (rows.length < 2) return null;
  const top = Math.max(1, category.target, ...rows.map((row) => row.amount)); const average = rows.reduce((total, row) => total + row.amount, 0) / rows.length;
  return (
    <div className="pt-3">
      <p className="text-[13px] text-fintech-muted">{money(average, 0)} a month on average over {plural(rows.length, "month")}{category.target > 0 ? `, ${category.flow === "made" ? "target" : "budget"} ${money(category.target, 0)}` : ""}</p>
      <div className="relative mt-2 flex h-16 items-end gap-1 border-b border-[var(--app-border-strong)]">
        {rows.map((row) => <Link key={row.month} to={entriesLink({ flow: category.flow, category: category.name, ...monthRange(row.month) })} title={`${longMonth(row.month)}: ${money(row.amount)}`} aria-label={`${longMonth(row.month)}: ${money(row.amount)}`} className="flex h-full min-w-0 flex-1 items-end justify-center hover:bg-[var(--app-ghost)]"><span className="w-3/5 max-w-5 rounded-t" style={{ background: COLORS[category.flow], height: `${row.amount > 0 ? Math.max(3, (row.amount / top) * 100) : 0}%` }} /></Link>)}
        {category.target > 0 && <span aria-hidden className="pointer-events-none absolute inset-x-0 border-t border-dashed border-[var(--app-text)]" style={{ bottom: `${(category.target / top) * 100}%` }} />}
      </div>
      <div aria-hidden className="mt-1 flex gap-1 text-center text-[11px] text-fintech-muted">{rows.map((row) => <span key={row.month} className="min-w-0 flex-1">{monthName(row.month).slice(0, 1)}</span>)}</div>
    </div>
  );
};

interface CompareProps { ledger: Ledger; items: CategoryChange[]; range: Range; until: string; months: number; compared: string | null; money: (value: number, digits?: number) => string; empty: string }

const CompareList: React.FC<CompareProps> = ({ ledger, items, range, until, months, compared, money, empty }) => {
  const [open, setOpen] = useState<string | null>(null); const [showAll, setShowAll] = useState(false);
  const active = items.filter((item) => Math.abs(item.amount) >= 0.005 || Math.abs(item.change) >= 0.005); const quiet = items.filter((item) => !active.includes(item));
  const top = Math.max(1, ...active.map((item) => Math.max(item.amount, item.usual || 0)));
  const change = (item: { amount: number; usual: number | null; change: number }, flow: Flow) => {
    if (item.usual === null || !compared) return null;
    if (Math.abs(item.change) < 0.5) return <span className="text-fintech-muted">same</span>;
    const matters = flow === "spent" && item.change >= Math.max(ledger.minimum, item.usual * 0.05);
    return <span className={matters ? "font-semibold text-[var(--app-text)]" : "text-fintech-muted"}>{money(Math.abs(item.change), 0)} {item.change > 0 ? "more" : "less"}</span>;
  };
  return (
    <>
      {active.length === 0 && <p className="pt-1 text-sm text-fintech-muted">{empty}</p>}
      <ul className="mt-1 divide-y divide-[var(--app-border)]">
        {[...active, ...(showAll ? quiet : [])].map((item) => {
          const isOpen = open === item.key; const budget = item.target * months;
          return (
            <li key={item.key}>
              <button onClick={() => setOpen(isOpen ? null : item.key)} aria-expanded={isOpen} className="block w-full py-3 text-left">
                <span className="mb-2 flex items-baseline justify-between gap-3 text-sm"><span className="min-w-0 truncate font-semibold">{item.name}</span><span className="flex shrink-0 items-baseline gap-2 tabular-nums"><span className="text-[13px]">{change(item, item.flow)}</span><span className="font-semibold">{money(item.amount)}</span>{isOpen ? <ChevronUp size={16} className="self-center text-fintech-muted" /> : <ChevronDown size={16} className="self-center text-fintech-muted" />}</span></span>
                <Bar tone={item.flow} percent={(item.amount / top) * 100} mark={item.usual === null ? null : (item.usual / top) * 100} />
              </button>
              {isOpen && (
                <div className="pb-4">
                  {budget > 0 && <p className="text-[13px] text-fintech-muted">{money(item.amount)} of {item.flow === "made" ? "a target of" : "a budget of"} {money(budget, 0)}{item.flow === "spent" && item.amount > budget ? <span className="font-semibold text-fintech-danger">, {money(item.amount - budget)} over</span> : ""}</p>}
                  <ul>
                    {item.shops.filter((shop) => shop.count > 0 || Math.abs(shop.change) >= 0.5).slice(0, 6).map((shop) => {
                      const text = <><span className="min-w-0 truncate">{shop.name}{shop.count > 1 && <span className="text-fintech-muted"> ×{shop.count}</span>}</span><span className="flex shrink-0 gap-2 tabular-nums"><span className="text-[13px]">{change(shop, item.flow)}</span><span>{money(shop.amount)}</span></span></>;
                      return <li key={shop.shop}>{shop.count > 0 ? <Link to={entriesLink({ flow: item.flow, category: item.name, shop: shop.name, ...range })} className="flex min-h-11 items-center justify-between gap-3 text-sm hover:text-fintech-accent">{text}</Link> : <span className="flex min-h-11 items-center justify-between gap-3 text-sm">{text}</span>}</li>;
                    })}
                  </ul>
                  {item.count > 0 && <Link to={entriesLink({ flow: item.flow, category: item.name, ...range })} className={`${textButton} min-h-11`}>See {item.count === 1 ? "the entry" : `all ${item.count.toLocaleString("en")} entries`} <ChevronRight size={16} /></Link>}
                  <History ledger={ledger} category={item} until={until} money={money} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {quiet.length > 0 && <button onClick={() => setShowAll(!showAll)} aria-expanded={showAll} className={textButton}>{showAll ? "Hide categories without entries" : `Show ${plural(quiet.length, "category", "categories")} without entries`}</button>}
    </>
  );
};

const YearTable: React.FC<{ ledger: Ledger; year: number; today: string; money: (value: number, digits?: number) => string; onPick: (month: string) => void }> = ({ ledger, year, today, money, onPick }) => {
  const { rows, total } = yearByMonth(ledger, year, today); const cell = "px-1 text-right tabular-nums sm:px-3";
  const amount = (value: number) => money(value).replace(/^(-?)[^\d-]+/, "$1");
  const cells = (row: Totals, range: Range) => <>
    {(["made", "spent", "invested"] as const).map((flow) => <td key={flow} className={cell}><Link to={entriesLink({ flow, ...range })} className="flex min-h-11 items-center justify-end hover:text-fintech-accent hover:underline">{amount(row[flow])}</Link></td>)}
    <td className={`${cell} font-semibold ${row.leftOver < 0 && range.end < today ? "text-fintech-danger" : ""}`}>{amount(row.leftOver)}</td>
  </>;
  return (
    <div className="-mx-2 mt-1 overflow-x-auto">
      <table className="w-full text-[11px] sm:text-sm">
        <thead><tr className="text-xs text-fintech-muted"><th scope="col" className="px-1 text-left font-medium sm:px-3"><span className="sr-only">Month</span></th>{["Made", "Spent", "Invested", "Left over"].map((name) => <th key={name} scope="col" className={`${cell} h-9 whitespace-nowrap font-medium`}>{name}</th>)}</tr></thead>
        <tbody>{rows.map((row) => <tr key={row.month} className="border-t border-[var(--app-border)]"><th scope="row" className="px-1 text-left font-medium sm:px-3"><button onClick={() => onPick(row.month)} aria-label={longMonth(row.month)} className="font-semibold text-fintech-accent"><span className="sm:hidden">{monthName(row.month).slice(0, 3)}</span><span className="hidden sm:inline">{monthName(row.month)}</span></button></th>{cells(row, monthRange(row.month))}</tr>)}</tbody>
        <tfoot><tr className="border-t-2 border-[var(--app-text)] font-bold"><th scope="row" className="px-1 text-left sm:px-3">Total</th>{cells(total, { start: `${year}-01-01`, end: `${year}-12-31` })}</tr></tfoot>
      </table>
    </div>
  );
};

/** What was made, spent, invested and left over in a month, a year or any dates, and what changed. */
export const Reports: React.FC = () => {
  const { ledger, money } = useMoney();
  const [query, setQuery] = useSearchParams();
  const today = getTodayStr(); const period = readPeriod(query, today); const range = rangeOf(period);
  const whole = period.type === "custom" ? wholeMonths(period) : 0;
  const options: Array<[CompareWith, string]> = whole ? [["before", whole === 1 ? "the month before" : `the ${whole} months before`], ["year", whole === 1 ? "the same month last year" : "the same months last year"]] : COMPARE[period.type]; const compare = options.find(([id]) => id === query.get("compare"))?.[0] || options[0][0];
  const open = (next: Period, extra: Record<string, string> = {}) => setQuery({ ...(next.type === "month" ? { month: next.month } : next.type === "year" ? { year: String(next.year) } : { start: next.start, end: next.end }), ...extra });
  const openMonth = (month: string) => open({ type: "month", month });
  const isRunning = range.start <= today && range.end > today;

  const id = JSON.stringify([period, compare]);
  const data = useMemo(() => {
    const baselines = baselinesFor(ledger, period, compare, today); const totals = totalsIn(ledger, range);
    const list = (flow: Flow) => compareCategories(ledger, range, flow, baselines);
    return { baselines, totals, spent: list("spent"), made: list("made"), invested: list("invested") };
  }, [ledger, id, today]);
  const { totals, baselines } = data; const rate = savingsRate(totals);

  const step = (by: number) => { if (period.type === "month") openMonth(addMonthsToKey(period.month, by)); else if (period.type === "year") open({ type: "year", year: period.year + by }); };
  const anchor = period.type === "month" ? period.month : range.end > today ? today.slice(0, 7) : range.end.slice(0, 7);
  const trendMonths = period.type === "year" ? [] : period.type === "month" ? listMonthsInclusive(addMonthsToKey(period.month, -11), period.month) : listMonthsInclusive(range.start.slice(0, 7), range.end.slice(0, 7)).slice(-24);
  const first = ledger.entries[0]?.date.slice(0, 7);
  const trend = byMonth(ledger, trendMonths.filter((month) => !first || month >= first));
  const yearRows = period.type === "year" ? yearByMonth(ledger, period.year, today).rows : [];

  const compared = baselines.length === 0 ? null : period.type === "month" && isRunning
    ? compare === "usual" ? `the same days of your last ${baselines.length} full months` : `${shortDate(baselines[0].start)} to ${longDate(baselines[0].end)}`
    : compare === "usual" ? `the middle of the ${baselines.length} full months before` : `${longDate(baselines[0].start)} to ${longDate(baselines[0].end)}`;
  const whyNot = period.type === "month" && compare === "usual" ? "Your usual month shows after two full months of entries." : "Your entries do not go back far enough to compare.";
  const days = Math.max(1, Math.round((Date.parse(isRunning ? today : range.end) - Date.parse(range.start)) / 86_400_000) + 1);
  const months = period.type === "month" ? 1 : period.type === "year" ? Math.max(1, yearRows.length) : whole;
  const listProps = { ledger, range, until: anchor, months, compared, money };
  const hasInvested = data.invested.length > 0;

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div role="group" aria-label="Period" className={`${panel} flex gap-1 p-1 sm:w-72`}>
          <button aria-pressed={period.type === "month"} onClick={() => openMonth(anchor)} className={segment(period.type === "month")}>Month</button>
          <button aria-pressed={period.type === "year"} onClick={() => open({ type: "year", year: Number(range.end.slice(0, 4)) })} className={segment(period.type === "year")}>Year</button>
          <button aria-pressed={period.type === "custom"} onClick={() => open({ type: "custom", start: range.start, end: range.end > today && range.start <= today ? today : range.end })} className={segment(period.type === "custom")}>Dates</button>
        </div>
        {period.type === "custom" ? (
          <div className="flex flex-1 items-center gap-2 text-sm">
            <input type="date" aria-label="From" value={period.start} onChange={(event) => isDate(event.target.value) && open({ ...period, start: event.target.value }, { compare })} className="min-w-0 flex-1 sm:flex-none" /> to
            <input type="date" aria-label="To" value={period.end} onChange={(event) => isDate(event.target.value) && open({ ...period, end: event.target.value }, { compare })} className="min-w-0 flex-1 sm:flex-none" />
          </div>
        ) : (
          <div className="flex items-center justify-between gap-1 sm:justify-start">
            <button onClick={() => step(-1)} aria-label={period.type === "month" ? "Month before" : "Year before"} className="flex w-11 items-center justify-center rounded-lg text-fintech-accent hover:bg-[var(--app-ghost)]"><ChevronLeft size={20} /></button>
            {period.type === "month"
              ? <label className="relative flex min-h-11 min-w-44 items-center justify-center text-lg font-bold">{longMonth(period.month)}<input type="month" aria-label="Choose a month" value={period.month} onChange={(event) => /^\d{4}-\d{2}$/.test(event.target.value) && openMonth(event.target.value)} onClick={(event) => { try { event.currentTarget.showPicker(); } catch { /* the arrows work everywhere */ } }} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" /></label>
              : <span className="min-w-44 text-center text-lg font-bold">{period.year}</span>}
            <button onClick={() => step(1)} disabled={range.end >= today} aria-label={period.type === "month" ? "Month after" : "Year after"} className="flex w-11 items-center justify-center rounded-lg text-fintech-accent hover:bg-[var(--app-ghost)] disabled:opacity-30"><ChevronRight size={20} /></button>
          </div>
        )}
      </div>

      {period.type === "custom" && (
        <div role="group" aria-label="Quick dates" className="grid grid-cols-3 gap-2 sm:max-w-md">
          {[3, 6, 12].map((count) => { const quick = lastMonths(today, count); const active = quick.start === period.start && quick.end === period.end; return (
            <button key={count} aria-pressed={active} onClick={() => open({ type: "custom", ...quick }, { compare: "year" })} className={`rounded-lg border px-1 text-[13px] font-semibold ${active ? "border-fintech-accent text-fintech-accent" : "border-[var(--app-border)] bg-[var(--app-panel)] text-fintech-muted hover:text-[var(--app-text)]"}`}>Last {count} months</button>
          ); })}
        </div>
      )}

      <section className={`${panel} px-4 py-3`}>
        <Equation totals={totals} range={range} money={money} isRunning={isRunning} />
        <p className="border-t border-[var(--app-border)] pt-3 text-[13px] text-fintech-muted">
          {rate === null ? "No income was entered for this time, so there is no savings rate." : rate >= 0 ? `Savings rate ${Math.round(rate)}%: the share of what you made that you did not spend.` : `You spent ${money(totals.spent - totals.made)} more than you made${isRunning ? " so far" : ""}.`}
          {totals.spent > 0 && ` ${money(totals.spent / days, 0)} a day on average${isRunning ? " so far" : ""}.`}
        </p>
      </section>

      {period.type === "year" && <Section title="Month by month"><YearTable ledger={ledger} year={period.year} today={today} money={money} onPick={openMonth} /></Section>}

      <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
        <Section title="What you spent it on" note={compared ? <>Compared with {compared}.</> : ledger.entries.length > 0 ? whyNot : undefined}>
          {options.length > 1 && <label className="mt-1 flex items-center gap-2 text-[13px] text-fintech-muted">Compare with
            <select value={compare} onChange={(event) => open(period, { compare: event.target.value })} className="min-w-0 border-0 bg-transparent px-1 text-[13px] font-semibold text-fintech-accent">{options.map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select></label>}
          <CompareList {...listProps} items={data.spent} empty="No spending in this time." />
        </Section>
        <div className="space-y-4">
          {(period.type === "year" ? yearRows : trend).length > 1 && <Section title={period.type === "year" ? "The year in bars" : "Month by month"} note={period.type === "custom" && !whole ? "Whole months, also the days outside your dates." : undefined}><Trend rows={period.type === "year" ? yearRows : trend} selected={period.type === "month" ? period.month : undefined} money={money} onPick={openMonth} /></Section>}
          <Section title="Where it came from"><CompareList {...listProps} items={data.made} empty="No income in this time." /></Section>
          {hasInvested && <Section title="What you invested"><CompareList {...listProps} items={data.invested} empty="Nothing invested in this time." /></Section>}
        </div>
      </div>
    </div>
  );
};
