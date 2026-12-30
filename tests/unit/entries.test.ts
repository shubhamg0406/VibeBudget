import { describe, expect, it } from "vitest";
import { evaluateAmount } from "../../src/components/entries/amount";
import { buildRows, dayLabel, dayOfIndex, filterRows, groupDays, layoutDays, periodLabel, periodOf, periodRange, readListFilter, visibleSlices, writeListFilter } from "../../src/components/entries/rows";
import { automaticIds, findShop, learnShops, matchShops } from "../../src/components/entries/suggest";
import { createLedger, entriesLink } from "../../src/utils/money";
import { makeExpenseCategory, makeIncome, makeIncomeCategory, makePreferences, makeTransaction } from "../utils/fixtures";

// Invented entries.
const spend = (id: string, date: string, vendor: string, amount: number, category_name = "Groceries", more = {}) => makeTransaction({ id, date, vendor, amount, category_name, category_id: category_name, notes: "", ...more });
const transactions = [
  spend("1", "2026-06-15", "Corner Market", 71.2), spend("2", "2026-06-15", "Noodle House", 25.5, "Eating out", { notes: "With Zoë" }),
  spend("3", "2026-06-14", "Index fund", 1500, "Investments"), spend("4", "2026-06-11", "Corner Market", -12.6), spend("5", "2025-12-31", "Book Barn", 40, "Gifts", { currency: "USD" }),
];
const income = [makeIncome({ id: "1", date: "2026-06-15", source: "Example Employer", amount: 3400, notes: "" })];
const make = (list = transactions, earned = income) => buildRows(createLedger({ transactions: list, income: earned, preferences: makePreferences(),
  expenseCategories: ["Groceries", "Eating out", "Investments", "Gifts"].map((name) => makeExpenseCategory({ id: name, name })), incomeCategories: [makeIncomeCategory()] }), list, earned);
const names = (rows: ReturnType<typeof make>) => rows.map((row) => row.name);

describe("amounts", () => {
  it.each([["12.50", 12.5], ["12,50", 12.5], ["1,500", 1500], ["1,234.56", 1234.56], ["1.234,56", 1234.56], ["1,00,000", 100000], ["$ 8", 8], ["010", 10], [".5", 0.5], ["-12.6", -12.6],
    ["=100+20", 120], ["18(1.12)", 20.16], ["2*(3+4)-1", 13], ["10/4", 2.5], ["12.40+3.15", 15.55], ["84÷2", 42], ["20−4.5", 15.5], ["10/3*3", 10], ["1.005", 1.01], ["0", 0]])("reads %s", (text, value) => expect(evaluateAmount(text)).toBe(value));
  it.each(["", "=", "abc", "12..5", "1+", "(2", "5/0", "2)", "alert(1)"])("does not guess at %s", (text) => expect(evaluateAmount(text)).toBeNull());
});

describe("days", () => {
  it("come newest first, with what was spent: no investments, no income, refunds taken off", () => {
    const days = groupDays(make());
    expect(days.map((day) => [day.date, day.rows.length, day.spent, day.first])).toEqual([["2026-06-15", 3, 96.7, 0], ["2026-06-14", 1, 0, 3], ["2026-06-11", 1, -12.6, 4], ["2025-12-31", 1, 54.8, 5]]);
    expect(days[1].hasSpending).toBe(false);
  });
  it("are one group without dates when sorted by amount", () => {
    const rows = filterRows(make(), { sort: "largest" });
    expect(names(rows).slice(0, 2)).toEqual(["Example Employer", "Index fund"]);
    expect(groupDays(rows, "largest")).toMatchObject([{ date: null, first: 0 }]);
  });
  it("have a name", () => {
    expect(["2026-06-15", "2026-06-14", "2026-06-11", "2025-12-31", ""].map((date) => dayLabel(date, "2026-06-15"))).toEqual(["Today", "Yesterday", "Thursday, Jun 11", "Wednesday, Dec 31, 2025", "No date"]);
  });
  it("keep an entry with a broken date in the list", () => {
    const rows = make([...transactions, spend("9", "someday", "Mystery Shop", 5)]);
    expect(names(rows)).toContain("Mystery Shop"); expect(groupDays(rows).at(-1)?.date).toBe("");
  });
});

describe("search and filters", () => {
  it.each([["corner", ["Corner Market", "Corner Market"]], ["zoe", ["Noodle House"]], ["eating", ["Noodle House"]], ["71", ["Corner Market"]], ["$71.20", ["Corner Market"]], ["1,500", ["Index fund"]], ["25,5", ["Noodle House"]],
    ["corner 12", ["Corner Market"]], ["40", ["Book Barn"]], ["54.8", ["Book Barn"]], ["nothing", []], ["  ", ["Example Employer", "Noodle House", "Corner Market", "Index fund", "Corner Market", "Book Barn"]]])("finds %s", (q, found) => expect(names(filterRows(make(), { q }))).toEqual(found));
  it("combine", () => {
    expect(names(filterRows(make(), { flow: "spent", category: "groceries", start: "2026-06-12" }))).toEqual(["Corner Market"]);
    expect(names(filterRows(make(), { flow: "invested" }))).toEqual(["Index fund"]);
    expect(names(filterRows(make(), { min: 50, max: 100 }))).toEqual(["Corner Market", "Book Barn"]);
  });
  it("survive the address, which stays the one Home and Reports link to", () => {
    const filter = { flow: "spent" as const, category: "Food & drink", shop: "A+B", start: "2026-06-01", end: "2026-06-30" };
    expect(`/transactions${writeListFilter(filter)}`).toBe(entriesLink(filter));
    const all = { ...filter, q: "50% off", min: 0, max: 20.5, sort: "largest" as const };
    expect(readListFilter(writeListFilter(all))).toEqual(all);
    expect(writeListFilter({})).toBe(""); expect(writeListFilter(readListFilter("?min=abc&sort=odd&flow=x&start=soon"))).toBe("");
  });
  it("name their period", () => {
    const today = "2026-06-15";
    expect(periodRange("last-3-months", today)).toEqual({ start: "2026-04-01", end: "2026-06-30" });
    expect(periodOf({ start: "2026-06-01", end: "2026-06-30" }, today)).toBe("this-month");
    expect([{}, periodRange("last-month", today), periodRange("last-year", today), { start: "2026-06-02", end: "2026-06-09" }, { start: "2026-06-02" }].map(periodLabel)).toEqual(["All time", "May 2026", "2025", "Jun 2 to Jun 9, 2026", "From Jun 2, 2026"]);
  });
});

describe("a long list", () => {
  const many = Array.from({ length: 10_000 }, (_, index) => spend(String(index), new Date(Date.UTC(2020, 0, 1 + Math.floor(index / 5))).toISOString().slice(0, 10), `Shop ${index % 90}`, 1 + index % 300));
  const sizes = { head: 44, row: 68, gap: 12 };
  it("shows only the rows between two heights", () => {
    const days = groupDays(make(many, [])); const layout = layoutDays(days, sizes);
    expect(days).toHaveLength(2000); expect(layout.height).toBe(2000 * (44 + 5 * 68 + 12));
    for (const top of [0, 5_000, 396_000, layout.height - 800]) {
      const slices = visibleSlices(days, layout, sizes, top, top + 800); const count = slices.reduce((total, { from, to }) => total + to - from, 0);
      expect(count).toBeGreaterThan(5); expect(count).toBeLessThan(16);
      expect(layout.tops[slices[0].day]).toBeLessThanOrEqual(top);
    }
    expect(dayOfIndex(days, 0)).toBe(0); expect(dayOfIndex(days, 5)).toBe(1); expect(dayOfIndex(days, 9_999)).toBe(1999);
  });
  it("copes with all entries on one day, and with none", () => {
    const days = groupDays(make(many.map((item) => ({ ...item, date: "2026-01-01" })), []));
    expect(visibleSlices(days, layoutDays(days, sizes), sizes, 68_044, 68_724)).toEqual([{ day: 0, from: 1000, to: 1010 }]);
    expect(visibleSlices([], layoutDays([], sizes), sizes, 0, 800)).toEqual([]);
  });
});

describe("suggestions", () => {
  const list = [
    ...["01", "02", "03"].map((day) => spend(`g${day}`, `2026-06-${day}`, "Corner Market", 20)), spend("x", "2026-06-04", "CORNER MARKET #12", 9, "Gifts"),
    ...Array.from({ length: 9 }, (_, index) => spend(`o${index}`, `2023-02-0${index + 1}`, "Old Mill", 8)), spend("p", "2026-06-10", "Paper Moon", 5, "Gifts"), spend("q", "2026-05-10", "Paper Moon", 5, "Eating out"), spend("r", "2026-06-10", "Lost Shop", 5, "Gone"),
  ];
  const { entries } = createLedger({ transactions: list, income, expenseCategories: [], incomeCategories: [], preferences: makePreferences() });
  const shops = learnShops(entries, "expense", "2026-06-15", (key) => key !== "gone");
  it("put often and recent shops first, and one shop once", () => { expect(shops[0]).toMatchObject({ name: "CORNER MARKET #12", category: "Gifts" }); expect(shops.at(-1)?.name).toBe("Old Mill"); expect(shops).toHaveLength(4); });
  it("take the latest category, and never one that is gone", () => { expect(findShop(shops, " corner market ")?.category).toBe("Gifts"); expect(findShop(shops, "Paper Moon")?.category).toBe("Gifts"); expect(findShop(shops, "Lost Shop")?.category).toBeNull(); expect(findShop(shops, "")).toBeUndefined(); });
  it("prefer the latest category a person chose over a newer one from a bank, a scan or a repeat", () => {
    const own = [spend("1", "2026-01-01", "Paper Moon", 5, "Gifts"), spend("2", "2026-02-01", "Paper Moon", 5, "Eating out"), spend("3", "2026-03-01", "Paper Moon", 5, "Groceries", { import_source: "plaid" }), spend("4", "2026-04-01", "Paper Moon", 5, "Investments", { is_recurring_instance: true }), spend("5", "2026-04-01", "Bank Only", 5, "Gifts", { import_source: "plaid" })];
    const learned = learnShops(createLedger({ transactions: own, income: [], expenseCategories: [], incomeCategories: [], preferences: makePreferences() }).entries, "expense", "2026-06-15", () => true, automaticIds(own));
    expect(findShop(learned, "Paper Moon")?.category).toBe("Eating out"); expect(findShop(learned, "Bank Only")?.category).toBe("Gifts");
  });
  it("match the start of a name, then of a word", () => { expect(matchShops(shops, "m").map((shop) => shop.name)).toEqual(["CORNER MARKET #12", "Paper Moon", "Old Mill"]); expect(matchShops(shops, "old mill")).toEqual([]); });
  it("keep income apart", () => expect(learnShops(entries, "income", "2026-06-15", () => true).map((shop) => shop.name)).toEqual(["Example Employer"]));
});
