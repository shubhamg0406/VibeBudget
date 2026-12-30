import type { CurrencyMarks, EntryList, SheetWorkbook } from "./types";
import { cellText, readAmount } from "../tables/values";

/** Works out which currency a sheet uses, from signs and codes next to its amounts. "$" alone can be several currencies. */

const SIGNS: Array<[RegExp, string]> = [
  [/CA\$|C\$/i, "CAD"], [/US\$/i, "USD"], [/AU\$|A\$/i, "AUD"], [/MX\$/i, "MXN"], [/R\$/i, "BRL"], [/€/, "EUR"], [/£/, "GBP"], [/₹|\bRs\.?(?=\s?\d)/i, "INR"], [/CN¥/i, "CNY"], [/JP¥/i, "JPY"],
];
const CODES = "CAD|USD|EUR|GBP|INR|AUD|JPY|CNY|MXN|BRL|NZD|CHF|SEK|NOK|DKK|SGD|HKD|ZAR|PLN|CZK|HUF|AED";
const CODE = new RegExp(`\\b(${CODES})\\b`);
const LOCALES: Record<string, string> = { CA: "CAD", US: "USD", GB: "GBP", IN: "INR", AU: "AUD", JP: "JPY", CN: "CNY", MX: "MXN", BR: "BRL", DE: "EUR", FR: "EUR", ES: "EUR", IT: "EUR", NL: "EUR", IE: "EUR", PT: "EUR", AT: "EUR", FI: "EUR", BE: "EUR" };
const DOLLARS = ["CAD", "USD", "AUD", "MXN", "NZD", "SGD", "HKD"]; const YENS = ["JPY", "CNY"];

export const findCurrencyMarks = (workbook: SheetWorkbook, lists: EntryList[], everyRowHasOne: boolean): CurrencyMarks => {
  const codes = new Set<string>(); const signs = new Set<string>();
  const look = (text: string) => {
    const code = CODE.exec(text.toUpperCase())?.[1] || SIGNS.find(([sign]) => sign.test(text))?.[1];
    if (code) codes.add(code); else { const sign = /\p{Sc}/u.exec(text)?.[0]; if (sign) signs.add(sign); }
  };
  if (!everyRowHasOne) for (const list of lists) {
    const rows = workbook.tabs.find((tab) => tab.id === list.tabId)?.rows || [];
    const columns = [list.columns.amount, list.columns.debit, list.columns.credit].filter((column): column is number => column !== undefined);
    if (list.layout === "list") for (const column of columns) look(cellText(rows[list.headerRow]?.[column]));
    for (const row of rows.slice(list.headerRow + 1, list.headerRow + 400)) for (const cell of list.layout === "list" ? columns.map((column) => row[column]) : row) {
      if (cell && readAmount(cell) !== null) look(String(cell.text || cell.value));
    }
  }
  const country = /_([A-Z]{2})$/i.exec(workbook.locale || "")?.[1].toUpperCase();
  return { codes: [...codes], signs: [...signs], everyRowHasOne, ...(country && LOCALES[country] ? { local: LOCALES[country] } : {}) };
};

/** `sure` is false when the sheet leaves it open, so the review asks once. */
export const decideCurrency = (marks: CurrencyMarks, base: string, readBefore: boolean): { code: string; sure: boolean } => {
  if (marks.everyRowHasOne) return { code: base, sure: true };
  if (marks.codes.length === 1 && marks.signs.length === 0) return { code: marks.codes[0], sure: true };
  // The older version counted every amount of the sheet in the main currency.
  if (readBefore) return { code: base, sure: true };
  if (marks.codes.length > 0 || marks.signs.length > 1) return { code: base, sure: false };
  const possible = marks.signs[0] === "$" ? DOLLARS : marks.signs[0] === "¥" ? YENS : marks.signs.length ? [] : [base];
  return { code: base, sure: marks.local === base && possible.includes(base) };
};
