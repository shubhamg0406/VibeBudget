import React, { useState } from "react";
import type { EntryChange, EntryValues, SheetPlan } from "../../sheets/plan";
import { shortDate } from "../../utils/money";
import { card } from "./ui";

export const day = (date: string) => (/^\d{4}-\d{2}-\d{2}/.test(date) ? `${shortDate(date)}, ${date.slice(0, 4)}` : date);
/** Says which dollar it is: "$" for US dollars, "CA$" for Canadian ones. */
export const money = (value: number, currency: string) => {
  try { return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(value); } catch { return `${value.toFixed(2)} ${currency}`; }
};

const FIRST = 5;
const FIELDS: Array<[string, (item: EntryValues, base: string) => string]> = [
  ["Date", (item) => day(item.date)], ["Name", (item) => item.name], ["Amount", (item, base) => money(item.amount, item.currency || base)], ["Category", (item) => item.category], ["Notes", (item) => item.notes],
];

const Entry: React.FC<{ change: EntryChange; base: string }> = ({ change: { before, after }, base }) => {
  const item = after || before!;
  const differences = before && after ? FIELDS.map(([label, show]) => ({ label, from: show(before, base), to: show(after, base) })).filter(({ from, to }) => from.trim().toLowerCase() !== to.trim().toLowerCase()) : [];
  return (
    <li className="px-4 py-3 text-sm">
      <div className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 truncate font-semibold">{item.name}</span><span className="shrink-0 font-semibold tabular-nums">{money(item.amount, item.currency || base)}</span>
      </div>
      <p className="truncate text-xs text-fintech-muted">{day(item.date)}{item.category ? ` · ${item.category}` : ""}</p>
      {differences.length > 0 && (
        <dl className="mt-1.5 space-y-0.5 text-[13px]">
          {differences.map(({ label, from, to }) => (
            <div key={label} className="flex gap-2"><dt className="w-16 shrink-0 text-fintech-muted">{label}</dt>
              <dd className="min-w-0 break-words"><del className="text-fintech-muted">{from || "empty"}</del> <span aria-hidden="true">→</span> <ins className="font-semibold no-underline">{to || "empty"}</ins></dd></div>
          ))}
        </dl>
      )}
    </li>
  );
};

const Section: React.FC<{ title: string; tone?: string; items: React.ReactNode[] }> = ({ title, tone = "", items }) => {
  const [all, setAll] = useState(false);
  if (items.length === 0) return null;
  return (
    <section className="space-y-2">
      <h3 className={`px-1 text-[15px] font-bold ${tone}`}>{items.length.toLocaleString("en")} {title}</h3>
      <ul className={`${card} divide-y divide-[var(--app-border)] overflow-hidden`}>
        {all ? items : items.slice(0, FIRST)}
        {items.length > FIRST && <li><button onClick={() => setAll(!all)} className="min-h-11 w-full px-4 text-left text-sm font-semibold text-fintech-accent">{all ? "Show fewer" : `Show all ${items.length.toLocaleString("en")}`}</button></li>}
      </ul>
    </section>
  );
};

/** What an import would do to the budget, entry by entry. */
export const ChangeList: React.FC<{ plan: Pick<SheetPlan, "changes" | "newCategories" | "targets">; base: string; hideAdded?: boolean }> = ({ plan: { changes, newCategories, targets }, base, hideAdded }) => {
  const entries = (list: EntryChange[]) => list.map((change, index) => <Entry key={index} change={change} base={base} />);
  const line = (key: string, name: string, detail: React.ReactNode) => <li key={key} className="flex items-baseline justify-between gap-3 px-4 py-3 text-sm"><span className="min-w-0 truncate font-semibold">{name}</span><span className="shrink-0 text-[13px]">{detail}</span></li>;
  return (
    <>
      <Section title="removed" tone="text-fintech-danger" items={entries(changes.removed)} />
      <Section title="edited" items={entries(changes.changed)} />
      {!hideAdded && <>
        <Section title="new" items={entries(changes.added)} />
        <Section title={newCategories.expense.length + newCategories.income.length === 1 ? "new category" : "new categories"} items={(["expense", "income"] as const).flatMap((kind) => newCategories[kind].map((item) => line(item.id, item.name, <span className="text-fintech-muted">{item.target_amount ? `Target ${money(item.target_amount, base)}` : kind === "income" ? "Income" : "Expense"}</span>)))} />
      </>}
      <Section title={targets.length === 1 ? "changed target" : "changed targets"} items={targets.map(({ category, oldTarget }) => line(category.id, category.name, <><del className="text-fintech-muted">{money(oldTarget, base)}</del> <span aria-hidden="true">→</span> <ins className="font-semibold no-underline">{money(category.target_amount, base)}</ins></>))} />
    </>
  );
};
