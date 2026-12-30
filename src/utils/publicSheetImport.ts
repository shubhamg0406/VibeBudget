import type { PublicSheetImportConfig, PublicSheetImportRangeSelection, PublicSheetImportSharedConfig } from "../types";
import { getFullSheetGridRows, getGoogleSheetsAccessErrorMessage, parseSpreadsheetId } from "./googleSheetsSync";
import { splitCsvLines, splitDelimitedRow } from "./importPipeline";

type TransactionImportType = "expenses" | "income";
type SavedConfig = PublicSheetImportConfig & { sheetUrl?: string };
type SaveRows = (type: TransactionImportType, rows: string[][]) => Promise<{ imported: number; updated: number; skipped: number }>;

const SHARED_IMPORT_CONFIG_KEY = "googleSheetImport_shared";
const TRANSACTION_IMPORT_TYPES: TransactionImportType[] = ["expenses", "income"];
const FIELDS: Record<TransactionImportType, string[]> = {
  expenses: ["date", "vendor", "amount", "category", "notes"],
  income: ["date", "source", "amount", "category", "notes"],
};

const readJson = <T>(key: string): T | null => {
  try {
    return JSON.parse(localStorage.getItem(key) || "null") as T | null;
  } catch {
    return null;
  }
};

const getSavedConfig = (type: TransactionImportType): SavedConfig | null => {
  const config = readJson<SavedConfig>(`googleSheetImport_${type}`);
  return config?.sheetTabName && config.mapping && Object.keys(config.mapping).length > 0 ? config : null;
};

export const hasSavedTransactionSheetImportConfig = () => TRANSACTION_IMPORT_TYPES.some((type) => getSavedConfig(type));

export const fetchPublicSheetRows = async (spreadsheetId: string, sheetName: string): Promise<string[][]> => {
  const response = await fetch(`https://docs.google.com/spreadsheets/d/${spreadsheetId}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(sheetName)}`);
  if (!response.ok) throw new Error("Could not read the Google Sheet. Make it public or connect Google Sheets.");
  const text = await response.text();
  if (/^\s*<(!doctype|html)/i.test(text)) {
    throw new Error("This Google Sheet is not public. Connect Google Sheets to read private sheets.");
  }
  // Blank rows stay in: mappings refer to rows by position.
  return splitCsvLines(text).map((line) => splitDelimitedRow(line, ","));
};

const loadSheetRows = async (config: SavedConfig, token: string | null): Promise<string[][]> => {
  const url = config.sheetUrl || readJson<PublicSheetImportSharedConfig>(SHARED_IMPORT_CONFIG_KEY)?.sheetUrl || "";
  const spreadsheetId = parseSpreadsheetId(url);
  if (!spreadsheetId) throw new Error("No saved Google Sheet URL found for the transaction import.");

  if (token) {
    try {
      return await getFullSheetGridRows(token, spreadsheetId, config.sheetTabName);
    } catch (error) {
      throw new Error(getGoogleSheetsAccessErrorMessage(error));
    }
  }

  return fetchPublicSheetRows(spreadsheetId, config.sheetTabName);
};

/** Reads the mapped cells row by row. Blank rows are skipped, incomplete ones are kept so they can be counted. */
export const getSavedTransactionSheetRowsForType = async (type: TransactionImportType, token: string | null): Promise<string[][]> => {
  const config = getSavedConfig(type);
  if (!config) return [];
  const mapping = config.mapping as Record<string, PublicSheetImportRangeSelection>;
  const rows = await loadSheetRows(config, token);

  const firstRow = Math.min(...Object.values(mapping).map((selection) => selection.start.rowIndex));
  return rows.slice(firstRow)
    .map((row, offset) => FIELDS[type].map((field) => {
      const selection = mapping[field];
      const rowIndex = firstRow + offset;
      if (!selection || rowIndex < selection.start.rowIndex) return "";
      if (!selection.extendToSheetEnd && rowIndex >= selection.end.rowIndex) return "";
      return (row[selection.start.columnIndex] || "").trim();
    }))
    .filter((cells) => cells.some(Boolean));
};

/** Pulls every saved mapping again. Rows that are already in the app are left alone. */
export const refreshSavedTransactionSheetImports = async (token: string | null, saveRows: SaveRows) => {
  const result = { expenses: 0, income: 0 };
  for (const type of TRANSACTION_IMPORT_TYPES) {
    const rows = await getSavedTransactionSheetRowsForType(type, token);
    if (rows.length > 0) result[type] = (await saveRows(type, rows)).imported;
  }
  return result;
};
