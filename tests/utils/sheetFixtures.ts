import type { SheetCell, SheetTab, SheetTable, SheetWorkbook } from "../../src/sheets/types";

/** Every name and amount here is invented. The repository is public: never paste rows from a real sheet. */

type Raw = string | number | null | undefined | { day: string };
export const day = (value: string) => ({ day: value });
const cell = (raw: Raw): SheetCell => raw === null || raw === undefined || raw === "" ? { value: null, text: "" }
  : typeof raw === "object" ? { value: 1, text: raw.day, date: raw.day } : { value: raw, text: String(raw) };

export const tab = (title: string, rows: Raw[][], options: { hidden?: boolean; tables?: SheetTable[]; dropdowns?: Record<number, string[]> } = {}): SheetTab =>
  ({ id: title, title, hidden: Boolean(options.hidden), tables: options.tables || [], dropdowns: options.dropdowns, rows: rows.map((row) => row.map(cell)) });
export const book = (tabs: SheetTab[], title = "Example budget", locale?: string): SheetWorkbook => ({ id: "sheet-1", title, locale, tabs });


/** Tables that start in column B at row 7, a decoy heading in row 1, and one Budget tab with two lists. */
export const ownersLayout = (options: { withTables?: boolean; expenses?: Raw[][]; income?: Raw[][] } = {}) => {
  const { withTables = true } = options;
  const expenses = options.expenses || [
    [null, day("2024-04-01"), "Corner Shop", 42.1, "Groceries ", ""], [null, day("2024-04-01"), "Bean Bar", 4.5, "Coffee", "with a friend"],
    [null, day("2024-04-01"), "Bean Bar", 4.5, "Coffee", "with a friend"], [null, day("2024-04-02"), "Corner Shop", -12, "Groceries", "returned"],
    [null, day("2024-04-03"), "Free Sample Store", 0, "Groceries", ""], [null, day("2024-04-05"), "Fund Co", 200, "Index fund", ""],
  ];
  const income = options.income || [[null, day("2024-04-15"), "Acme Co", 2100, "Salary", ""], [null, day("2024-04-20"), "Neighbour", 60, "Garden jobs", "hedge"]];
  const table = (name: string): SheetTable[] => withTables ? [{ name, firstRow: 6, lastRow: 4999, firstColumn: 1, lastColumn: 5 }] : [];
  // The table runs on: unused rows keep a formula that shows 0.
  const unused: Raw[][] = Array.from({ length: 40 }, () => [null, null, null, 0, null, null]);
  return book([
    tab("Dashboard", [["Spending overview"], [], ["Date", "Store", "Amount", "Category"], [day("2024-04-05"), "Fund Co", 200, "Index fund"], [], ["Category", "Budget", "Actual"], ["Groceries", 999, 30]]),
    tab("Expenses", [
      ["Date", "Store/Vendor", "$ Amount", "Expense Category", "Notes", "id", "created_at", "created_by", "payment_method"],
      [null, "My expenses"], [], [null, "Example:"], [null, day("2024-01-01"), "Sample Store", 10, "Groceries", "a note"], [],
      [null, "Date", "Store / Vendor", "$ Amount", "Expense Category", "Notes (Optional)"], ...expenses, ...unused,
    ], { tables: table("Expenses"), dropdowns: { 4: ["Groceries", "Coffee", "Index fund", "Travel"] } }),
    tab("Income", [
      [null, "My income"], [], [], [null, "Example:"], [null, day("2024-01-01"), "Sample Employer", 1000, "Salary", ""], [],
      [null, "Date", "Source", "$ Amount", "Income Category", "Notes (Optional)"], ...income, ...unused,
    ], { tables: table("Income") }),
    tab("Budget", [
      [null, "Monthly plan"], [],
      [null, "Expense categories"], [null, "Category", "Type", "Budget / mo", "Avg / mo", "Notes"],
      [null, "Groceries", "Spending", 400, 380, ""], [null, "Coffee ", "Spending", 40, 35, ""], [], [null, "Travel", "Spending", 150, 0, "one trip"],
      [null, "Index fund", "Investment", 200, 200, ""], [null, "Total", "", 790, 615, ""], [],
      [null, "Income sources"], [null, "Source", "Target / mo", "Avg / mo", "Notes"],
      [null, "Salary", 2100, 2100, ""], [null, "Garden jobs", null, 60, ""], [null, "Interest"], [null, "Total income", 2100, 2160, ""], [],
      [null, "Plan vs actual"], [null, "Item", "Plan", "Actual", "Difference"], [null, "Planned spending", 590, 415, 175], [null, "Investments", 200, 200, 0], [null, "Net", 1310, 1545, 235],
    ]),
    tab("calc", [["Date", "Store", "Amount"], [day("2024-04-01"), "Hidden Shop", 9999]], { hidden: true }),
  ]);
};

/** One list with a Type column, dates as text with the day first. */
export const combinedWithType = () => book([tab("Transactions", [
  ["Date", "Type", "Description", "Category", "Amount", "Account"],
  ["13/02/2025", "Expense", "Rail pass", "Transport", "£85.00", "Main"], ["04/02/2025", "Income", "Acme Co", "Salary", "£1,900.00", "Main"],
  ["05/02/2025", "Expense", "Rail pass", "Transport", "£12.50", "Card"], ["06/02/2025", "Transfer", "To savings", "", "£300.00", "Main"],
])]);

/** A bank-style list where spending is negative. */
export const signedAmounts = () => book([tab("Sheet1", [
  ["Posted Date", "Payee", "Amount", "Balance"],
  ["2025-03-01", "Corner Shop", "-25.40", "974.60"], ["2025-03-02", "Acme Co", "2,000.00", "2,974.60"], ["2025-03-03", "Bean Bar", "(4.25)", "2,970.35"], ["2025-03-04", "Power Co", "-90.00", "2,880.35"],
])]);

export const debitAndCredit = () => book([tab("Account", [
  ["Example Bank"], ["Transaction Date", "Posting Date", "Description", "Debit", "Credit", "Balance"],
  ["Mar 3, 2025", "Mar 4, 2025", "Corner Shop", 31.2, "", 968.8], ["Mar 5, 2025", "Mar 5, 2025", "Acme Co", "", 1500, 2468.8], ["Mar 6, 2025", "", "Power Co", 88, "", 2380.8], ["", "", "Total", 119.2, 1500, ""],
])]);

/** Google's own monthly budget template: two lists next to each other and a summary with planned amounts. */
export const sideBySide = () => book([
  tab("Summary", [
    ["Monthly Budget"], [], ["Expenses", "", "", "", "", "Income"], ["", "Planned", "Actual", "Diff.", "", "", "Planned", "Actual", "Diff."],
    ["Totals", 650, 62, 588, "", "Totals", 1450, 1450, 0], ["Food", 300, 50, 250, "", "Paycheck", 1450, 1450, 0], ["Transportation", 350, 12, 338, "", "Bonus", 0, 0, 0],
  ]),
  tab("Transactions", [
    ["Expenses", "", "", "", "", "Income"], ["Date", "Amount", "Description", "Category", "", "Date", "Amount", "Description", "Category"],
    [day("2025-05-01"), 50, "Corner Shop", "Food", "", day("2025-05-02"), 1450, "Acme Co", "Paycheck"], [day("2025-05-03"), 12, "City Bus", "Transportation"],
  ]),
]);

/** What was spent per category and month, with income on top, and nothing else. */
export const spentByMonth = () => book([tab("2025", [
  ["Category", "Jan", "Feb", "Mar", "Total"], ["Income"], ["Salary", 2000, 2000, 2100, 6100], ["Total income", 2000, 2000, 2100, 6100], [], ["Expenses"],
  ["Rent", 900, 900, 900, 2700], ["Groceries", 310.5, 0, 295, 605.5], ["Total expenses", 1210.5, 900, 1195, 3305.5], ["Net", 789.5, 1100, 905, 2794.5],
])]);

/** A plan per category and month next to a normal list of expenses. */
export const planByMonth = () => book([
  tab("Budget 2025", [["Expenses", "Jan 2025", "Feb 2025", "Mar 2025", "Apr 2025"], ["Rent", 900, 900, 950, 950], ["Groceries", 300, 320, 340, 360], ["Total", 1200, 1220, 1290, 1310]]),
  tab("Spending", [["When", "Where", "How much", "Bucket"], ["2025-01-02", "Corner Shop", 20, "groceries"], ["2025-01-03", "Maple Homes", 900, "Rent"]]),
]);

/** Months stacked in one tab, each with its own heading, and European numbers. */
export const stackedMonths = () => book([tab("Ausgaben / Expenses", [
  ["January 2025"], ["Date", "Shop", "Cost", "Category"], ["03.01.2025", "Corner Shop", "1.012,50 €", "Home"], ["17.01.2025", "Bean Bar", "3,80 €", "Coffee"], ["", "Total", "1.016,30 €", ""], [],
  ["February 2025"], ["Date", "Shop", "Cost", "Category"], ["02.02.2025", "Bean Bar", "4,10 €", "Coffee"],
])]);

export const withoutHeadings = () => book([tab("export", [["2025-06-01", "Corner Shop", "12.30", "Food"], ["2025-06-02", "Bean Bar", "4.00", "Coffee"], ["2025-06-02", "Bean Bar", "4.00", "Coffee"], ["2025-06-05", "City Bus", "3.10", "Travel"]])]);

export const twoAmountColumns = () => book([tab("Expenses", [["Date", "Shop", "Till", "Card"], ["2025-06-01", "Corner Shop", 12, 13], ["2025-06-02", "Bean Bar", 4, 5], ["2025-06-03", "City Bus", 3, 3]])]);

export const twoCategoryLists = () => book([tab("Categories", [["Expense categories", "Income categories"], ["Food", "Salary"], ["Rent", "Gifts"], ["Travel", ""]])]);

