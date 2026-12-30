import React from "react";
import { Link } from "react-router-dom";
import { barWidth } from "../../utils/barWidth";
import { entriesLink, type Flow, type Range, type Totals } from "../../utils/money";

export const panel = "rounded-2xl border border-[var(--app-border)] bg-[var(--app-panel)]";
export const plural = (count: number, one: string, many = `${one}s`) => `${count.toLocaleString("en")} ${count === 1 ? one : many}`;

export const Section: React.FC<{ title: string; note?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode }> = ({ title, note, action, children }) => (
  <section className={`${panel} px-4 py-4`}>
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0"><h2 className="text-base font-bold">{title}</h2>{note && <p className="text-[13px] text-fintech-muted">{note}</p>}</div>
      {action}
    </div>
    {children}
  </section>
);

/** One place for the colours of the equation. The shared look can set the variables. */
export const COLORS = { made: "var(--app-made, #7b8aa0)", spent: "var(--app-spent, #046c4e)", invested: "var(--app-invested, #5fb394)", leftOver: "var(--app-left-over, #cbd5e1)" };

const NAMES: Record<Flow, string> = { made: "Made", spent: "Spent", invested: "Invested" };

/** Made - Spent - Invested = Left over. The first three open their entries. Below zero is no problem yet while income may still come. */
export const Equation: React.FC<{ totals: Totals; range?: Range; money: (value: number) => string; isRunning?: boolean }> = ({ totals, range, money, isRunning }) => {
  // Four in a line on a phone, unless the amounts are too long to fit.
  const long = [totals.made, totals.spent, totals.invested, totals.leftOver].map((value) => money(value)).join("").length > 36;
  return (
    <dl className={`grid gap-x-2 ${long ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-[repeat(4,auto)] justify-between sm:grid-cols-4 sm:justify-normal"}`}>
      {(["made", "spent", "invested"] as const).map((flow) => (
        <div key={flow} className={`relative flex min-h-[52px] min-w-0 flex-col justify-center rounded-lg ${range ? "hover:bg-[var(--app-ghost)]" : ""}`}>
          <dt className="text-xs text-fintech-muted">{NAMES[flow]}</dt>
          <dd className="text-[13px] font-bold tabular-nums sm:text-lg">{range ? <Link to={entriesLink({ flow, ...range })} className="underline decoration-[var(--app-border-strong)] underline-offset-4 after:absolute after:inset-0">{money(totals[flow])}</Link> : money(totals[flow])}</dd>
        </div>
      ))}
      <div className="flex min-h-[52px] min-w-0 flex-col justify-center">
        <dt className="text-xs text-fintech-muted">{isRunning ? "Left over so far" : "Left over"}</dt>
        <dd className={`text-[13px] font-bold tabular-nums sm:text-lg ${totals.leftOver < 0 && !isRunning ? "text-fintech-danger" : ""}`}>{money(totals.leftOver)}</dd>
      </div>
    </dl>
  );
};

/** A share of a whole, with an optional mark for what is usual. */
export const Bar: React.FC<{ percent: number; over?: boolean; mark?: number | null; tone?: "spent" | "invested" | "made" }> = ({ percent, over, mark, tone = "spent" }) => (
  <div aria-hidden className="relative h-2 rounded-full bg-[var(--app-progress-bg)]">
    <div data-bar className={`h-full rounded-full ${over ? "bg-fintech-danger" : ""}`} style={{ width: barWidth(percent, 2), ...(over ? {} : { background: COLORS[tone] }) }} />
    {mark !== undefined && mark !== null && mark > 0 && <span className="absolute -top-1 h-4 w-0.5 rounded bg-[var(--app-text)]" style={{ left: `calc(${Math.min(100, mark)}% - 1px)` }} />}
  </div>
);
