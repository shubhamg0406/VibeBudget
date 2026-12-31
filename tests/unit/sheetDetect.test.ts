import { describe, expect, it } from "vitest";
import { readWorkbook } from "../../src/sheets/detect";
import type { SheetReading } from "../../src/sheets/types";
import { dateOrder, readAmount, readDate } from "../../src/tables/values";
import { book, combinedWithType, day, debitAndCredit, ownersLayout, planByMonth, sideBySide, signedAmounts, spentByMonth, stackedMonths, tab, twoAmountColumns, twoCategoryLists, withoutHeadings } from "../utils/sheetFixtures";

const rows = (reading: SheetReading, kind: "expense" | "income") => reading.entries.filter((entry) => entry.kind === kind).map((entry) => [entry.date, entry.name, entry.amount, entry.category]);
const targets = (reading: SheetReading, kind: "expense" | "income") => Object.fromEntries(reading.categories.filter((category) => category.kind === kind).map((category) => [category.name, category.target]));
const text = (value: string) => ({ value, text: value });

describe.each([["with table definitions", true], ["from a shared link, without them", false]])("the owner's layout, %s", (_, withTables) => {
  const reading = readWorkbook(ownersLayout({ withTables }));
  it("reads the real tables and not the heading left in row 1, the example or the dashboard", () => {
    expect(rows(reading, "expense")).toEqual([
      ["2024-04-01", "Corner Shop", 42.1, "Groceries"], ["2024-04-01", "Bean Bar", 4.5, "Coffee"], ["2024-04-01", "Bean Bar", 4.5, "Coffee"],
      ["2024-04-02", "Corner Shop", -12, "Groceries"], ["2024-04-03", "Free Sample Store", 0, "Groceries"], ["2024-04-05", "Fund Co", 200, "Index fund"],
    ]);
    expect(rows(reading, "income")).toEqual([["2024-04-15", "Acme Co", 2100, "Salary"], ["2024-04-20", "Neighbour", 60, "Garden jobs"]]);
    expect(reading.lists.map((list) => [list.tabTitle, list.headerRow, list.columns])).toEqual([
      ["Expenses", 6, { date: 1, name: 2, amount: 3, category: 4, notes: 5 }], ["Income", 6, { date: 1, name: 2, amount: 3, category: 4, notes: 5 }],
    ]);
  });
  it("reads both category lists and no totals, titles or plan-versus-actual rows", () => {
    expect(targets(reading, "expense")).toEqual({ Groceries: 400, Coffee: 40, Travel: 150, "Index fund": 200 });
    expect(targets(reading, "income")).toEqual({ Salary: 2100, "Garden jobs": null, Interest: null });
    expect(reading.skipped).toEqual([]);
  });
});

describe("other people's formats", () => {
  it("reads what counts as invested from the Type column of the budget", () => {
    const groups = Object.fromEntries(readWorkbook(ownersLayout()).categories.map((item) => [item.name, item.group]));
    expect(groups).toMatchObject({ Groceries: "spending", Travel: "spending", "Index fund": "invested" });
  });

  it("one list with a type column", () => {
    const reading = readWorkbook(combinedWithType());
    expect(rows(reading, "expense")).toEqual([["2025-02-13", "Rail pass", 85, "Transport"], ["2025-02-05", "Rail pass", 12.5, "Transport"]]);
    expect(rows(reading, "income")).toEqual([["2025-02-04", "Acme Co", 1900, "Salary"]]);
    expect(reading.skipped).toMatchObject([{ reason: "Transfer between accounts", count: 1 }]);
  });
  it("signed amounts", () => {
    const reading = readWorkbook(signedAmounts());
    expect(rows(reading, "expense")).toEqual([["2025-03-01", "Corner Shop", 25.4, ""], ["2025-03-03", "Bean Bar", 4.25, ""], ["2025-03-04", "Power Co", 90, ""]]);
    expect(rows(reading, "income")).toEqual([["2025-03-02", "Acme Co", 2000, ""]]);
  });
  it("debit and credit columns", () => {
    const reading = readWorkbook(debitAndCredit());
    expect(rows(reading, "expense")).toEqual([["2025-03-03", "Corner Shop", 31.2, ""], ["2025-03-06", "Power Co", 88, ""]]);
    expect(rows(reading, "income")).toEqual([["2025-03-05", "Acme Co", 1500, ""]]);
  });
  it("two lists side by side with a planned summary", () => {
    const reading = readWorkbook(sideBySide());
    expect(rows(reading, "expense")).toEqual([["2025-05-01", "Corner Shop", 50, "Food"], ["2025-05-03", "City Bus", 12, "Transportation"]]);
    expect(rows(reading, "income")).toEqual([["2025-05-02", "Acme Co", 1450, "Paycheck"]]);
    expect(targets(reading, "expense")).toEqual({ Food: 300, Transportation: 350 });
    expect(targets(reading, "income")).toEqual({ Paycheck: 1450, Bonus: 0 });
  });
  it("amounts spent per category and month", () => {
    const reading = readWorkbook(spentByMonth());
    expect(rows(reading, "income")).toEqual([["2025-01-01", "Salary", 2000, "Salary"], ["2025-02-01", "Salary", 2000, "Salary"], ["2025-03-01", "Salary", 2100, "Salary"]]);
    expect(rows(reading, "expense")).toHaveLength(5);
    expect(reading.categories.map((category) => category.name).sort()).toEqual(["Groceries", "Rent", "Salary"]);
  });
  it("the same grid with months down the side", () => {
    const reading = readWorkbook(book([tab("Spending 2025", [["Month", "Rent", "Groceries", "Total"], ["January", 900, 310, 1210], ["February", 900, 280, 1180], ["March", 900, 300, 1200]])]));
    expect(rows(reading, "expense")).toContainEqual(["2025-02-01", "Groceries", 280, "Groceries"]);
    expect(reading.entries).toHaveLength(6);
  });
  it("a plan per month gives targets for the current month, not entries", () => {
    const reading = readWorkbook(planByMonth(), {}, new Date(2025, 2, 10));
    expect(targets(reading, "expense")).toEqual({ Rent: 950, Groceries: 340 });
    expect(rows(reading, "expense")).toEqual([["2025-01-02", "Corner Shop", 20, "Groceries"], ["2025-01-03", "Maple Homes", 900, "Rent"]]);
  });
  it("months stacked in one tab, with decimal commas", () => {
    expect(rows(readWorkbook(stackedMonths()), "expense")).toEqual([["2025-01-03", "Corner Shop", 1012.5, "Home"], ["2025-01-17", "Bean Bar", 3.8, "Coffee"], ["2025-02-02", "Bean Bar", 4.1, "Coffee"]]);
  });
  it("a list without headings", () => {
    const reading = readWorkbook(withoutHeadings());
    expect(rows(reading, "expense")).toHaveLength(4);
    expect(reading.categories.map((category) => category.name).sort()).toEqual(["Coffee", "Food", "Travel"]);
  });
  it("plain lists of category names", () => {
    const reading = readWorkbook(twoCategoryLists());
    expect(targets(reading, "expense")).toEqual({ Food: null, Rent: null, Travel: null });
    expect(targets(reading, "income")).toEqual({ Salary: null, Gifts: null });
  });
  it("group names inside a budget are not categories, and yearly budgets are split over 12 months", () => {
    const reading = readWorkbook(book([tab("My budget", [["Category", "Annual budget"], ["Housing"], ["Rent", 12000], ["Power", 600], [], ["Fun"], ["Films", 120], ["Grand total", 12720]])]));
    expect(targets(reading, "expense")).toEqual({ Rent: 1000, Power: 50, Films: 10 });
  });
});

describe("when something is unclear", () => {
  it("asks which column holds the amount, and uses the answer", () => {
    const sheet = twoAmountColumns(); const first = readWorkbook(sheet);
    expect(first.lists).toMatchObject([{ needsHelp: ["amount"] }]);
    const answered = readWorkbook(sheet, { [first.lists[0].id]: { columns: { amount: 3 } } });
    expect(answered.lists[0].needsHelp).toBeUndefined();
    expect(answered.entries.map((entry) => entry.amount)).toEqual([13, 5, 3]);
  });
  it("asks about 3/4 when no date settles the order, unless the sheet's locale does", () => {
    const sheet = (locale?: string) => book([tab("Expenses", [["Date", "Shop", "Amount"], ["3/4/2025", "Corner Shop", 5]])], "x", locale);
    const asked = readWorkbook(sheet());
    expect(asked.lists[0].unclearDate).toBe("3/4/2025");
    expect(readWorkbook(sheet(), { [asked.lists[0].id]: { dayFirst: true } }).entries[0].date).toBe("2025-04-03");
    expect(readWorkbook(sheet("en_GB")).entries[0].date).toBe("2025-04-03");
    expect(readWorkbook(sheet("en_US")).entries[0].date).toBe("2025-03-04");
  });
  it("lets a list be switched to income or left out", () => {
    const sheet = book([tab("Data", [["Date", "Name", "Amount"], ["2025-01-02", "Acme Co", 5]])]); const { id } = readWorkbook(sheet).lists[0];
    expect(readWorkbook(sheet, { [id]: { kind: "income" } }).entries[0].kind).toBe("income");
    expect(readWorkbook(sheet, { [id]: { kind: "ignore" } })).toMatchObject({ entries: [], lists: [{ id }] });
  });
  it("counts rows it could not use and says why", () => {
    const reading = readWorkbook(book([tab("Expenses", [["Date", "Shop", "Amount"], ["2025-01-02", "Corner Shop", 5], ["", "Bean Bar", 3], ["2025-01-04", "City Bus", ""], ["soon", "Power Co", 9]])]));
    expect(reading.entries).toHaveLength(1);
    expect(reading.skipped.map((item) => [item.reason, item.count]).sort()).toEqual([["No amount", 1], ["No date", 1], ["The date could not be read", 1]]);
    expect(reading.skipped.find((item) => item.reason === "No date")!.examples).toEqual(["Expenses, row 3: Bean Bar, 3"]);
  });
  it("leaves out a tab that repeats another", () => {
    const list = [["Date", "Shop", "Amount"], ["2025-01-02", "A", 5], ["2025-01-03", "B", 6], ["2025-01-04", "C", 7]];
    const reading = readWorkbook(book([tab("Expenses", [...list, ["2025-01-05", "D", 8]]), tab("Copy of Expenses", list)]));
    expect(reading.entries).toHaveLength(4);
    expect(reading.notes).toEqual(["The Copy of Expenses tab repeats rows from Expenses, so it was left out."]);
  });
  it("finds nothing in a sheet that is not a budget", () => {
    const reading = readWorkbook(book([tab("Guests", [["Name", "Table"], ["Ana", 3], ["Bo", 4]]), tab("Empty", [])]));
    expect(reading).toMatchObject({ entries: [], categories: [], lists: [] });
  });
  it("keeps up with 5,000 rows", () => {
    const list = Array.from({ length: 5000 }, (_, index) => [null, day(`2024-0${1 + index % 9}-1${index % 9}`), `Shop ${index}`, index / 7, "Food", ""]);
    const started = performance.now();
    expect(readWorkbook(ownersLayout({ expenses: list })).entries.length).toBeGreaterThan(4900);
    expect(performance.now() - started).toBeLessThan(3000);
  });
});

describe("single values", () => {
  it.each([["$1,234.56", 1234.56], ["(12.00)", -12], ["-$5", -5], ["−5.10", -5.1], ["1.234,56 €", 1234.56], ["12,5", 12.5], ["1,234", 1234], ["CA$ 5", 5], ["5 CAD", 5], ["12.00 DR", -12], ["12.00 CR", 12], ["20-", -20]])("reads %s", (raw, amount) => expect(readAmount(text(raw))).toBe(amount));
  it.each(["#REF!", "n/a", "12 eggs", "2025-01-02", "", "Shop 5"])("does not take %s for an amount", (raw) => expect(readAmount(text(raw))).toBeNull());
  it.each([["1 Apr 2024", "2024-04-01"], ["1-Apr-24", "2024-04-01"], ["April 1st, 2024", "2024-04-01"], ["Mon, 1 Apr 2024", "2024-04-01"], ["2024/4/1", "2024-04-01"], ["13/02/2025", "2025-02-13"], ["2/13/2025", "2025-02-13"], ["2025-02-13T10:00:00", "2025-02-13"]])("reads the date %s", (raw, date) => expect(readDate(text(raw), { dayFirst: false })).toBe(date));
  it.each(["31/02/2025", "Total", "12.50", "2025"])("does not take %s for a date", (raw) => expect(readDate(text(raw), { dayFirst: false })).toBe(""));
  it("reads unformatted day numbers only where a date is expected", () => {
    expect(readDate({ value: 45383, text: "45383" }, { dayFirst: false }, true)).toBe("2024-04-01");
    expect(readDate({ value: 45383, text: "45383" }, { dayFirst: false })).toBe("");
  });
  it("knows when a date can be read two ways", () => { expect(dateOrder("3/4/2025")).toBe("either"); expect(dateOrder("4/4/2025")).toBe(""); });
});
