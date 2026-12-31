import React, { useMemo, useState } from "react";
import { CalendarClock, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Repeat } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { useMoney } from "../hooks/useMoney";
import { getTodayStr } from "../utils/dateUtils";
import {
  addTotals, baselinesFor, billTotals, byMonth, compareCategories, cutBarsAt, entriesLink, findBills, investedTooMuch, monthName, setAsideFor, monthRange, lastMonths, rangeOf, savingsRate, shortDate, totalsIn, wholeMonths, yearByMonth,
  type CategoryChange, type CompareWith, type Flow, type Ledger, type Period, type Range, type Totals,
} from "../utils/money";
import { addMonthsToKey, listMonthsInclusive } from "../utils/recurring";
import { isActive, setAsideNow } from "../utils/setAside";
import { CategoryIcon, categoryLook } from "./common/CategoryIcon";
import { Bar, COLORS, Cut, LegendItem, panel, plural, Section, spentTooMuch, SplitBar } from "./money/parts";

const longMonth = (month: string) => `${monthName(month)} ${month.slice(0, 4)}`;
const longDate = (date: string) => `${shortDate(date)}, ${date.slice(0, 4)}`;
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
const textButton = "inline-flex items-center gap-1 font-semibold text-fintech-accent";

/** Where each month's money went. Each bar is as high as what was made; if more went out it is higher, with a line at what was made. */
const Trend: React.FC<{ rows: Array<Totals & { month: string }>; selected?: string; money: (value: number, digits?: number) => string; onPick: (month: string) => void }> = ({ rows, selected, money, onPick }) => {
  const out = (row: Totals) => Math.max(0, row.spent) + Math.max(0, row.invested);
  const cutAt = cutBarsAt(rows.map((row) => Math.max(row.made, out(row)))); const top = cutAt ?? Math.max(1, ...rows.map((row) => Math.max(row.made, out(row))));
  // One very high month is drawn shorter in its largest part, so that the ordinary months stay readable.
  const PARTS = [["spent", "Spent"], ["invested", "Invested"], ["leftOver", "Left over"]] as const;
  const draw = (row: Totals) => {
    const parts = PARTS.map(([id, name]) => ({ id, name, amount: Math.max(0, row[id]), drawn: Math.max(0, row[id]) })); const total = parts.reduce((sum, part) => sum + part.amount, 0);
    if (cutAt === null || total <= cutAt) return { parts, cut: null };
    const cut = parts.reduce((largest, part) => (part.amount > largest.amount ? part : largest)); const others = total - cut.amount;
    if (others <= cutAt * 0.7) cut.drawn = cutAt - others; else for (const part of parts) part.drawn = (part.amount / total) * cutAt;
    return { parts, cut };
  };
  const percent = (value: number) => (value / top) * 100; const height = (value: number) => `${Math.max(2.5, percent(value))}%`;
  // Where the income falls in a bar, also when the bar was cut.
  const madeAt = (row: Totals) => { let left = row.made; let at = 0; for (const part of draw(row).parts) { if (part.amount <= 0) continue; at += part.drawn * Math.min(1, left / part.amount); left -= Math.min(left, part.amount); } return percent(at); };
  const cuts = rows.flatMap((row, index) => { const { cut } = draw(row); return cut ? [{ month: row.month, cut, index }] : []; });
  const isShort = (row: Totals) => row.made > 0 && out(row) - row.made >= 0.005;
  const [hovered, setHovered] = useState<string | null>(null);
  const shown = rows.find((row) => row.month === (hovered || selected)) || rows[rows.length - 1];
  return (
    <div className="p-4">
      <p className="text-sm text-fintech-muted" aria-live="polite"><span className="font-semibold text-[var(--app-text)]">{longMonth(shown.month)}</span>: made {money(shown.made, 0)}, spent {money(shown.spent, 0)}, invested {money(shown.invested, 0)}, left over {money(shown.leftOver, 0)}</p>
      <div className="mt-3 flex gap-1 sm:gap-2" style={cuts.length ? { paddingTop: 22 * Math.min(2, cuts.length) } : undefined} onMouseLeave={() => setHovered(null)}>
        {rows.map((row) => (
          <button key={row.month} onClick={() => onPick(row.month)} onMouseEnter={() => setHovered(row.month)} onFocus={() => setHovered(row.month)} onBlur={() => setHovered(null)}
            aria-label={`${longMonth(row.month)}: made ${money(row.made)}, spent ${money(row.spent)}, invested ${money(row.invested)}, left over ${money(row.leftOver)}`}
            className={`relative flex h-40 min-w-0 flex-1 flex-col items-center justify-end gap-0.5 rounded-md ${row.month === selected ? "bg-[var(--app-accent-soft)]" : "hover:bg-[var(--app-hover)]"}`}>
            {draw(row).parts.filter((part) => part.amount > 0).reverse().map((part, index) => (
              <span key={part.id} data-bar-part={part.id} className={`relative w-4/5 max-w-10 ${index === 0 ? "rounded-t" : ""}`} style={{ height: height(part.drawn), background: COLORS[part.id] }}>{draw(row).cut?.id === part.id && <Cut upright behind="var(--app-panel)" />}</span>
            ))}
            {cuts.map((item, order) => item.month === row.month && <span key="amount" aria-hidden className={`absolute whitespace-nowrap text-[13px] font-semibold text-[var(--app-text)] ${rows.length < 4 ? "" : item.index >= rows.length / 2 ? "right-0" : "left-0"}`} style={{ bottom: `calc(100% + ${2 + 20 * (order % 2)}px)` }}>{money(item.cut.amount, 0)}</span>)}
            {isShort(row) && <span data-made-line className="absolute w-full max-w-12 border-t-[3px] border-[var(--app-text)] ring-1 ring-[var(--app-panel)]" style={{ bottom: `${madeAt(row)}%` }} />}
          </button>
        ))}
      </div>
      <div aria-hidden className="mt-1 flex gap-1 text-center text-[13px] text-fintech-muted sm:gap-2">{rows.map((row) => <span key={row.month} className={`min-w-0 flex-1 ${row.month === selected ? "font-bold text-[var(--app-text)]" : ""}`}>{rows.length > 8 ? monthName(row.month).slice(0, 1) : monthName(row.month).slice(0, 3)}</span>)}</div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1"><LegendItem color={COLORS.spent}>Spent</LegendItem><LegendItem color={COLORS.invested}>Invested</LegendItem><LegendItem color={COLORS.leftOver}>Left over</LegendItem></div>
      {cuts.length > 0 && <p className="mt-1 text-sm text-fintech-muted">{cuts.map(({ month, cut }) => `${cut.name} in ${monthName(month)} was ${money(cut.amount, 0)}`).join(". ")}. {cuts.length === 1 ? "That bar is" : "Those bars are"} cut short to keep the other months readable.</p>}
      {rows.some(isShort) && <p className="mt-1 text-sm text-fintech-muted">A line across a bar marks what you made in a month when more went out.</p>}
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
      <p className="text-sm text-fintech-muted">{money(average, 0)} a month on average over {plural(rows.length, "month")}{category.target > 0 ? `, ${category.flow === "made" ? "target" : "budget"} ${money(category.target, 0)}` : ""}</p>
      <div className="relative mt-2 flex h-16 items-end gap-1 border-b border-[var(--app-border-strong)]">
        {rows.map((row) => <Link key={row.month} to={entriesLink({ flow: category.flow, category: category.name, ...monthRange(row.month) })} title={`${longMonth(row.month)}: ${money(row.amount)}`} aria-label={`${longMonth(row.month)}: ${money(row.amount)}`} className="flex h-full min-w-0 flex-1 items-end justify-center hover:bg-[var(--app-ghost)]"><span className="w-3/5 max-w-5 rounded-t" style={{ background: COLORS[category.flow], height: `${row.amount > 0 ? Math.max(3, (row.amount / top) * 100) : 0}%` }} /></Link>)}
        {category.target > 0 && <span aria-hidden className="pointer-events-none absolute inset-x-0 border-t border-dashed border-[var(--app-text)]" style={{ bottom: `${(category.target / top) * 100}%` }} />}
      </div>
      <div aria-hidden className="mt-1 flex gap-1 text-center text-[13px] text-fintech-muted">{rows.map((row) => <span key={row.month} className="min-w-0 flex-1">{monthName(row.month).slice(0, 1)}</span>)}</div>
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
      {active.length === 0 && <p className="px-4 py-3.5 text-fintech-muted">{empty}</p>}
      <ul className="divide-y divide-[var(--app-border)]">
        {[...active, ...(showAll ? quiet : [])].map((item) => {
          const isOpen = open === item.key; const budget = item.target * months; const planned = isOpen && item.flow === "spent" && budget > 0 ? setAsideFor(ledger, item.key, range) : 0;
          return (
            <li key={item.key}>
              <button onClick={() => setOpen(isOpen ? null : item.key)} aria-expanded={isOpen} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-[var(--app-hover)]">
                <CategoryIcon name={item.name} flow={item.flow} />
                <span className="min-w-0 flex-1">
                <span className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3"><span className="max-w-full truncate">{item.name}</span><span className="ml-auto flex shrink-0 items-baseline gap-2 tabular-nums"><span className="text-sm">{change(item, item.flow)}</span><span className="font-bold">{money(item.amount)}</span>{isOpen ? <ChevronUp size={16} className="self-center text-fintech-muted" /> : <ChevronDown size={16} className="self-center text-fintech-muted" />}</span></span>
                <Bar tone={item.flow} color={item.flow === "spent" ? categoryLook(item.name).ink : undefined} percent={(item.amount / top) * 100} mark={item.usual === null ? null : (item.usual / top) * 100} />
                </span>
              </button>
              {isOpen && (
                <div className="px-4 pb-4">
                  {budget > 0 && <p className="text-sm text-fintech-muted">{money(item.amount)} of {item.flow === "made" ? "a target of" : "a budget of"} {money(budget, 0)}{planned > 0 ? `, ${money(planned)} of it set aside before` : ""}{item.flow === "spent" && item.amount - planned > budget ? <span className="font-semibold text-fintech-danger">, {money(item.amount - planned - budget)} over</span> : ""}</p>}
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
      {quiet.length > 0 && <button onClick={() => setShowAll(!showAll)} aria-expanded={showAll} className="block w-full px-4 text-left font-semibold text-fintech-accent">{showAll ? "Hide categories without entries" : `Show ${plural(quiet.length, "category", "categories")} without entries`}</button>}
    </>
  );
};

/** The same numbers as a table. Phones get whole dollars, so that it fits without scrolling sideways. */
const MonthTable: React.FC<{ rows: Array<Totals & { month: string }>; total: Totals; range: Range; today: string; money: (value: number, digits?: number) => string; onPick: (month: string) => void }> = ({ rows, total, range, today, money, onPick }) => {
  const cell = "px-1 text-right sm:px-4"; const years = new Set(rows.map((row) => row.month.slice(0, 4))).size > 1;
  const amount = (value: number) => { const plain = (digits: number) => money(value, digits).replace(/^(-?)[^\d-]+/, "$1"); return <><span className="sm:hidden">{plain(0)}</span><span data-cents className="hidden sm:inline">{plain(2)}</span></>; };
  const cells = (row: Totals, dates: Range) => <>
    {(["made", "spent", "invested"] as const).map((flow) => <td key={flow} className={cell}><Link to={entriesLink({ flow, ...dates })} className="flex min-h-11 items-center justify-end hover:text-fintech-accent hover:underline">{amount(row[flow])}</Link></td>)}
    <td className={`${cell} font-semibold ${spentTooMuch(row) && dates.end < today ? "text-fintech-danger" : ""}`}>{amount(row.leftOver)}</td>
  </>;
  return (
    <div className="px-2 pb-1 sm:px-0">
      <table className="w-full text-sm">
        <thead><tr className="text-[13px] text-fintech-muted"><th scope="col" className="px-1 text-left font-medium sm:px-4"><span className="sr-only">Month</span></th>{["Made", "Spent", "Invested", "Left over"].map((name) => <th key={name} scope="col" className={`${cell} h-10 whitespace-nowrap font-medium`}>{name}</th>)}</tr></thead>
        <tbody>{rows.map((row) => <tr key={row.month} className="border-t border-[var(--app-border)]"><th scope="row" className="px-1 text-left font-medium sm:px-4"><button onClick={() => onPick(row.month)} aria-label={longMonth(row.month)} className="whitespace-nowrap font-semibold text-fintech-accent"><span className="sm:hidden">{monthName(row.month).slice(0, 3)}{years && ` ${row.month.slice(2, 4)}`}</span><span className="hidden sm:inline">{years ? longMonth(row.month) : monthName(row.month)}</span></button></th>{cells(row, monthRange(row.month))}</tr>)}</tbody>
        <tfoot><tr className="border-t-2 border-[var(--app-text)] font-bold"><th scope="row" className="px-1 text-left sm:px-4">Total</th>{cells(total, range)}</tr></tfoot>
      </table>
      <p className="px-1 py-2 text-[13px] text-fintech-muted sm:hidden">Rounded to whole dollars.</p>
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
  const bills = useMemo(() => findBills(ledger, today).filter((bill) => bill.sure && !bill.stopped), [ledger, today]); const perMonth = billTotals(bills); const plan = setAsideNow(ledger, today);
  const { totals, baselines } = data; const rate = savingsRate(totals);
  // A month below zero only because of an investment is no alarm, so it leads with the spending.
  const investedMore = investedTooMuch(totals); const lead = investedMore ? { name: "Spent", value: totals.spent, color: COLORS.spent } : { name: "Left over", value: totals.leftOver, color: COLORS.leftOver };

  const step = (by: number) => { if (period.type === "month") openMonth(addMonthsToKey(period.month, by)); else if (period.type === "year") open({ type: "year", year: period.year + by }); };
  const anchor = period.type === "month" ? period.month : range.end > today ? today.slice(0, 7) : range.end.slice(0, 7);
  const trendMonths = period.type === "year" ? [] : period.type === "month" ? listMonthsInclusive(addMonthsToKey(period.month, -11), period.month) : listMonthsInclusive(range.start.slice(0, 7), range.end.slice(0, 7)).slice(-24);
  const first = ledger.entries[0]?.date.slice(0, 7);
  const trend = byMonth(ledger, trendMonths.filter((month) => !first || month >= first));
  const yearRows = period.type === "year" ? yearByMonth(ledger, period.year, today).rows : [];
  const tableRows = period.type === "year" ? yearRows : whole > 1 ? byMonth(ledger, listMonthsInclusive(range.start.slice(0, 7), range.end.slice(0, 7))) : [];

  const compared = baselines.length === 0 ? null : period.type === "month" && isRunning
    ? compare === "usual" ? `the same days of your last ${baselines.length} full months` : `${shortDate(baselines[0].start)} to ${longDate(baselines[0].end)}`
    : compare === "usual" ? `the middle of the ${baselines.length} full months before` : `${longDate(baselines[0].start)} to ${longDate(baselines[0].end)}`;
  const whyNot = period.type === "month" && compare === "usual" ? "Your usual month shows after two full months of entries." : "Your entries do not go back far enough to compare.";
  const days = Math.max(1, Math.round((Date.parse(isRunning ? today : range.end) - Date.parse(range.start)) / 86_400_000) + 1);
  const months = period.type === "month" ? 1 : period.type === "year" ? Math.max(1, yearRows.length) : whole;
  const listProps = { ledger, range, until: anchor, months, compared, money };
  const hasInvested = data.invested.length > 0;

  return (
    <div className="space-y-4">
      <div className="space-y-2"><div className="flex flex-col gap-2 sm:flex-row sm:items-center">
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
            <button key={count} aria-pressed={active} onClick={() => open({ type: "custom", ...quick }, { compare: "year" })} className={`whitespace-nowrap rounded-xl px-0 text-[13px] font-semibold sm:text-sm ${active ? "bg-[var(--app-accent-soft)] text-fintech-accent" : "bg-[var(--app-panel)] shadow-[var(--app-card-shadow)] text-fintech-muted hover:text-[var(--app-text)]"}`}>Last {count} months</button>
          ); })}
        </div>
      )}

      </div>

      <section className="plum-panel grid gap-x-10 gap-y-5 px-4 py-5 sm:px-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:items-center lg:py-6">
        <div className="min-w-0">
          <h2 className="font-sans font-normal tracking-normal"><LegendItem color={lead.color}>{lead.name}{isRunning && " so far"}</LegendItem></h2>
          <p className={`font-display my-1.5 font-semibold leading-none tracking-tight ${money(lead.value).length > 11 ? "text-[2rem] sm:text-5xl" : "text-[2.75rem] sm:text-[3.5rem]"} ${spentTooMuch(totals) && !isRunning ? "text-fintech-danger" : ""}`}>{money(lead.value)}</p>
          {totals.spent > 0 && <p className="text-sm text-fintech-muted">{money(totals.spent / days, 0)} spent a day on average{isRunning && " so far"}.</p>}
        </div>
        <div className="min-w-0"><SplitBar totals={totals} range={range} money={money} isRunning={isRunning} savings={investedMore ? undefined : rate} /></div>
      </section>

      {ledger.entries.length > 0 && <div className="grid gap-4 md:grid-cols-2">
        <Link to="/reports/subscriptions" className={`${panel} flex min-h-[60px] items-center gap-3 px-4 py-2.5 hover:bg-[var(--app-hover)]`}>
        <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] bg-[var(--app-accent-soft)] text-fintech-accent"><Repeat size={18} /></span>
        <span className="min-w-0 flex-1"><span className="block font-semibold">Subscriptions and bills</span><span className="block text-sm text-fintech-muted">{bills.length > 0 ? `${money(perMonth.monthly, 0)} a month, ${money(perMonth.yearly, 0)} a year` : "What comes back every month or year"}</span></span>
        <ChevronRight aria-hidden size={18} className="shrink-0 text-fintech-muted" />
      </Link>
        <Link to="/reports/yearly-costs" className={`${panel} flex min-h-[60px] items-center gap-3 px-4 py-2.5 hover:bg-[var(--app-hover)]`}>
          <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] bg-[var(--app-accent-soft)] text-fintech-accent"><CalendarClock size={18} /></span>
          <span className="min-w-0 flex-1"><span className="block font-semibold">Yearly costs</span><span className="block text-sm text-fintech-muted">{plan.costs.some(isActive) ? `${money(plan.setAside, 0)} set aside this month` : "Set money aside for insurance, gifts or a trip"}</span></span>
          <ChevronRight aria-hidden size={18} className="shrink-0 text-fintech-muted" />
        </Link>
      </div>}

      {tableRows.length > 1 && <Section title="Month by month"><MonthTable rows={tableRows} total={addTotals(tableRows)} range={range} today={today} money={money} onPick={openMonth} /></Section>}

      <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
        <Section title="What you spent it on" note={compared ? <>Compared with {compared}.</> : ledger.entries.length > 0 ? whyNot : undefined}>
          {options.length > 1 && <label className="flex items-center gap-2 px-4 py-1 text-sm text-fintech-muted"><span className="shrink-0">Compare<span className="max-sm:sr-only"> with</span></span>
            <select value={compare} onChange={(event) => open(period, { compare: event.target.value })} className="min-w-0 flex-1 border-0 bg-transparent px-0 text-sm font-semibold text-fintech-accent">{options.map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select></label>}
          <CompareList {...listProps} items={data.spent} empty="No spending in this time." />
        </Section>
        <div className="min-w-0 space-y-4">
          {ledger.entries.length > 0 && (period.type === "year" ? yearRows : trend).length > 1 && <Section title="Where each month went" note={period.type === "custom" && !whole ? "Whole months, also the days outside your dates." : undefined}><Trend rows={period.type === "year" ? yearRows : trend} selected={period.type === "month" ? period.month : undefined} money={money} onPick={openMonth} /></Section>}
          <Section title="Where it came from"><CompareList {...listProps} items={data.made} empty="No income in this time." /></Section>
          {hasInvested && <Section title="What you invested"><CompareList {...listProps} items={data.invested} empty="Nothing invested in this time." /></Section>}
        </div>
      </div>
    </div>
  );
};
