import type { ExpenseCategory, Income, IncomeCategory, Transaction } from "../types";
import { getTodayStr } from "./dateUtils";

export type ExportList = "transactions" | "income" | "expenseCategories" | "incomeCategories";
export interface ExportData { transactions: Transaction[]; income: Income[]; expenseCategories: ExpenseCategory[]; incomeCategories: IncomeCategory[]; baseCurrency: string }

type Cells = Array<Array<string | number>>;

const escapeCsv = (value: string | number) => {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};
export const toCsv = (rows: Cells) => rows.map((row) => row.map(escapeCsv).join(",")).join("\n");

export const EXPORT_LISTS: Array<{ id: ExportList; label: string; tab: string; file: string }> = [
  { id: "transactions", label: "Expenses", tab: "Expenses", file: "expenses.csv" },
  { id: "income", label: "Income", tab: "Income", file: "income.csv" },
  { id: "expenseCategories", label: "Expense categories and targets", tab: "Expense Categories", file: "expense_categories.csv" },
  { id: "incomeCategories", label: "Income categories and targets", tab: "Income Categories", file: "income_categories.csv" },
];

export const listRows = (list: ExportList, data: ExportData): Cells => {
  if (list === "transactions") return [["Date", "Vendor", "Amount", "Category", "Notes"], ...data.transactions.map((item) => [item.date, item.vendor, item.amount, item.category_name || "", item.notes || ""])];
  if (list === "income") return [["Date", "Source", "Amount", "Category", "Notes"], ...data.income.map((item) => [item.date, item.source, item.amount, item.category || "", item.notes || ""])];
  return [["Name", "Monthly Target"], ...data[list].map((item) => [item.name, item.target_amount])];
};

export const download = (filename: string, blob: Blob) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url; link.download = filename; document.body.appendChild(link); link.click(); link.remove();
  URL.revokeObjectURL(url);
};

export const buildCsvZip = async (lists: ExportList[], data: ExportData) => {
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();
  for (const list of EXPORT_LISTS) if (lists.includes(list.id)) zip.file(list.file, toCsv(listRows(list.id, data)));
  return zip.generateAsync({ type: "blob" });
};

const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
export const buildExcel = async (lists: ExportList[], data: ExportData, withSummary: boolean) => {
  const XLSX = await import("xlsx");
  const book = XLSX.utils.book_new();
  for (const list of EXPORT_LISTS) if (lists.includes(list.id)) XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(listRows(list.id, data)), list.tab);
  if (withSummary) XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
    ["Exported At", new Date().toISOString()], ["Base Currency", data.baseCurrency], ...EXPORT_LISTS.map((list) => [list.tab, data[list.id].length]),
  ]), "Metadata");
  return new Blob([XLSX.write(book, { bookType: "xlsx", type: "array" }) as ArrayBuffer], { type: XLSX_TYPE });
};

const SAMPLE_ROWS: Record<ExportList, Cells> = {
  transactions: [["Date", "Vendor", "Amount", "Category", "Notes"], ["2026-05-01", "Corner Market", 89.54, "Groceries", "Weekly groceries"], ["2026-05-03", "Fuel Stop", 62.1, "Car fuel", ""], ["2026-05-04", "Power Company", 118.9, "Utilities", "Monthly bill"]],
  income: [["Date", "Source", "Amount", "Category", "Notes"], ["2026-05-01", "Employer", 3200, "Salary", ""], ["2026-05-05", "Client", 750, "Freelance", "Website"]],
  expenseCategories: [["Name", "Monthly Target"], ["Groceries", 500], ["Utilities", 180], ["Entertainment", 120]],
  incomeCategories: [["Name", "Monthly Target"], ["Salary", 3200], ["Freelance", 500]],
};
export const buildSampleExcel = async () => {
  const XLSX = await import("xlsx");
  const book = XLSX.utils.book_new();
  for (const list of EXPORT_LISTS) XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(SAMPLE_ROWS[list.id]), list.tab);
  return new Blob([XLSX.write(book, { bookType: "xlsx", type: "array" }) as ArrayBuffer], { type: XLSX_TYPE });
};
export const buildSampleCsv = (list: ExportList) => new Blob([toCsv(SAMPLE_ROWS[list])], { type: "text/csv;charset=utf-8;" });

export const datedName = (name: string, extension: string) => `vibebudget-${name}-${getTodayStr()}.${extension}`;

// The last time a full copy was saved on this device, shown on the backup row and before clearing data.
const LAST_BACKUP_KEY = "vibebudget_last_backup_at";
export const lastBackupAt = () => { try { return localStorage.getItem(LAST_BACKUP_KEY); } catch { return null; } };
export const rememberBackup = () => { try { localStorage.setItem(LAST_BACKUP_KEY, new Date().toISOString()); } catch { /* only a reminder */ } };
