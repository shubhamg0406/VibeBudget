import React, { useState } from "react";
import { shortDate, type SpendingByDay } from "../../utils/money";

const HEIGHT = 100; const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/**
 * Spending added up day by day, against a usual month and the budget. It is read like a slider: pointing, touching or
 * the arrow keys pick a day, and its numbers show above the lines. Without a pick it shows the last day.
 */
export const SpendingChart: React.FC<{ data: SpendingByDay; budget: number | null; scope: string; /** The total stands beside the chart already, so it only appears for a day that is picked. */ isTotalShown?: boolean; money: (value: number) => string }> = ({ data, budget, scope, isTotalShown, money }) => {
  const { month, days, spent, usual } = data; const last = spent.length;
  const [picked, setPicked] = useState<number | null>(null); const day = clamp(picked ?? last, 1, days);
  const dateOf = (value: number) => shortDate(`${month}-${String(value).padStart(2, "0")}`);
  const isAhead = day > last; const now = spent[Math.min(day, last) - 1]; const then = usual?.[day - 1];

  const highest = Math.max(1, ...spent, ...(usual || []), budget || 0) * 1.12; const lowest = Math.min(0, ...spent, ...(usual || []));
  const x = (value: number) => ((value - 1) / (days - 1)) * 100; const y = (value: number) => (1 - (value - lowest) / (highest - lowest)) * HEIGHT;
  const line = (values: number[]) => values.map((value, index) => `${index ? "L" : "M"}${x(index + 1).toFixed(2)} ${y(value).toFixed(2)}`).join("");
  const pickAt = (event: React.PointerEvent<HTMLDivElement>) => { const box = event.currentTarget.getBoundingClientRect(); if (box.width > 0) setPicked(clamp(Math.round(((event.clientX - box.left) / box.width) * (days - 1)) + 1, 1, days)); };
  const onKeyDown = (event: React.KeyboardEvent) => {
    const next = { ArrowLeft: day - 1, ArrowDown: day - 1, ArrowRight: day + 1, ArrowUp: day + 1, PageDown: day - 7, PageUp: day + 7, Home: 1, End: days }[event.key];
    if (next !== undefined) { event.preventDefault(); setPicked(clamp(next, 1, days)); }
  };
  const words = [isAhead ? `${dateOf(day)} is still to come` : `${money(now)} spent by ${dateOf(day)}`, then === undefined ? "" : `usually ${money(then)}`, budget === null ? "" : `budget ${money(budget)}`].filter(Boolean).join(", ");
  const stroke = { fill: "none", vectorEffect: "non-scaling-stroke", strokeLinejoin: "round" } as const;

  return (
    <div className="flex min-w-0 flex-col">
      <h3 className="font-sans text-sm font-normal tracking-normal text-fintech-muted">{isTotalShown ? "By day" : `Spent so far${scope && ` ${scope}`}`}</h3>
      <p className="mt-0.5 flex flex-wrap items-baseline justify-between gap-x-4 text-sm text-fintech-muted" aria-hidden>
        <span>{isTotalShown && picked === null ? "" : isAhead ? dateOf(day) : <><strong className="text-base text-[var(--app-text)]">{money(now)}</strong> by {dateOf(day)}</>}</span>
        {then !== undefined && <span className="inline-flex items-center gap-2"><span className="w-5 border-t-2 border-dashed border-current" />usually <strong className="font-semibold text-[var(--app-text)]">{money(then)}</strong></span>}
      </p>
      <div role="slider" tabIndex={0} aria-label="Spending by day" aria-valuemin={1} aria-valuemax={days} aria-valuenow={day} aria-valuetext={words}
        onPointerMove={pickAt} onPointerDown={pickAt} onPointerLeave={(event) => event.pointerType === "mouse" && setPicked(null)} onBlur={() => setPicked(null)} onKeyDown={onKeyDown}
        className="relative mt-2 h-40 shrink-0 cursor-crosshair touch-pan-y rounded sm:h-48 lg:h-auto lg:min-h-48 lg:flex-1">
        <svg aria-hidden viewBox={`0 0 100 ${HEIGHT}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
          <path d={`${line(spent)}L${x(last)} ${y(0)}L0 ${y(0)}Z`} fill="var(--app-chart-line)" opacity={0.2} />
          <path d={`M0 ${y(0)}H100`} {...stroke} stroke="var(--app-border)" />
          {usual && <path data-line="usual" d={line(usual)} {...stroke} stroke="var(--app-text-muted)" strokeWidth={1.75} strokeDasharray="6 5" />}
          {budget !== null && <path data-line="budget" d={`M0 ${y(budget)}H100`} {...stroke} stroke="var(--app-text-muted)" strokeWidth={2} strokeLinecap="round" strokeDasharray="0.1 6" />}
          <path data-line="spent" d={line(spent)} {...stroke} stroke="var(--app-chart-line)" strokeWidth={3} strokeLinecap="round" />
          {picked !== null && <path d={`M${x(day)} 0V${y(0)}`} {...stroke} stroke="var(--app-text-muted)" />}
        </svg>
        {budget !== null && <span aria-hidden className="absolute left-0 -translate-y-full pb-0.5 text-[13px] text-fintech-muted" style={{ top: `${y(budget)}%` }}>Budget {money(budget)}</span>}
        {!isAhead && <span aria-hidden className="absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--app-chart-line)] ring-2 ring-[var(--app-shell)]" style={{ left: `${x(day)}%`, top: `${y(now)}%` }} />}
      </div>
      <div aria-hidden className="relative mt-1 h-5 text-[13px] text-fintech-muted">
        {[1, 8, 15, 22, days].map((value) => <span key={value} className={`absolute ${value === 1 ? "" : value === days ? "-translate-x-full" : "-translate-x-1/2"}`} style={{ left: `${x(value)}%` }}>{value === 1 ? dateOf(1) : value}</span>)}
      </div>
    </div>
  );
};
