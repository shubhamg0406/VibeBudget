import React, { useState } from "react";
import type { EntryField, EntryKind, EntryList, ListCorrections } from "../../sheets/types";
import { readDate } from "../../sheets/values";
import { CURRENCIES } from "../../utils/currencyUtils";
import { day } from "./ChangeList";
import { card, primaryButton, secondaryButton } from "./ui";

const FIELD_QUESTIONS: Array<[EntryField, string]> = [
  ["date", "Which column is the date?"], ["name", "Which column is the shop or source?"], ["amount", "Which column is the amount?"],
  ["debit", "Which column is money out?"], ["credit", "Which column is money in?"], ["category", "Which column is the category?"], ["type", "Which column says income or expense?"], ["notes", "Which column is notes?"],
];
type Correct = (corrections: ListCorrections) => void;

/** Every answer about one list, as plain dropdowns. */
export const ListAnswers: React.FC<{ list: EntryList; corrections: ListCorrections; onCorrect: Correct; except?: EntryField }> = ({ list, corrections, onCorrect, except }) => {
  const correct = (patch: ListCorrections[string]) => onCorrect({ ...corrections, [list.id]: { ...corrections[list.id], ...patch } });
  const columns = { ...list.columns, ...corrections[list.id]?.columns };
  const fields = FIELD_QUESTIONS.filter(([field]) => field !== except && (["date", "name", "amount", "category", "notes"].includes(field) || columns[field] !== undefined));
  const select = "mt-1 w-full text-[15px]";
  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-bold">{list.tabTitle} tab</legend>
      <label className="block text-sm">What does it list?
        <select className={select} value={corrections[list.id]?.kind || list.kind} onChange={(event) => correct({ kind: event.target.value as EntryKind | "mixed" | "ignore" })}>
          <option value="expense">Expenses</option><option value="income">Income</option><option value="mixed">Both expenses and income</option><option value="ignore">Leave this tab out</option>
        </select>
      </label>
      {list.layout === "list" && corrections[list.id]?.kind !== "ignore" && fields.map(([field, question]) => (
        <label key={field} className="block text-sm">{question}
          <select className={select} value={columns[field] ?? -1} onChange={(event) => correct({ columns: { ...corrections[list.id]?.columns, [field]: Number(event.target.value) } })}>
            <option value={-1}>None</option>
            {list.headers.map((header) => <option key={header.column} value={header.column}>{header.label}</option>)}
          </select>
        </label>
      ))}
    </fieldset>
  );
};

/** Three rows as they are in the sheet, so that a question can be answered without opening it. */
const Rows: React.FC<{ list: EntryList; only?: EntryField[] }> = ({ list, only }) => {
  const samples = list.samples || [];
  const wanted = only?.map((field) => list.columns[field]);
  const shown = list.headers.map((header, index) => ({ ...header, index })).filter(({ column, index }) => samples.some((row) => row[index]) && (!wanted || wanted.includes(column)));
  if (samples.length === 0 || shown.length === 0) return null;
  return (
    <figure className="min-w-0 space-y-1.5">
      <figcaption className="text-[13px] text-fintech-muted">From the {list.tabTitle} tab</figcaption>
      <div className="overflow-x-auto rounded-xl border border-[var(--app-border)]" tabIndex={0} role="region" aria-label={`Sample rows from the ${list.tabTitle} tab`}>
        <table className="w-full text-left text-[13px]">
          <thead className="bg-[var(--app-ghost)]"><tr>{shown.map(({ column, label }) => <th key={column} className="whitespace-nowrap px-3 py-2 font-semibold">{label}</th>)}</tr></thead>
          <tbody>{samples.map((row, index) => <tr key={index} className="border-t border-[var(--app-border)]">{shown.map((header) => <td key={header.column} className="max-w-40 truncate whitespace-nowrap px-3 py-2">{row[header.index]}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </figure>
  );
};

export type Question = { list: EntryList; field: EntryField } | { list: EntryList; field: "day-order" } | { list?: EntryList; field: "currency" };
export const questionsFor = (lists: EntryList[], corrections: ListCorrections, currencySure: boolean): Question[] => {
  const open = lists.filter((list) => corrections[list.id]?.kind !== "ignore");
  const unclear = open.flatMap((list): Question[] => [...(list.needsHelp || []).map((field) => ({ list, field })), ...(list.unclearDate ? [{ list, field: "day-order" as const }] : [])]);
  return currencySure ? unclear : [...unclear, { list: open.find((list) => list.layout === "list" && list.count > 0), field: "currency" }];
};

/** One question at a time, and nothing else. */
export const SheetQuestion: React.FC<{ question: Question; left: number; corrections: ListCorrections; base: string; onCorrect: Correct; onCurrency: (code: string) => void }> = ({ question, left, corrections, base, onCorrect, onCurrency }) => {
  const { list, field } = question;
  const [currency, setCurrency] = useState(base);
  const correct = (patch: ListCorrections[string]) => onCorrect({ ...corrections, [list!.id]: { ...corrections[list!.id], ...patch } });
  const heading = field === "currency" ? "Which currency is this sheet in?" : field === "day-order" ? `Which day is ${list!.unclearDate}?` : FIELD_QUESTIONS.find(([id]) => id === field)![1];
  const dates = field === "day-order" ? [true, false].map((dayFirst) => ({ dayFirst, date: readDate({ value: list!.unclearDate!, text: list!.unclearDate! }, { dayFirst }) })) : [];
  return (
    <section className={`${card} space-y-4 p-4`}>
      <h3 className="text-lg font-bold">{heading}</h3>
      {list && <Rows list={list} only={field === "day-order" || field === "currency" ? ["date", "name", "amount", "debit", "credit"] : undefined} />}
      {field === "day-order" && <div className="grid gap-2 sm:grid-cols-2">{dates.map(({ dayFirst, date }) => <button key={String(dayFirst)} onClick={() => correct({ dayFirst })} className={`${secondaryButton} text-base`}>{date ? day(date) : dayFirst ? "Day first" : "Month first"}</button>)}</div>}
      {field === "currency" && <>
        <select aria-label={heading} className="w-full text-base" value={currency} onChange={(event) => setCurrency(event.target.value)}>
          {[...CURRENCIES].sort((a, b) => Number(b.code === base) - Number(a.code === base)).map(({ code, name }) => <option key={code} value={code}>{code === base ? `${code}, my main currency` : `${name} (${code})`}</option>)}
        </select>
        <button onClick={() => onCurrency(currency)} className={`${primaryButton} w-full text-base`}>Continue</button>
      </>}
      {field !== "day-order" && field !== "currency" && (
        <select aria-label={heading} className="w-full text-base" value="" onChange={(event) => correct({ columns: { ...corrections[list!.id]?.columns, [field]: Number(event.target.value) } })}>
          <option value="" disabled>Choose a column</option>
          {list!.headers.map((header) => <option key={header.column} value={header.column}>{header.label}</option>)}
        </select>
      )}
      {left > 1 && <p className="text-[13px] text-fintech-muted">{left - 1} more {left === 2 ? "question" : "questions"} after this.</p>}
      {list && field !== "currency" && (
        <details className="border-t border-[var(--app-border)]">
          <summary className="flex min-h-[48px] cursor-pointer items-center text-sm font-semibold">Check the other columns</summary>
          <ListAnswers list={list} corrections={corrections} onCorrect={onCorrect} except={field === "day-order" ? undefined : field} />
        </details>
      )}
    </section>
  );
};
