import type { GoogleSheetsSyncConfig, SheetRangeDraft } from "../types";
import { normalizeDateString } from "./dateUtils";
import { getSheetValues, normalizeSheetName, parseA1CellReference } from "./googleSheetsSync";
import { getStableImportedExpenseId, getStableImportedIncomeId } from "./importDedupe";

export interface SheetRow {
  __row: string[];
  __sourceId: string;
  __rawDescription: string;
}

const parseSheetAmount = (raw: string) => Number.parseFloat(raw.replace(/[^-0-9.]/g, "")) || 0;

/**
 * Turns [date, name, amount, category, notes] into an import row whose id comes from its
 * content. Sheets get sorted and edited, so a row number does not identify a row.
 */
export const toSheetRow = (type: "expenses" | "income", cells: unknown[]): SheetRow => {
  const [rawDate, name, rawAmount, category, notes] = [0, 1, 2, 3, 4].map((index) => String(cells[index] ?? "").trim());
  const date = normalizeDateString(rawDate) || rawDate;
  const amount = parseSheetAmount(rawAmount);
  return {
    __row: [date, name, String(amount), category, notes],
    __sourceId: type === "expenses"
      ? getStableImportedExpenseId({ date, vendor: name, amount, category_name: category, notes })
      : getStableImportedIncomeId({ date, source: name, amount, category, notes }),
    __rawDescription: [date, name, amount, category, notes].join(", "),
  };
};

/** Reads one mapped column. The mapped start cell is the heading, so data begins one row below. */
const readColumn = async (token: string, spreadsheetId: string, sheetName: string, draft?: SheetRangeDraft) => {
  const values = new Map<number, string>();
  const start = parseA1CellReference(draft?.startCell || "");
  if (!start) return values;
  const column = start.cellRef.replace(/[0-9]+$/, "");
  const firstRow = start.rowIndex + 1;
  const lastRow = draft?.noEnd ? "" : (draft?.endCell || "").replace(/^[^0-9]+/, "");
  if (lastRow && Number(lastRow) < firstRow) return values;
  const range = `'${normalizeSheetName(sheetName).replace(/'/g, "''")}'!${column}${firstRow}:${column}${lastRow}`;
  const response = await getSheetValues(token, spreadsheetId, range);
  (response.values || []).forEach((row, index) => values.set(firstRow + index, String(row[0] ?? "").trim()));
  return values;
};

const readTab = async (
  token: string,
  spreadsheetId: string,
  type: "expenses" | "income",
  sheetName: string,
  drafts: Record<string, SheetRangeDraft> | undefined,
): Promise<SheetRow[]> => {
  const fields = ["date", type === "expenses" ? "vendor" : "source", "amount", "category", "notes"];
  try {
    const columns = await Promise.all(fields.map((field) => readColumn(token, spreadsheetId, sheetName, drafts?.[field])));
    // Line the columns up by sheet row: mapped columns may start at different heights.
    const rowNumbers = [...new Set(columns.flatMap((column) => [...column.keys()]))].sort((a, b) => a - b);
    return rowNumbers
      .map((rowNumber) => columns.map((column) => column.get(rowNumber) || ""))
      .filter((cells) => cells.some(Boolean))
      .map((cells) => toSheetRow(type, cells));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown Google Sheets read error";
    throw new Error(`Could not read the "${sheetName}" tab: ${message}`);
  }
};

/** Reads every mapped row. Fails as a whole, so a half-read sheet never looks like a finished pull. */
export const readSheetForPull = async (token: string, config: GoogleSheetsSyncConfig) => {
  const { expenseMapping, incomeMapping } = config;
  const expensesReady = Boolean(expenseMapping.date && expenseMapping.vendor && expenseMapping.amount && expenseMapping.category);
  const incomeReady = Boolean(incomeMapping.date && incomeMapping.source && incomeMapping.amount && incomeMapping.category);
  const [expenses, income] = await Promise.all([
    expensesReady ? readTab(token, config.spreadsheetId, "expenses", config.expensesSheetName, config.expenseRangeDrafts) : [],
    incomeReady ? readTab(token, config.spreadsheetId, "income", config.incomeSheetName, config.incomeRangeDrafts) : [],
  ]);
  return { expenses, income, expensesReady, incomeReady };
};

/** Reads a heading cell plus the first values under it, to show what a mapping points at. */
export const previewSheetColumn = async (
  token: string,
  spreadsheetId: string,
  sheetName: string,
  startCell: string,
  endCell: string | null,
) => {
  const start = parseA1CellReference(startCell);
  if (!start) throw new Error("Enter a cell such as A1.");
  const column = start.cellRef.replace(/[0-9]+$/, "");
  const end = endCell ? `${column}${endCell.replace(/^[^0-9]+/, "")}` : start.cellRef;
  const response = await getSheetValues(token, spreadsheetId, `'${normalizeSheetName(sheetName).replace(/'/g, "''")}'!${start.cellRef}:${end}`);
  const cells = (response.values || [])
    .map((row, index) => ({ cell: `${column}${start.rowIndex + index}`, value: String(row[0] ?? "").trim() }));
  const filled = cells.slice(1).filter((entry) => entry.value);
  return { headerValue: cells[0]?.value || "", samples: filled.slice(0, 3), last: filled.length > 3 ? filled[filled.length - 1] : null };
};
