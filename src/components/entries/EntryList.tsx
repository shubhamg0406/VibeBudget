import React, { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Repeat } from "lucide-react";
import { CategoryIcon } from "../common/CategoryIcon";
import { panel } from "../money/parts";
import { formatMoney } from "../../utils/money";
import { dayLabel, dayOfIndex, layoutDays, shortDay, visibleSlices, type Day, type Row, type Sizes, type Slice } from "./rows";

/** Heights in rem, so the list still fits when someone uses larger text. */
const REM: Sizes = { head: 2.75, row: 4.25, gap: 0.75 };
const readSizes = (): Sizes => { const px = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16; return { head: REM.head * px, row: REM.row * px, gap: REM.gap * px }; };
/** Rows kept ready above and below the screen. */
const SPARE = 12;

/** Where each list was left, by address, for as long as the app is open. */
const positions = new Map<string, number>();
export const forgetPositions = () => positions.clear();

const scrollerOf = (element: HTMLElement): HTMLElement => {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) if (/(auto|scroll)/.test(getComputedStyle(parent).overflowY)) return parent;
  return document.scrollingElement as HTMLElement || document.documentElement;
};

export interface Selection { keys: Set<string>; toggle: (row: Row, index: number, isRange: boolean) => void }
interface EntryListProps {
  days: Day[]; today: string; baseCurrency: string;
  /** Names the list for its scroll position. `returning`: go back to where it was left. */
  address: string; returning: boolean;
  onOpen: (row: Row) => void; selection?: Selection;
}

/** All entries by day. Only the rows on screen exist, so 10,000 entries scroll like ten. */
export const EntryList: React.FC<EntryListProps> = ({ days, today, baseCurrency, address, returning, onOpen, selection }) => {
  const list = useRef<HTMLDivElement>(null); const scroller = useRef<HTMLElement | null>(null);
  const [sizes, setSizes] = useState(readSizes);
  const [view, setView] = useState(() => ({ top: 0, bottom: window.innerHeight || 800 }));
  /** The row with the focus. It stays on the page when it is scrolled away, or the focus would be lost. */
  const [focused, setFocused] = useState<number | null>(null); const moveTo = useRef<number | null>(null);
  const layout = useMemo(() => layoutDays(days, sizes), [days, sizes]);
  const count = days.length ? days[days.length - 1].first + days[days.length - 1].rows.length : 0;

  const measure = useCallback(() => {
    const element = list.current; const box = scroller.current; if (!element || !box) return;
    const isPage = box === document.scrollingElement || box === document.documentElement;
    const height = (isPage ? window.innerHeight : box.clientHeight) || window.innerHeight || 800;
    // In steps, so that most scroll events change nothing.
    const step = readSizes().row * 4; const top = Math.floor(((isPage ? 0 : box.getBoundingClientRect().top) - element.getBoundingClientRect().top) / step) * step; const bottom = top + height + step;
    setView((current) => (current.top === top && current.bottom === bottom ? current : { top, bottom }));
  }, []);

  useLayoutEffect(() => {
    const box = scroller.current = scrollerOf(list.current!);
    box.scrollTop = returning ? positions.get(address) || 0 : 0;
    measure();
    const target: HTMLElement | Document = box === document.scrollingElement || box === document.documentElement ? document : box;
    const onScroll = () => { positions.set(address, box.scrollTop); measure(); };
    const onResize = () => { setSizes((current) => { const next = readSizes(); return next.row === current.row ? current : next; }); measure(); };
    target.addEventListener("scroll", onScroll, { passive: true }); window.addEventListener("resize", onResize);
    return () => { target.removeEventListener("scroll", onScroll); window.removeEventListener("resize", onResize); };
  }, [address]);
  // The part above the list may have changed its height as well.
  useLayoutEffect(measure);

  const focusRow = (index: number) => {
    const next = Math.max(0, Math.min(count - 1, index)); const box = scroller.current; const element = list.current;
    if (!box || !element || count === 0) return;
    const day = dayOfIndex(days, next); const top = layout.tops[day] + (days[day].date === null ? 0 : sizes.head) + (next - days[day].first) * sizes.row;
    const boxTop = box === document.scrollingElement ? 0 : box.getBoundingClientRect().top; const offset = element.getBoundingClientRect().top - boxTop + top;
    // Room for the bar with active filters above and the navigation below.
    const above = sizes.row * 1.5; const below = (box.clientHeight || window.innerHeight) - sizes.row * 2.75;
    if (offset < above) box.scrollTop += offset - above; else if (offset > below) box.scrollTop += offset - below;
    moveTo.current = next; setFocused(next); measure();
  };
  useEffect(() => {
    if (moveTo.current === null) return;
    const target = list.current?.querySelector<HTMLElement>(`[data-index="${moveTo.current}"]`);
    if (target) { moveTo.current = null; target.focus({ preventScroll: true }); }
  });

  const onKeyDown = (event: React.KeyboardEvent) => {
    const index = Number((event.target as HTMLElement).closest<HTMLElement>("[data-index]")?.dataset.index ?? NaN);
    if (Number.isNaN(index) || event.altKey || event.ctrlKey || event.metaKey) return;
    const page = Math.max(1, Math.floor((scroller.current?.clientHeight || 600) / sizes.row) - 3);
    const next = { ArrowDown: index + 1, ArrowUp: index - 1, PageDown: index + page, PageUp: index - page, Home: 0, End: count - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault(); focusRow(next);
  };

  const slices = useMemo<Slice[]>(() => {
    const spare = SPARE * sizes.row; const found = days.length ? visibleSlices(days, layout, sizes, view.top - spare, view.bottom + spare) : [];
    if (focused === null || focused >= count) return found;
    const day = dayOfIndex(days, focused); const row = focused - days[day].first; const known = found.find((slice) => slice.day === day && row >= slice.from && row < slice.to);
    return known ? found : [...found, { day, from: row, to: row + 1 }].sort((a, b) => a.day - b.day || a.from - b.from);
  }, [days, layout, sizes, view, focused, count]);

  const byDay = new Map<number, Slice[]>(); slices.forEach((slice) => byDay.set(slice.day, [...(byDay.get(slice.day) || []), slice]));
  return (
    <div ref={list} role="group" aria-label="Entries" tabIndex={-1} onKeyDown={onKeyDown}
      onFocus={(event) => { const index = (event.target as HTMLElement).closest<HTMLElement>("[data-index]")?.dataset.index; if (index !== undefined) setFocused(Number(index)); }}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget) && moveTo.current === null) setFocused(null); }}
      className="relative outline-none" style={{ height: layout.height }}>
      {[...byDay].map(([index, parts]) => {
        const day = days[index]; const head = day.date === null ? 0 : sizes.head; const id = `day-${day.date || index}`;
        return (
          <section key={day.date ?? index} aria-labelledby={day.date === null ? undefined : id} className="absolute inset-x-0" style={{ top: layout.tops[index] }}>
            {day.date !== null && (
              <div className="flex items-end justify-between gap-3 px-1 pb-2 text-sm text-fintech-muted" style={{ height: head }}>
                <h3 id={id} className="font-sans font-semibold">{dayLabel(day.date, today)}</h3>
                {day.hasSpending && day.spent !== 0 && <span className="tabular-nums">{formatMoney(Math.abs(day.spent), baseCurrency)} {day.spent > 0 ? "spent" : "back"}</span>}
              </div>
            )}
            <ul aria-label={day.date === null ? "Entries by amount" : undefined} aria-labelledby={day.date === null ? undefined : id} className={`relative overflow-clip ${panel}`} style={{ height: day.rows.length * sizes.row }}>
              {parts.flatMap(({ from, to }) => day.rows.slice(from, to).map((row, offset) => (
                <li key={row.key} aria-posinset={from + offset + 1} aria-setsize={day.rows.length} className={`absolute inset-x-0 ${from + offset > 0 ? "border-t border-[var(--app-border)]" : ""}`} style={{ top: (from + offset) * sizes.row, height: sizes.row }}>
                  <EntryRow row={row} index={day.first + from + offset} baseCurrency={baseCurrency} showDate={day.date === null} onOpen={onOpen} isSelected={selection?.keys.has(row.key)} toggle={selection?.toggle} />
                </li>
              )))}
            </ul>
          </section>
        );
      })}
    </div>
  );
};

interface EntryRowProps { row: Row; index: number; baseCurrency: string; showDate: boolean; onOpen: (row: Row) => void; isSelected?: boolean; toggle?: Selection["toggle"] }

export const EntryRow = memo<EntryRowProps>(({ row, index, baseCurrency, showDate, onOpen, isSelected, toggle }) => {
  const isBack = row.type === "income" ? row.ownAmount >= 0 : row.ownAmount < 0;
  const isForeign = Boolean(row.currency && row.currency !== baseCurrency);
  const tone = row.flow === "invested" ? "text-[var(--app-invested)]" : isBack ? "text-fintech-success" : "";
  const details = [showDate && shortDay(row.date), row.category, row.type === "expense" && row.flow === "spent" && isBack && "refund", row.note].filter(Boolean).join(", ");
  const sign = isBack ? "+" : row.type === "income" ? "-" : "";
  const content = (
    <>
      <CategoryIcon name={row.category} flow={row.flow} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 text-base font-medium"><span className="truncate">{row.name}</span>{row.raw.is_recurring_instance && <Repeat size={14} aria-label="repeats monthly" className="shrink-0 text-fintech-muted" />}</span>
        <span className="block truncate text-sm text-fintech-muted">{details}</span>
      </span>
      <span className="shrink-0 text-right">
        <span className={`block text-base font-semibold tabular-nums ${tone}`}>{sign}{formatMoney(Math.abs(row.ownAmount), row.currency || baseCurrency)}{isForeign && ` ${row.currency}`}</span>
        {isForeign && <span className="block text-sm tabular-nums text-fintech-muted">about {formatMoney(Math.abs(row.amount), baseCurrency)}</span>}
      </span>
    </>
  );
  const shared = "flex h-full w-full items-center gap-3 px-3 text-left sm:px-4 hover:bg-[var(--app-ghost)] focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-fintech-accent";
  if (!toggle) return <button type="button" data-index={index} onClick={() => onOpen(row)} className={`${shared} scroll-mb-32 scroll-mt-20 active:!scale-100`}>{content}</button>;
  return (
    <button type="button" role="checkbox" aria-checked={Boolean(isSelected)} data-index={index} onClick={(event) => toggle(row, index, event.shiftKey)} className={`${shared} scroll-mb-32 scroll-mt-20 select-none active:!scale-100 ${isSelected ? "bg-[var(--app-accent-soft)]" : ""}`}>
      <span aria-hidden className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border-2 text-sm font-bold leading-none ${isSelected ? "border-fintech-accent bg-fintech-accent text-[var(--app-panel)]" : "border-[var(--app-text-muted)]"}`}>{isSelected && "✓"}</span>
      {content}
    </button>
  );
});
