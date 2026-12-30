import React from "react";
import type { EntryField, EntryKind, EntryList, ImportSwitches, ListCorrections, SheetEntry, SheetReading } from "../../sheets/types";
import type { SheetPlan } from "../../sheets/plan";
import { formatDisplayDate } from "../../utils/dateUtils";
import { card, Notice, primaryButton, secondaryButton, Switch } from "./ui";

const FIELD_QUESTIONS: Array<[EntryField, string]> = [
  ["date", "Which column is the date?"], ["name", "Which column is the shop or source?"], ["amount", "Which column is the amount?"],
  ["debit", "Which column is money out?"], ["credit", "Which column is money in?"], ["category", "Which column is the category?"], ["type", "Which column says income or expense?"], ["notes", "Which column is notes?"],
];
const number = (value: number) => value.toLocaleString("en");
const day = (date: string) => formatDisplayDate(date).replace(/-/g, " ");
const plural = (count: number, one: string, many = `${one}s`) => `${number(count)} ${count === 1 ? one : many}`;
const money = (value: number) => value.toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export interface SheetReviewProps {
  reading: SheetReading; plan: SheetPlan; isFile?: boolean; switches: ImportSwitches; corrections: ListCorrections; addLookalikes: boolean;
  busy: boolean; error?: string;
  onSwitch: (switches: ImportSwitches) => void; onCorrect: (corrections: ListCorrections) => void; onAddLookalikes: (add: boolean) => void;
  onChangeSheet: () => void; onImport: () => void;
}

const Samples: React.FC<{ entries: SheetEntry[] }> = ({ entries }) => (
  <ul className="space-y-1.5 rounded-xl bg-[var(--app-ghost)] px-3 py-2.5">
    {entries.map((entry, index) => (
      <li key={index} className="flex items-baseline justify-between gap-3 text-[13px]">
        <span className="min-w-0"><span className="block truncate font-medium">{entry.name}</span>
          <span className="block truncate text-xs text-fintech-muted">{day(entry.date)}{entry.category ? ` · ${entry.category}` : ""}</span></span>
        <span className="shrink-0 font-semibold tabular-nums">{money(entry.amount)}</span>
      </li>
    ))}
  </ul>
);

const Found: React.FC<{ title: string; detail?: string; checked: boolean; disabled?: boolean; onChange: (checked: boolean) => void; children?: React.ReactNode }> = ({ title, detail, checked, disabled, onChange, children }) => (
  <div className="space-y-3 px-4 py-4">
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0"><p className="text-base font-bold">{title}</p>{detail && <p className="text-[13px] text-fintech-muted">{detail}</p>}</div>
      <Switch label={`Import ${title}`} checked={checked} disabled={disabled} onChange={onChange} />
    </div>
    {checked && children}
  </div>
);

const ListHelp: React.FC<{ list: EntryList; corrections: ListCorrections; onCorrect: (corrections: ListCorrections) => void }> = ({ list, corrections, onCorrect }) => {
  const correct = (patch: ListCorrections[string]) => onCorrect({ ...corrections, [list.id]: { ...corrections[list.id], ...patch } });
  const columns = { ...list.columns, ...corrections[list.id]?.columns };
  const fields = FIELD_QUESTIONS.filter(([field]) => ["date", "name", "amount", "category", "notes"].includes(field) || columns[field] !== undefined);
  const select = "mt-1 w-full text-[15px]";
  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-bold">{list.tabTitle} tab</legend>
      <label className="block text-sm">What does it list?
        <select className={select} value={corrections[list.id]?.kind || list.kind} onChange={(event) => correct({ kind: event.target.value as EntryKind | "mixed" | "ignore" })}>
          <option value="expense">Expenses</option><option value="income">Income</option><option value="mixed">Both expenses and income</option><option value="ignore">Leave this tab out</option>
        </select>
      </label>
      {list.unclearDate && (
        <label className="block text-sm">Is {list.unclearDate} written day first or month first?
          <select className={`${select} border-fintech-warning`} value="" onChange={(event) => correct({ dayFirst: event.target.value === "day" })}>
            <option value="" disabled>Choose one</option><option value="day">Day first (day/month)</option><option value="month">Month first (month/day)</option>
          </select>
        </label>
      )}
      {list.layout === "list" && corrections[list.id]?.kind !== "ignore" && fields.map(([field, question]) => (
        <label key={field} className="block text-sm">{question}
          <select className={`${select} ${list.needsHelp?.includes(field) ? "border-fintech-warning" : ""}`} value={columns[field] ?? -1}
            onChange={(event) => correct({ columns: { ...corrections[list.id]?.columns, [field]: Number(event.target.value) } })}>
            <option value={-1}>{list.needsHelp?.includes(field) ? "Choose a column" : "None"}</option>
            {list.headers.map((header) => <option key={header.column} value={header.column}>{header.label}</option>)}
          </select>
        </label>
      ))}
    </fieldset>
  );
};

/** The one screen between a sheet and the budget: what was found, what will change, and the Import button. */
export const SheetReview: React.FC<SheetReviewProps> = ({ reading, plan: changes, isFile, switches, corrections, addLookalikes, busy, error, onSwitch, onCorrect, onAddLookalikes, onChangeSheet, onImport }) => {
  const { isFirstImport } = changes;
  const noun = isFile ? "file" : "sheet";
  const describe = (kind: EntryKind) => {
    const entries = reading.entries.filter((entry) => entry.kind === kind);
    const dates = entries.map((entry) => entry.date).sort();
    const tabs = [...new Set(reading.lists.filter((list) => list.count > 0 && (list.kind === kind || list.kind === "mixed")).map((list) => list.tabTitle))];
    const range = dates.length ? `${day(dates[0])} to ${day(dates[dates.length - 1])}` : "";
    return { entries, samples: [...entries].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3), detail: [range, tabs.length ? `from ${tabs.join(", ")}` : ""].filter(Boolean).join(" · ") };
  };
  const expenses = describe("expense"); const income = describe("income");
  const targets = reading.categories.filter((category) => category.target !== null);
  const unclear = reading.lists.filter((list) => (list.needsHelp?.length || list.unclearDate) && corrections[list.id]?.kind !== "ignore");
  const needsHelp = unclear.length > 0;
  const nothingFound = reading.entries.length === 0 && reading.categories.length === 0;
  const skipped = reading.skipped.reduce((sum, item) => sum + item.count, 0);
  const set = (patch: Partial<ImportSwitches>) => onSwitch({ ...switches, ...patch });
  const names = (kind: EntryKind) => reading.categories.filter((category) => category.kind === kind).map((category) => category.name);
  const work = changes.added + changes.changed + changes.removed;
  const label = needsHelp ? "Answer the question first" : work > 0 && isFirstImport && changes.changed + changes.removed === 0 ? `Import ${plural(changes.added, "entry", "entries")}` : "Import";

  return (
    <div className="space-y-4">
      <div className={`${card} flex items-center justify-between gap-3 px-4 py-3`}>
        <div className="min-w-0"><p className="text-xs text-fintech-muted">Your {noun}</p><p className="truncate text-[15px] font-semibold">{reading.title}</p></div>
        <button onClick={onChangeSheet} disabled={busy} className="shrink-0 text-sm font-semibold text-fintech-accent">Change</button>
      </div>

      {changes.warnings.map((problem) => <Notice key={problem} tone="warning">{problem}</Notice>)}
      {nothingFound && <Notice tone="warning">No expenses, income or categories were found in this {noun}. Check that a tab has a heading row with a date and an amount, or pick another {noun}.</Notice>}
      {needsHelp && <Notice tone="warning">One thing is unclear. Please answer the highlighted question below.</Notice>}

      {needsHelp && <div className={`${card} space-y-5 p-4`}>{unclear.map((list) => <ListHelp key={list.id} list={list} corrections={corrections} onCorrect={onCorrect} />)}</div>}

      {!isFirstImport && !nothingFound && (
        <section className={`${card} grid grid-cols-3 divide-x divide-[var(--app-border)] py-3 text-center`}>
          {([["added", "New"], ["changed", "Edited"], ["removed", "Removed"]] as const).map(([key, title]) => (
            <div key={key}><p className={`text-xl font-bold ${key === "removed" && changes.removed > 0 ? "text-fintech-danger" : ""}`}>{number(changes[key])}</p><p className="text-xs text-fintech-muted">{title}</p></div>
          ))}
        </section>
      )}

      {!nothingFound && (
        <section className="space-y-2">
          <h3 className="px-1 text-sm font-semibold text-fintech-muted">Found in your {noun}</h3>
          <div className={`${card} divide-y divide-[var(--app-border)]`}>
            {expenses.entries.length > 0 && <Found title={plural(expenses.entries.length, "expense")} detail={expenses.detail} checked={switches.expenses} disabled={busy} onChange={(checked) => set({ expenses: checked })}><Samples entries={expenses.samples} /></Found>}
            {income.entries.length > 0 && <Found title={plural(income.entries.length, "income entry", "income entries")} detail={income.detail} checked={switches.income} disabled={busy} onChange={(checked) => set({ income: checked })}><Samples entries={income.samples} /></Found>}
            {reading.categories.length > 0 && (
              <Found title={plural(reading.categories.length, "category", "categories")} detail={`${names("expense").length} for expenses, ${names("income").length} for income`} checked={switches.categories} disabled={busy} onChange={(checked) => set({ categories: checked, targets: checked && switches.targets })}>
                <p className="line-clamp-2 text-[13px] leading-relaxed text-fintech-muted">{[...names("expense"), ...names("income")].join(", ")}</p>
              </Found>
            )}
            {targets.length > 0 && <Found title={plural(targets.length, "monthly target")} detail="Replaces the targets of these categories in the app" checked={switches.targets} disabled={busy || !switches.categories} onChange={(checked) => set({ targets: checked })} />}
          </div>
        </section>
      )}

      {changes.lookalikes > 0 && (
        <fieldset className={`${card} space-y-1 px-4 py-4`}>
          <legend className="float-left mb-1 text-[15px] font-bold">{plural(changes.lookalikes, "row looks", "rows look")} the same as entries you already have</legend>
          <p className="clear-both text-[13px] text-fintech-muted">You added those by hand, from a file or from a bank.</p>
          {[[false, "Keep one of each (recommended)"], [true, "Add them again"]].map(([value, text]) => (
            <label key={String(value)} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
              <input type="radio" name="lookalikes" checked={addLookalikes === value} disabled={busy} onChange={() => onAddLookalikes(value as boolean)} className="h-5 min-h-0 w-5 accent-[var(--color-fintech-accent)]" />{text}
            </label>
          ))}
        </fieldset>
      )}

      {changes.linked > 0 && <p className="px-1 text-[13px] text-fintech-muted">{plural(changes.linked, "entry", "entries")} from the older sheet import {changes.linked === 1 ? "is" : "are"} already here and will be kept in step with the sheet.</p>}
      {changes.olderUnmatched > 0 && <Notice tone="warning">{plural(changes.olderUnmatched, "older entry", "older entries")} came from a sheet before but {changes.olderUnmatched === 1 ? "matches" : "match"} no row now. {changes.olderUnmatched === 1 ? "It stays" : "They stay"} in the app. Check {changes.olderUnmatched === 1 ? "it" : "them"} under Transactions if the totals look too high.</Notice>}
      {reading.notes.map((note) => <p key={note} className="px-1 text-[13px] text-fintech-muted">{note}</p>)}
      {changes.deletedInApp > 0 && <p className="px-1 text-[13px] text-fintech-muted">{plural(changes.deletedInApp, "row")} you deleted in the app will stay deleted.</p>}

      {skipped > 0 && (
        <details className={`${card} px-4`}>
          <summary className="flex min-h-[52px] cursor-pointer items-center text-[15px] font-semibold">{plural(skipped, "row")} skipped</summary>
          <ul className="space-y-3 pb-4 text-[13px]">
            {reading.skipped.map((item) => (
              <li key={item.reason}><p className="font-medium">{item.reason} ({number(item.count)})</p>
                <ul className="text-fintech-muted">{item.examples.map((example) => <li key={example} className="truncate">{example}</li>)}</ul></li>
            ))}
          </ul>
        </details>
      )}

      {!needsHelp && reading.lists.length > 0 && (
        <details className={`${card} px-4`}>
          <summary className="flex min-h-[52px] cursor-pointer items-center text-[15px] font-semibold">Something looks wrong?</summary>
          <div className="space-y-6 pb-4">
            <p className="text-[13px] text-fintech-muted">Tell the app what a column holds. It remembers your answer for the next refresh.</p>
            {reading.lists.map((list) => <ListHelp key={list.id} list={list} corrections={corrections} onCorrect={onCorrect} />)}
          </div>
        </details>
      )}

      {error && <Notice tone="danger">{error}</Notice>}
      {/* Room on the right for the floating AI button on phones. */}
      <div className="sticky bottom-0 z-10 -mx-4 space-y-2 border-t border-[var(--app-border)] bg-[var(--app-shell)] py-3 pl-4 pr-20 sm:mx-0 sm:rounded-2xl sm:border lg:bottom-4 lg:pr-4">
        {nothingFound
          ? <button onClick={onChangeSheet} className={`${secondaryButton} w-full`}>Pick another {noun}</button>
          : <button onClick={onImport} disabled={busy || needsHelp || !(switches.expenses || switches.income || switches.categories)} className={`${primaryButton} w-full text-base`}>{busy ? "Importing…" : label}</button>}
        <p className="text-center text-xs text-fintech-muted">Nothing is saved until you tap Import. Your {noun} is never changed.</p>
      </div>
    </div>
  );
};
