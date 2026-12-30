import React, { useEffect, useState } from "react";
import type { EntryKind, ImportSwitches, ListCorrections, SheetEntry, SheetReading } from "../../sheets/types";
import { hasChanges, type SheetPlan } from "../../sheets/plan";
import { CURRENCIES } from "../../utils/currencyUtils";
import type { CategoryKind } from "../../utils/categoryKinds";
import { ChangeList, day, money } from "./ChangeList";
import { questionsFor } from "../../sheets/questions";
import { ListAnswers, SheetQuestion } from "./SheetQuestion";
import { card, Notice, primaryButton, secondaryButton, Switch } from "./ui";

const number = (value: number) => value.toLocaleString("en");
const plural = (count: number, one: string, many = `${one}s`) => `${number(count)} ${count === 1 ? one : many}`;
export interface SheetReviewProps {
  reading: SheetReading; plan: SheetPlan; isFile?: boolean; switches: ImportSwitches; corrections: ListCorrections; addLookalikes: boolean;
  /** The sheet's currency, the main currency, and whether the app is sure or still has to ask. */
  currency: { code: string; base: string; sure: boolean }; removeOlder: boolean; removeUnused: boolean;
  /** An answer or a switch differs from what is saved, so there is something to save even without new rows. */
  choicesChanged?: boolean;
  busy: boolean; error?: string;
  onSwitch: (switches: ImportSwitches) => void; onCorrect: (corrections: ListCorrections) => void; onAddLookalikes: (add: boolean) => void;
  onCurrency: (code: string) => void; onRemoveOlder: (remove: boolean) => void; onRemoveUnused: (remove: boolean) => void; onKind: (key: string, kind: CategoryKind) => void;
  onChangeSheet: () => void; onImport: () => void; onBack: () => void;
}

const Samples: React.FC<{ entries: SheetEntry[]; currency: string }> = ({ entries, currency }) => (
  <ul className="space-y-1.5 rounded-xl bg-[var(--app-ghost)] px-3 py-2.5">
    {entries.map((entry, index) => (
      <li key={index} className="flex items-baseline justify-between gap-3 text-[13px]">
        <span className="min-w-0"><span className="block truncate font-medium">{entry.name}</span>
          <span className="block truncate text-xs text-fintech-muted">{day(entry.date)}{entry.category ? ` · ${entry.category}` : ""}</span></span>
        <span className="shrink-0 font-semibold tabular-nums">{money(entry.amount, entry.currency || currency)}</span>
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

const Choice: React.FC<{ title: string; detail: string; name: string; value: boolean; options: [string, string]; disabled: boolean; onChange: (value: boolean) => void }> = ({ title, detail, name, value, options, disabled, onChange }) => (
  <fieldset className={`${card} space-y-1 px-4 py-4`}>
    <legend className="float-left mb-1 text-[15px] font-bold">{title}</legend>
    <p className="clear-both text-[13px] text-fintech-muted">{detail}</p>
    {options.map((text, index) => (
      <label key={text} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
        <input type="radio" name={name} checked={value === Boolean(index)} disabled={disabled} onChange={() => onChange(Boolean(index))} className="h-5 min-h-0 w-5 accent-[var(--color-fintech-accent)]" />{text}
      </label>
    ))}
  </fieldset>
);

/** Which categories are investments or savings. Shown once per category, and only when there is something to check. */
const InvestedReview: React.FC<{ categories: SheetPlan["kindReview"]; disabled: boolean; onKind: SheetReviewProps["onKind"] }> = ({ categories, disabled, onKind }) => {
  // The ones that were suggested stay in view after switching one off.
  const [shown] = useState(() => new Set(categories.filter((item) => item.kind === "invested").map((item) => item.key)));
  const [showAll, setShowAll] = useState(false);
  const listed = categories.filter((item) => showAll || shown.has(item.key) || item.kind === "invested");
  if (listed.length === 0 && !showAll) return null;
  return (
    <section className={`${card} px-4 py-4`}>
      <h3 className="text-[15px] font-bold">Count these as invested, not spent?</h3>
      <p className="text-[13px] leading-relaxed text-fintech-muted">Investments and savings do not use up your budget. You can change this later in Categories.</p>
      <ul className="mt-2 divide-y divide-[var(--app-border)]">
        {listed.map((item) => (
          <li key={item.key} className="flex min-h-[52px] items-center justify-between gap-3">
            <span className="min-w-0"><span className="block truncate text-sm font-medium">{item.name}</span><span className="block text-xs text-fintech-muted">{item.kind === "invested" ? "Invested" : "Spending"}</span></span>
            <Switch label={`Count ${item.name} as invested`} checked={item.kind === "invested"} disabled={disabled} onChange={(checked) => onKind(item.key, checked ? "invested" : "spending")} />
          </li>
        ))}
      </ul>
      {!showAll && listed.length < categories.length && <button onClick={() => setShowAll(true)} className="text-sm font-semibold text-fintech-accent">Choose from all categories</button>}
    </section>
  );
};

/** The one screen between a sheet and the budget: what was found, what will change, and the Import button. */
export const SheetReview: React.FC<SheetReviewProps> = ({ reading, plan: changes, isFile, switches, corrections, addLookalikes, currency, removeOlder, removeUnused, choicesChanged, busy, error, onSwitch, onCorrect, onAddLookalikes, onCurrency, onRemoveOlder, onRemoveUnused, onKind, onChangeSheet, onImport, onBack }) => {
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
  const nothingFound = reading.entries.length === 0 && reading.categories.length === 0;
  const skipped = reading.skipped.reduce((sum, item) => sum + item.count, 0);
  const set = (patch: Partial<ImportSwitches>) => onSwitch({ ...switches, ...patch });
  const names = (kind: EntryKind) => reading.categories.filter((category) => category.kind === kind).map((category) => category.name);
  const questions = questionsFor(reading.lists, corrections, currency.sure);
  const unused = [...changes.unusedCategories.expense, ...changes.unusedCategories.income].map((item) => item.name);
  const deleted = changes.deleteCategories.expense.length + changes.deleteCategories.income.length;
  const categoryChanges = changes.newCategories.expense.length + changes.newCategories.income.length + changes.targets.length + deleted;
  const count = changes.added + changes.changed + changes.removed + categoryChanges;
  const upToDate = !hasChanges(changes);
  const label = isFirstImport && changes.changed + changes.removed + deleted === 0
    ? changes.added > 0 ? `Import ${plural(changes.added, "entry", "entries")}` : categoryChanges > 0 ? `Import ${plural(categoryChanges, "category", "categories")}` : "Connect this sheet"
    : count > 0 ? `Apply ${plural(count, "change")}` : upToDate ? "Save my choices" : "Link older entries";
  const canSave = !upToDate || (!isFile && isFirstImport) || choicesChanged;

  // The tab bar makes room for the button of this screen.
  useEffect(() => { document.documentElement.dataset.focus = "review"; return () => { delete document.documentElement.dataset.focus; }; }, []);

  const source = (
    <div className={`${card} flex items-center justify-between gap-3 px-4 py-3`}>
      <div className="min-w-0"><p className="text-xs text-fintech-muted">Your {noun}</p><p className="break-words text-[15px] font-semibold">{reading.title}</p></div>
      <button onClick={onChangeSheet} disabled={busy} className="shrink-0 text-sm font-semibold text-fintech-accent">Use a different {noun}</button>
    </div>
  );
  if (nothingFound) return <div className="space-y-4">{source}
    <Notice tone="warning">No expenses, income or categories were found in this {noun}. Check that a tab has a heading row with a date and an amount, or pick another {noun}.</Notice>
    {changes.warnings.map((problem) => <Notice key={problem} tone="warning">{problem}</Notice>)}
    <button onClick={onChangeSheet} className={`${secondaryButton} w-full`}>Pick another {noun}</button>
  </div>;
  if (questions.length > 0) return <div className="space-y-4">{isFirstImport && source}<SheetQuestion key={`${questions[0].list?.id}:${questions[0].field}`} question={questions[0]} left={questions.length} corrections={corrections} base={currency.base} onCorrect={onCorrect} onCurrency={onCurrency} /></div>;

  const found = (
    <div className={`${isFirstImport ? card : "border-t border-[var(--app-border)]"} divide-y divide-[var(--app-border)]`}>
      {expenses.entries.length > 0 && <Found title={plural(expenses.entries.length, "expense")} detail={expenses.detail} checked={switches.expenses} disabled={busy} onChange={(checked) => set({ expenses: checked })}><Samples entries={expenses.samples} currency={currency.code} /></Found>}
      {income.entries.length > 0 && <Found title={plural(income.entries.length, "income entry", "income entries")} detail={income.detail} checked={switches.income} disabled={busy} onChange={(checked) => set({ income: checked })}><Samples entries={income.samples} currency={currency.code} /></Found>}
      {reading.categories.length > 0 && (
        <Found title={plural(reading.categories.length, "category", "categories")} detail={`${names("expense").length} for expenses, ${names("income").length} for income`} checked={switches.categories} disabled={busy} onChange={(checked) => set({ categories: checked, targets: checked && switches.targets })}>
          <p className="line-clamp-2 text-[13px] leading-relaxed text-fintech-muted">{[...names("expense"), ...names("income")].join(", ")}</p>
        </Found>
      )}
      {targets.length > 0 && <Found title={plural(targets.length, "monthly target")} detail={currency.code === currency.base ? "Replaces the targets of these categories in the app" : `Used as they are, in ${currency.base}`} checked={switches.targets} disabled={busy || !switches.categories} onChange={(checked) => set({ targets: checked })} />}
      <div className="px-4 py-3 text-sm">
        {isFirstImport ? (
          <label className="flex items-center justify-between gap-3">Amounts are in
            <select value={currency.code} disabled={busy} onChange={(event) => onCurrency(event.target.value)} className="min-w-0 text-[15px]">
              {!CURRENCIES.some(({ code }) => code === currency.code) && <option value={currency.code}>{currency.code}</option>}
              {CURRENCIES.map(({ code, name }) => <option key={code} value={code}>{name} ({code})</option>)}
            </select>
          </label>
        ) : <p>Amounts are in {currency.code}.</p>}
        {currency.code !== currency.base && <p className="mt-1 text-[13px] text-fintech-muted">Totals are shown in {currency.base}. Check the rate under Settings, Currency.</p>}
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      {isFirstImport && source}
      {changes.warnings.map((problem) => <Notice key={problem} tone="warning">{problem}</Notice>)}
      {changes.linked > 0 && <Notice>{plural(changes.linked, "entry", "entries")} from your earlier sheet import {changes.linked === 1 ? "is" : "are"} already in the app. {changes.linked === 1 ? "It stays" : "They stay"} and will follow the sheet from now on. No copies are made.</Notice>}
      {!isFirstImport && upToDate && <Notice tone="success">Already up to date.</Notice>}
      {isFile && upToDate && <Notice tone="success">Everything in this file is already in the app.</Notice>}
      <ChangeList plan={changes} base={currency.base} hideAdded={isFirstImport && changes.linked === 0} />

      {changes.olderUnmatched > 0 && <Choice name="older" value={removeOlder} disabled={busy} onChange={onRemoveOlder} options={["Keep them", "Remove them"]}
        title={`${plural(changes.olderUnmatched, "older entry", "older entries")} ${changes.olderUnmatched === 1 ? "is" : "are"} not in this sheet`} detail="They came from an earlier sheet import, but match no row here." />}
      {unused.length > 0 && (
        <section className={`${card} space-y-2 px-4 py-4`}>
          <div className="flex items-center justify-between gap-3">
            <p className="min-w-0 text-[15px] font-bold">Remove {plural(unused.length, "unused starting category", "unused starting categories")}</p>
            <Switch label="Remove unused starting categories" checked={removeUnused} disabled={busy} onChange={onRemoveUnused} />
          </div>
          <p className="text-[13px] leading-relaxed text-fintech-muted">They came with the app, have no entries and are not in this {noun}: {unused.join(", ")}.</p>
        </section>
      )}
      {changes.lookalikes > 0 && <Choice name="lookalikes" value={addLookalikes} disabled={busy} onChange={onAddLookalikes} options={["Keep one of each (recommended)", "Add them again"]}
        title={`${plural(changes.lookalikes, "row looks", "rows look")} the same as entries you already have`} detail="You added those by hand, from a file or from a bank." />}

      {isFirstImport
        ? <section className="space-y-2"><h3 className="px-1 text-sm font-semibold text-fintech-muted">Found in your {noun}</h3>{found}</section>
        : <details className={`${card} overflow-hidden`}><summary className="flex min-h-[52px] cursor-pointer items-center px-4 text-[15px] font-semibold">Everything in this {noun}</summary>{found}</details>}
      {switches.categories && <InvestedReview categories={changes.kindReview} disabled={busy} onKind={onKind} />}
      {isFirstImport && reading.notes.map((note) => <p key={note} className="px-1 text-[13px] text-fintech-muted">{note}</p>)}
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

      {reading.lists.length > 0 && (
        <details className={`${card} px-4`}>
          <summary className="flex min-h-[52px] cursor-pointer items-center text-[15px] font-semibold">Something looks wrong?</summary>
          <div className="space-y-6 pb-4">
            <p className="text-[13px] text-fintech-muted">Tell the app what a column holds. It remembers your answer for the next refresh.</p>
            {reading.lists.map((list) => <ListAnswers key={list.id} list={list} corrections={corrections} onCorrect={onCorrect} />)}
          </div>
        </details>
      )}

      {error && <Notice tone="danger">{error}</Notice>}
      <div className="sticky bottom-0 z-10 -mx-4 space-y-2 border-t border-[var(--app-border)] bg-[var(--app-shell)] px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:mx-0 sm:rounded-2xl sm:border lg:bottom-4">
        {canSave ? <>
          <button onClick={onImport} disabled={busy || !(switches.expenses || switches.income || switches.categories)} className={`${primaryButton} w-full text-base`}>{busy ? "Saving…" : label}</button>
          <p className="text-center text-xs text-fintech-muted">Nothing is saved before that. Your {noun} is never changed.</p>
        </> : <button onClick={onBack} className={`${secondaryButton} w-full text-base`}>Back</button>}
      </div>
    </div>
  );
};
