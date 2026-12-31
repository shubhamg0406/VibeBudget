import React from "react";
import { Link } from "react-router-dom";
import { barWidth } from "../../utils/barWidth";
import { entriesLink, investedTooMuch, type Flow, type Range, type Totals } from "../../utils/money";

/** A card. It stands out from the page by its colour and a faint shadow, without a border. */
export const panel = "rounded-2xl bg-[var(--app-panel)] shadow-[var(--app-card-shadow)]";
export const plural = (count: number, one: string, many = `${one}s`) => `${count.toLocaleString("en")} ${count === 1 ? one : many}`;

export const Section: React.FC<{ title: string; note?: React.ReactNode; action?: React.ReactNode; className?: string; children: React.ReactNode }> = ({ title, note, action, className = "", children }) => (
  <section className={`${panel} min-w-0 overflow-hidden ${className}`}>
    <div className="flex min-h-12 items-center justify-between gap-3 px-4 pb-1 pt-3">
      <div className="min-w-0"><h2 className="text-lg font-semibold leading-snug">{title}</h2>{note && <p className="text-sm text-fintech-muted">{note}</p>}</div>
      {action}
    </div>
    <div className="divide-y divide-[var(--app-border)]">{children}</div>
  </section>
);

/** The colours of the equation, set in index.css. */
export const COLORS = { made: "var(--app-made)", spent: "var(--app-spent)", invested: "var(--app-invested-fill)", leftOver: "var(--app-left-over)" };

const quiet = "underline decoration-[var(--app-border-strong)] underline-offset-4 hover:decoration-current";
const NAMES: Record<Flow, string> = { made: "Made", spent: "Spent", invested: "Invested" };

/** Made - Spent - Invested = Left over. The first three open their entries. Below zero is no problem yet while income may still come. */
export const Equation: React.FC<{ totals: Totals; range?: Range; money: (value: number) => string; isRunning?: boolean }> = ({ totals, range, money, isRunning }) => {
  // Four in a line on a phone, unless the amounts are too long to fit.
  const long = [totals.made, totals.spent, totals.invested, totals.leftOver].map((value) => money(value)).join("").length > 36;
  return (
    <dl className={`grid gap-x-2 ${long ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-[repeat(4,auto)] justify-between sm:grid-cols-4 sm:justify-normal"}`}>
      {(["made", "spent", "invested"] as const).map((flow) => (
        <div key={flow} className={`relative flex min-h-[52px] min-w-0 flex-col justify-center rounded-lg ${range ? "hover:bg-[var(--app-ghost)]" : ""}`}>
          <dt className="text-[13px] text-fintech-muted">{NAMES[flow]}</dt>
          <dd className="text-[13px] font-bold tabular-nums sm:text-lg">{range ? <Link to={entriesLink({ flow, ...range })} className="underline decoration-[var(--app-border-strong)] underline-offset-4 after:absolute after:inset-0">{money(totals[flow])}</Link> : money(totals[flow])}</dd>
        </div>
      ))}
      <div className="flex min-h-[52px] min-w-0 flex-col justify-center">
        <dt className="text-[13px] text-fintech-muted">{isRunning ? "Left over so far" : "Left over"}</dt>
        <dd className={`text-[13px] font-bold tabular-nums sm:text-lg ${spentTooMuch(totals) && !isRunning ? "text-fintech-danger" : ""}`}>{money(totals.leftOver)}</dd>
      </div>
    </dl>
  );
};

export const LegendItem: React.FC<{ color: string; children: React.ReactNode }> = ({ color, children }) => (
  <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm text-fintech-muted"><span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: color }} />{children}</span>
);

/** Two slanted cuts through a bar that is drawn shorter than it is. */
export const Cut: React.FC<{ upright?: boolean; behind: string }> = ({ upright, behind }) => (
  <span data-cut aria-hidden className={`absolute flex justify-between ${upright ? "-inset-x-0.5 top-1/2 h-2 -translate-y-1/2 -rotate-12 flex-col" : "-inset-y-1 right-[22%] w-2 rotate-12"}`}>
    {[0, 1].map((item) => <span key={item} className={upright ? "h-[3px] w-full" : "h-full w-[3px]"} style={{ background: behind }} />)}
  </span>
);

/**
 * Where the money that was made went. The whole bar is what was made. When more went out, the whole bar is
 * what went out, and a line shows how far the income reached. An investment far above the income is drawn shorter,
 * with a cut through it, so that the rest stays readable. `brief` leaves one short sentence under the bar.
 */
export const SplitBar: React.FC<{ totals: Totals; range: Range; money: (value: number) => string; isRunning?: boolean; savings?: number | null; brief?: boolean }> = ({ totals, range, money, isRunning, savings, brief }) => {
  const { made, leftOver } = totals; const spent = Math.max(0, totals.spent); const invested = Math.max(0, totals.invested);
  const ordinary = Math.max(made, spent); const isCut = ordinary > 0 && invested > ordinary * 2; const drawn = isCut ? ordinary * 1.5 : invested;
  const whole = Math.max(made, spent + drawn, 0.01); const tooMuch = spent + invested - Math.max(0, made) >= 0.005;
  // Investing more than was left is a choice. Only spending more than was made is a problem.
  const isShort = spentTooMuch(totals); const now = isRunning && range.start.slice(0, 7) === range.end.slice(0, 7) ? " this month" : "";
  const part = (value: number) => `${(value / whole) * 100}%`;
  const soFar = isRunning ? " so far" : "";
  // Three long amounts only fit beside each other on a small phone when they are a little smaller.
  const long = [totals.spent, totals.invested, leftOver].map((value) => money(value)).join("").length > 26; const size = long ? "text-[15px]" : "";
  const link = (flow: Flow) => <Link to={entriesLink({ flow, ...range })} className={quiet}>{money(totals[flow])}</Link>;
  return (
    <div>
      <div aria-hidden className="relative">
        <div className={`flex h-2.5 gap-[3px] rounded-full *:rounded-full ${spent + invested + Math.max(0, leftOver) > 0 ? "" : "bg-[var(--app-track)]"}`}>
          {spent > 0 && <span data-part="spent" style={{ width: part(spent), minWidth: 6, background: COLORS.spent }} />}
          {invested > 0 && <span data-part="invested" className="relative" style={{ width: part(drawn), minWidth: 6, background: COLORS.invested }}>{isCut && <Cut behind="var(--app-shell)" />}</span>}
          {leftOver > 0 && <span data-part="left-over" className="flex-1" style={{ minWidth: 6, background: COLORS.leftOver }} />}
        </div>
        {tooMuch && made > 0 && !brief && <span data-made-line className="absolute -top-1.5 h-6 w-[3px] -translate-x-1/2 rounded-full bg-[var(--app-text)] ring-2 ring-[var(--app-shell)]" style={{ left: part(made) }} />}
      </div>
      <dl className="mt-3 flex max-w-xl flex-wrap justify-between gap-x-2">
        {(["spent", "invested"] as const).map((flow) => <div key={flow} className="min-w-0"><dt><LegendItem color={COLORS[flow]}>{NAMES[flow]}</LegendItem></dt><dd className={`${size} flex min-h-11 items-start font-bold sm:text-lg`}>{link(flow)}</dd></div>)}
        {/* A page that already shows Left over in large passes the savings rate instead. */}
        {savings === undefined
          ? <div className="min-w-0"><dt><LegendItem color={COLORS.leftOver}>Left over{soFar && (long ? <span className="max-sm:hidden">{soFar}</span> : soFar)}</LegendItem></dt><dd className={`${size} font-bold sm:text-lg ${isShort && !isRunning ? "text-fintech-danger" : ""}`}>{money(leftOver)}</dd></div>
          : savings !== null && savings >= 0 && <div className="min-w-0"><dt className="whitespace-nowrap text-sm text-fintech-muted">Savings rate</dt><dd className="font-bold sm:text-lg">{Math.round(savings)}%</dd></div>}
      </dl>
      {savings !== undefined && savings !== null && savings >= 0 && <p className="mb-2 text-sm text-fintech-muted">The savings rate is the share of what you made that you did not spend.</p>}
      <p className="text-sm text-fintech-muted">
        {brief && investedTooMuch(totals) ? <>You invested {money(spent + invested - Math.max(0, made))} more than was left.</> : brief && isShort && made > 0 ? <>You spent {money(spent - made)} more than you made.</> : made > 0 ? <>You made <Link to={entriesLink({ flow: "made", ...range })} className={`font-semibold text-[var(--app-text)] ${quiet}`}>{money(made)}</Link>{soFar}{tooMuch && ", the line in the bar"}.{isShort ? <> You spent {money(spent - made)} more than that{invested > 0 && <>, and invested {money(invested)}</>}.</> : tooMuch && <> You invested {money(spent + invested - made)} more than was left{now}.</>}</> : `No income was entered for this time${isRunning ? " yet" : ""}.`}
      </p>
    </div>
  );
};

/** Spending alone was more than what was made. */
export const spentTooMuch = ({ made, spent }: Totals) => spent - Math.max(0, made) >= 0.005;

/** A share of a whole, with an optional mark for what is usual. */
export const Bar: React.FC<{ percent: number; over?: boolean; mark?: number | null; tone?: "spent" | "invested" | "made"; color?: string }> = ({ percent, over, mark, tone = "spent", color }) => (
  <div aria-hidden className="relative h-1.5 rounded-full bg-[var(--app-track)]">
    <div data-bar className={`h-full rounded-full ${over ? "bg-fintech-danger" : ""}`} style={{ width: barWidth(percent, 2), ...(over ? {} : { background: color || COLORS[tone] }) }} />
    {mark !== undefined && mark !== null && mark > 0 && <span className="absolute -top-1 h-3.5 w-0.5 rounded bg-[var(--app-text)]" style={{ left: `calc(${Math.min(100, mark)}% - 1px)` }} />}
  </div>
);
