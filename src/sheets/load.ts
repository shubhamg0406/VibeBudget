import type { SheetCell, SheetTab, SheetWorkbook } from "./types";
import { clean, serialToDay } from "./values";

/** Three ways in, one result: a link-shared sheet, a sheet picked with Google, or a file. All of them only read. */

export const parseSpreadsheetId = (link: string) => /\/spreadsheets\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]{20,})/.exec(link)?.[1] || (/^[a-zA-Z0-9_-]{25,}$/.test(link.trim()) ? link.trim() : "");

export class SheetAccessError extends Error {}

const EMPTY: SheetCell = { value: null, text: "" };

// ─── Files and shared links ──────────────────────────────────────────

const fromXlsx = async (data: ArrayBuffer | string, id: string, title: string, locale?: string): Promise<SheetWorkbook> => {
  const XLSX = await import("xlsx");
  const book = typeof data === "string" ? XLSX.read(data, { type: "string", raw: true }) : XLSX.read(data, { type: "array", cellNF: true, cellHTML: false, cellFormula: false });
  const offset = book.Workbook?.WBProps?.date1904 ? 1462 : 0;
  const tabs = book.SheetNames.map((name, index): SheetTab => {
    const rows: SheetCell[][] = [];
    for (const [address, raw] of Object.entries(book.Sheets[name])) {
      if (address.startsWith("!")) continue;
      const cell = raw as import("xlsx").CellObject;
      if (cell.t === "z" || cell.t === "e" || cell.v === undefined || cell.v === "") continue;
      const { r, c } = XLSX.utils.decode_cell(address);
      const isDate = cell.t === "n" && Boolean(cell.z) && XLSX.SSF.is_date(String(cell.z)) && (cell.v as number) + offset > 1;
      const value = cell.v as string | number | boolean;
      while (rows.length <= r) rows.push([]);
      while (rows[r].length < c) rows[r].push(EMPTY);
      rows[r][c] = { value, text: clean(cell.w ?? value), ...(isDate ? { date: serialToDay((value as number) + offset) || undefined } : {}) };
    }
    return { id: name, title: name, hidden: Boolean(book.Workbook?.Sheets?.[index]?.Hidden), rows, tables: [] };
  });
  return { id, title, locale, tabs };
};

export const loadFile = async (file: File): Promise<SheetWorkbook> => {
  const title = file.name;
  if (/\.(csv|tsv|txt)$/i.test(file.name)) {
    const book = await fromXlsx((await file.text()).replace(/^\ufeff/, ""), "file", title);
    // A CSV has no tab names, so its file name stands in: "expense_categories.csv" says what it holds.
    const name = file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ");
    return { ...book, tabs: book.tabs.map((tab) => ({ ...tab, id: name, title: name })) };
  }
  try { return await fromXlsx(await file.arrayBuffer(), "file", title); }
  catch { throw new Error("This file could not be read. Use an Excel file (.xlsx or .xls) or a CSV file."); }
};

const NOT_SHARED = "This sheet can't be read with the link alone. In Google Sheets, choose Share and set it to “Anyone with the link”, or connect Google and pick the sheet.";

/** Google lets a browser download a link-shared sheet as a workbook, with every tab, without signing in. */
export const loadSharedSheet = async (spreadsheetId: string): Promise<SheetWorkbook> => {
  let response: Response;
  try { response = await fetch(`https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=xlsx`, { credentials: "omit", referrerPolicy: "no-referrer" }); }
  catch { throw new SheetAccessError(navigator.onLine === false ? "You are offline. Connect to the internet and try again." : NOT_SHARED); }
  if (response.status === 404) throw new SheetAccessError("Google can't find this sheet. Check the link.");
  if (response.status === 429 || response.status >= 500) throw new Error("Google is busy right now. Please try again in a minute.");
  if (!response.ok || !/spreadsheetml|octet-stream/.test(response.headers.get("content-type") || "")) throw new SheetAccessError(NOT_SHARED);
  const name = /filename\*=UTF-8''([^;]+)/i.exec(response.headers.get("content-disposition") || "")?.[1];
  let title = "Google Sheet"; try { if (name) title = decodeURIComponent(name).replace(/\.xlsx$/i, ""); } catch { /* keep the default */ }
  return fromXlsx(await response.arrayBuffer(), spreadsheetId, title);
};

// ─── Google Sheets API ───────────────────────────────────────────────

interface ApiRange { sheetId?: number; startRowIndex?: number; endRowIndex?: number; startColumnIndex?: number; endColumnIndex?: number }
interface ApiCondition { type?: string; values?: Array<{ userEnteredValue?: string }> }
interface ApiCell { effectiveValue?: { numberValue?: number; stringValue?: string; boolValue?: boolean; errorValue?: unknown }; formattedValue?: string; effectiveFormat?: { numberFormat?: { type?: string } }; dataValidation?: { condition?: ApiCondition } }
interface ApiSheet {
  properties: { sheetId?: number; title: string; hidden?: boolean; sheetType?: string };
  tables?: Array<{ name?: string; range?: ApiRange; columnProperties?: Array<{ columnIndex?: number; dataValidationRule?: { condition?: ApiCondition } }> }>;
  data?: Array<{ startRow?: number; startColumn?: number; rowData?: Array<{ values?: ApiCell[] }> }>;
}

const callApi = async <T,>(token: string, spreadsheetId: string, fields: string, ranges: string[] = []): Promise<T> => {
  const query = new URLSearchParams({ fields }); ranges.forEach((range) => query.append("ranges", range));
  let response: Response;
  try { response = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?${query}`, { headers: { Authorization: `Bearer ${token}` } }); }
  catch { throw new Error("Google could not be reached. Check your connection and try again."); }
  if (response.ok) return response.json() as Promise<T>;
  if (response.status === 401) throw new SheetAccessError("Your Google connection has expired. Connect Google again.");
  if (response.status === 403 || response.status === 404) throw new SheetAccessError("VibeBudget is not allowed to read this sheet yet. Pick it with “Choose from Google Drive”.");
  throw new Error(response.status === 429 || response.status >= 500 ? "Google is busy right now. Please try again in a minute." : `Google could not read this sheet (${response.status}).`);
};

const quote = (title: string) => `'${title.replace(/'/g, "''")}'`;

const toCell = (cell: ApiCell): SheetCell => {
  const value = cell.effectiveValue;
  if (!value || value.errorValue) return EMPTY;
  const raw = value.numberValue ?? value.stringValue ?? value.boolValue ?? null;
  const type = cell.effectiveFormat?.numberFormat?.type;
  const isDate = typeof raw === "number" && (type === "DATE" || type === "DATE_TIME");
  return { value: raw, text: clean(cell.formattedValue ?? raw), ...(isDate ? { date: serialToDay(raw) || undefined } : {}) };
};

const choicesOf = (condition: ApiCondition | undefined, tabs: SheetTab[]): string[] => {
  const values = (condition?.values || []).map((item) => item.userEnteredValue || "");
  if (condition?.type === "ONE_OF_LIST") return values;
  // "=Budget!$B$5:$B$40": the choices are in a column of the same spreadsheet.
  const match = condition?.type === "ONE_OF_RANGE" ? /^=?(?:'((?:[^']|'')+)'|([^'!]+))!\$?([A-Z]+)\$?(\d+)?:\$?\3\$?(\d+)?$/.exec(values[0] || "") : null;
  const tab = match && tabs.find((item) => item.title === (match[1]?.replace(/''/g, "'") || match[2]));
  if (!match || !tab) return [];
  const column = [...match[3]].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1;
  return tab.rows.slice(Number(match[4] || 1) - 1, match[5] ? Number(match[5]) : undefined).map((row) => clean(row[column]?.text)).filter(Boolean);
};

export const loadGoogleSheet = async (token: string, spreadsheetId: string): Promise<SheetWorkbook> => {
  const about = await callApi<{ properties: { title: string; locale?: string }; sheets?: ApiSheet[] }>(token, spreadsheetId,
    "properties(title,locale),sheets(properties(sheetId,title,hidden,sheetType),tables(name,range,columnProperties(columnIndex,dataValidationRule)))");
  const visible = (about.sheets || []).filter((sheet) => !sheet.properties.hidden && (sheet.properties.sheetType || "GRID") === "GRID");
  if (visible.length === 0) return { id: spreadsheetId, title: about.properties.title, locale: about.properties.locale, tabs: [] };
  const cells = "effectiveValue,formattedValue,effectiveFormat(numberFormat(type))";
  const [grid, rules] = await Promise.all([
    callApi<{ sheets?: ApiSheet[] }>(token, spreadsheetId, `sheets(properties(title),data(startRow,startColumn,rowData(values(${cells}))))`, visible.map((sheet) => quote(sheet.properties.title))),
    // Dropdowns are a help, not a need.
    callApi<{ sheets?: ApiSheet[] }>(token, spreadsheetId, "sheets(properties(title),data(startRow,startColumn,rowData(values(dataValidation(condition)))))", visible.map((sheet) => `${quote(sheet.properties.title)}!1:40`)).catch(() => ({ sheets: [] as ApiSheet[] })),
  ]);
  const tabs = visible.map((sheet): SheetTab => {
    const rows: SheetCell[][] = [];
    for (const part of grid.sheets?.find((item) => item.properties.title === sheet.properties.title)?.data || []) (part.rowData || []).forEach((row, index) => {
      const target = (part.startRow || 0) + index; while (rows.length <= target) rows.push([]);
      (row.values || []).forEach((cell, column) => { const place = (part.startColumn || 0) + column; while (rows[target].length < place) rows[target].push(EMPTY); rows[target][place] = toCell(cell); });
    });
    const tables = (sheet.tables || []).filter((table) => table.range).map((table) => ({
      name: table.name || "", firstRow: table.range!.startRowIndex || 0, lastRow: (table.range!.endRowIndex ?? rows.length) - 1, firstColumn: table.range!.startColumnIndex || 0, lastColumn: (table.range!.endColumnIndex ?? 1) - 1,
    }));
    return { id: sheet.properties.title, title: sheet.properties.title, hidden: false, rows, tables };
  });
  for (const tab of tabs) {
    const dropdowns: Record<number, string[]> = {};
    for (const part of rules.sheets?.find((item) => item.properties.title === tab.title)?.data || []) for (const row of part.rowData || []) (row.values || []).forEach((cell, index) => {
      const column = (part.startColumn || 0) + index;
      if (cell.dataValidation && !dropdowns[column]) { const choices = choicesOf(cell.dataValidation.condition, tabs); if (choices.length) dropdowns[column] = choices; }
    });
    for (const table of visible.find((sheet) => sheet.properties.title === tab.title)?.tables || []) for (const property of table.columnProperties || []) {
      const choices = choicesOf(property.dataValidationRule?.condition, tabs);
      if (choices.length) dropdowns[(table.range?.startColumnIndex || 0) + (property.columnIndex || 0)] = choices;
    }
    tab.dropdowns = dropdowns;
  }
  return { id: spreadsheetId, title: about.properties.title, locale: about.properties.locale, tabs };
};
