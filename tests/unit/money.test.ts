import { describe, expect, it } from "vitest";
import type { Income, Preferences, RecurringRule, Transaction } from "../../src/types";
import { suggestKind, renameKind, kindOf } from "../../src/utils/categoryKinds";
import {
  addTotals, baselinesFor, byMonth, compareCategories, createLedger, dueThisMonth, cutBarsAt, entriesLink, findPatterns, forecastMonth, formatMoney, lastMonths, matchesFilter, monthRange,
  needsAttention, readFilter, sameDaysOf, savingsRate, spendingByDay, stillToSpend, suggestBudgets, totalsIn, usualSpending, yearByMonth,
} from "../../src/utils/money";
import { partBudgets } from "../utils/partBudgets";

const CATEGORIES = [["Rent", 1500], ["Groceries", 600], ["Eating out", 200], ["Travel", 0], ["Index fund", 500]] as const;
type Row = [date: string, name: string, amount: number, category?: string, currency?: string];
const rule = (values: Partial<RecurringRule>): RecurringRule => ({ id: "r", uid: "u", type: "expense", amount: 1, day_of_month: 1, frequency: "monthly", start_date: "2026-01-01", last_generated_month: "", is_active: true, created_at: "", updated_at: "", ...values });
const book = (spent: Row[], made: Row[] = [], { preferences = {}, targets = true, rules = [] }: { preferences?: Partial<Preferences>; targets?: boolean; rules?: RecurringRule[] } = {}) => createLedger({
  transactions: spent.map(([date, vendor, amount, category = "Groceries", currency], index): Transaction => ({ id: `t${index}`, date, vendor, amount, currency, category_id: "", category_name: category, notes: "" })),
  income: made.map(([date, source, amount, category = "Salary", currency], index): Income => ({ id: `i${index}`, date, source, amount, currency, category_id: "", category, notes: "" })),
  expenseCategories: CATEGORIES.map(([name, target]) => ({ id: `c-${name}`, name, target_amount: targets ? target : 0 })), incomeCategories: [{ id: "s", name: "Salary", target_amount: 4000 }],
  preferences: { baseCurrency: "CAD", exchangeRates: [{ currency: "USD", rateToBase: 1.37 }], ...preferences }, recurringRules: rules,
});
/** Rent on the 1st, groceries four times, a fund and a salary, for each month. */
const month = (key: string): Row[] => {
  // Amounts differ from month to month, and always come to 550.
  const step = Number(key.slice(5)) - 9;
  return [[`${key}-01`, "Landlord", 1500, "Rent"], [`${key}-04`, "Market 12", 140 + 5 * step], [`${key}-11`, "Market 7", 130 - 6 * step], [`${key}-18`, "Market 12", 155 + 7 * step], [`${key}-25`, "Market 3", 125 - 6 * step], [`${key}-05`, "Broker", 500, "Index fund"]];
};
const PAST = ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11"];
const pay = (keys: string[], day = "15"): Row[] => keys.map((key) => [`${key}-${day}`, "Employer", 4000]);

describe("the equation", () => {
  it("keeps invested money out of spending, and always adds up", () => {
    const ledger = book([["2026-12-01", "Landlord", 1500, "Rent"], ["2026-12-05", "Broker", 500, "Index fund"], ["2026-12-31", "Market", 99.99]], [["2026-12-15", "Employer", 4000]]);
    expect(totalsIn(ledger, monthRange("2026-12"))).toEqual({ made: 4000, spent: 1599.99, invested: 500, leftOver: 1900.01 });
    expect(savingsRate(totalsIn(ledger, monthRange("2026-12")))).toBeCloseTo(60, 1);
  });

  it("takes a refund off spending and a withdrawal off invested", () => {
    const ledger = book([["2026-12-01", "Shop", 80], ["2026-12-02", "Shop", -100], ["2026-12-03", "Broker", -50, "Index fund"]]);
    expect(totalsIn(ledger, monthRange("2026-12"))).toEqual({ made: 0, spent: -20, invested: -50, leftOver: 70 });
  });

  it("has no savings rate without income", () => {
    const ledger = book([["2026-12-01", "Shop", 80]]);
    expect(totalsIn(ledger, monthRange("2026-12")).leftOver).toBe(-80); expect(savingsRate(totalsIn(ledger, monthRange("2026-12")))).toBeNull();
  });

  it("changes other currencies to the main one, to the cent", () => {
    const rows: Row[] = Array.from({ length: 7 }, (_, index) => [`2026-0${index + 1}-10`, "Shop", 3.33, "Groceries", "USD"]);
    const ledger = book(rows); const { rows: months, total } = yearByMonth(ledger, 2026, "2026-07-20");
    expect(months[0].spent).toBe(4.56); expect(total.spent).toBe(31.92); expect(totalsIn(ledger, { start: "2026-01-01", end: "2026-12-31" })).toEqual(total);
  });

  it("follows a choice made in the app before the name", () => {
    const ledger = book([["2026-12-05", "Broker", 500, "Index fund"], ["2026-12-06", "Hotel", 300, "Travel"]], [], { preferences: { categoryKinds: { "index fund": { kind: "spending", by: "app" }, travel: { kind: "invested", by: "app" } } } });
    expect(totalsIn(ledger, monthRange("2026-12"))).toMatchObject({ spent: 500, invested: 300 });
  });

  it("works with an empty app", () => {
    const ledger = createLedger({ transactions: [], income: [], expenseCategories: [], incomeCategories: [] });
    expect(totalsIn(ledger, monthRange("2026-12"))).toEqual({ made: 0, spent: 0, invested: 0, leftOver: 0 });
    expect(stillToSpend(ledger, "2026-12-05")).toBeNull(); expect(needsAttention(ledger, "2026-12-05")).toEqual([]); expect(dueThisMonth(ledger, "2026-12-05")).toEqual([]);
    expect(forecastMonth(ledger, "2026-12-05")).toMatchObject({ known: false, fullMonths: 0 }); expect(yearByMonth(ledger, 2026, "2026-12-05").rows).toHaveLength(12);
    expect(compareCategories(ledger, monthRange("2026-12"), "spent", [])).toEqual([]);
  });

  it("adds up over a year, month by month", () => {
    const ledger = book(PAST.flatMap(month), pay(PAST)); const { rows, total } = yearByMonth(ledger, 2026, "2026-12-03");
    expect(rows).toHaveLength(12); expect(total).toEqual(totalsIn(ledger, { start: "2026-01-01", end: "2026-12-31" })); expect(addTotals(byMonth(ledger, PAST))).toEqual(total);
    expect(total.leftOver).toBeCloseTo(total.made - total.spent - total.invested, 2);
    expect(yearByMonth(ledger, 2026, "2026-08-03").rows).toHaveLength(11); expect(yearByMonth(ledger, 2025, "2026-08-03").rows).toHaveLength(12);
  });
});

describe("the forecast", () => {
  const history = PAST.flatMap(month);
  const groceries = 550;

  it("counts a rent on day one once, not thirty times", () => {
    const { expected, due, everyday, soFar } = forecastMonth(book([...history, ["2026-12-01", "Landlord", 1500, "Rent"]], pay(PAST)), "2026-12-01");
    expect(soFar.spent).toBe(1500); expect(due.map((item) => [item.name, item.date, item.amount])).toEqual([["Broker", "2026-12-05", 500], ["Employer", "2026-12-15", 4000]]);
    expect(everyday).toBeCloseTo(groceries * 30 / 31, 2); expect(expected.spent).toBeCloseTo(1500 + groceries * 30 / 31, 2);
    expect(expected).toMatchObject({ made: 4000, invested: 500 }); expect(expected.leftOver).toBeCloseTo(4000 - 500 - expected.spent, 2);
  });

  it("adds a bill that has not come yet, on day 5 and still when it is late", () => {
    const { due, expected } = forecastMonth(book([...history, ["2026-12-04", "Market 12", 140]], pay(PAST)), "2026-12-05");
    expect(due[0]).toMatchObject({ name: "Landlord", date: "2026-12-01" }); expect(expected.spent).toBeCloseTo(140 + 1500 + groceries * 26 / 31, 2);
  });

  it("is what was spent on the last day", () => {
    const ledger = book([...history, ...month("2026-12")], pay([...PAST, "2026-12"]));
    expect(forecastMonth(ledger, "2026-12-31")).toMatchObject({ due: [], everyday: 0, expected: totalsIn(ledger, monthRange("2026-12")) });
    expect(forecastMonth(ledger, "2026-12-30").everyday).toBeCloseTo(groceries / 31, 2);
  });

  it("knows February", () => {
    const past = ["2025-11", "2025-12", "2026-01"]; const ledger = book([...past.flatMap(month), ...past.map((key): Row => [`${key}-${key === "2025-11" ? 30 : 31}`, "Gym", 40, "Travel"])]);
    const { due, everyday } = forecastMonth(ledger, "2026-02-14");
    expect(due.find((item) => item.name === "Gym")).toMatchObject({ date: "2026-02-28", amount: 40 }); expect(everyday).toBeCloseTo(550 * 14 / 28, 2);
    expect(sameDaysOf("2026-01", "2026-02-28")).toEqual({ start: "2026-01-01", end: "2026-01-31" }); expect(sameDaysOf("2026-02", "2026-03-30").end).toBe("2026-02-28"); expect(sameDaysOf("2026-01", "2026-02-27").end).toBe("2026-01-27");
  });

  it("leaves one-off purchases out of the usual amount", () => {
    const usual = forecastMonth(book(history), "2026-12-01").everyday;
    expect(forecastMonth(book([...history, ["2026-10-09", "Airline", 2400, "Travel"], ["2026-11-09", "Dentist", 900, "Travel"], ["2026-09-09", "Garage", 700, "Travel"]]), "2026-12-01").everyday).toBe(usual);
  });

  it("says nothing with less than two full months, and does not count a first month that began late", () => {
    expect(forecastMonth(book(month("2026-11")), "2026-12-05")).toMatchObject({ known: false, fullMonths: 1 });
    expect(forecastMonth(book([["2026-10-20", "Market", 50], ...month("2026-11")]), "2026-12-05")).toMatchObject({ known: false, fullMonths: 1 });
    expect(forecastMonth(book([...month("2026-10"), ...month("2026-11")]), "2026-12-05").known).toBe(true);
  });

  it("does not expect a salary again that came on the last day of the month before", () => {
    // Usually on the 1st, and once a day early.
    const early = book(history, [["2026-09-01", "Employer", 4000], ["2026-10-01", "Employer", 4000], ["2026-11-01", "Employer", 4000], ["2026-11-30", "Employer", 4000]]);
    expect(dueThisMonth(early, "2026-12-03").filter((item) => item.flow === "made")).toEqual([]); expect(totalsIn(early, monthRange("2026-12")).made).toBe(0);
    // Always on the last day: December's comes on the 31st.
    const last = book(history, [["2026-09-30", "Employer", 4000], ["2026-10-31", "Employer", 4000], ["2026-11-30", "Employer", 4000]]);
    expect(dueThisMonth(last, "2026-12-03").filter((item) => item.flow === "made")).toMatchObject([{ date: "2026-12-31", amount: 4000 }]);
  });

  it("finds pay every two weeks and twice a month", () => {
    const weeks = book(history, ["2026-09-04", "2026-09-18", "2026-10-02", "2026-10-16", "2026-10-30", "2026-11-13", "2026-11-27", "2026-12-11"].map((date): Row => [date, "Employer", 1900]));
    expect(dueThisMonth(weeks, "2026-12-14").filter((item) => item.flow === "made").map((item) => item.date)).toEqual(["2026-12-25"]);
    const twice = book(history, PAST.flatMap((key): Row[] => [[`${key}-15`, "Employer", 2000], [`${key}-30`, "Employer", 2000]]).concat([["2026-12-15", "Employer", 2000]]));
    expect(dueThisMonth(twice, "2026-12-16").filter((item) => item.flow === "made").map((item) => item.date)).toEqual(["2026-12-30"]);
  });

  it("does not take ordinary shopping for a bill", () => {
    expect(findPatterns(book(history, pay(PAST)), "2026-12").map((item) => item.name).sort()).toEqual(["Broker", "Employer", "Landlord"]);
  });

  it("uses the app's own recurring entries, in their currency, once", () => {
    const hosting = rule({ vendor: "Hosting", amount: 10, original_currency: "USD", category_name: "Travel", day_of_month: 20, last_generated_month: "2026-11" });
    const ledger = book([...history, ...PAST.map((key): Row => [`${key}-20`, "Hosting", 10, "Travel", "USD"])], [], { rules: [hosting] });
    expect(dueThisMonth(ledger, "2026-12-05").filter((item) => item.name === "Hosting")).toMatchObject([{ id: "spent|hosting", guess: false, name: "Hosting", flow: "spent", category: "Travel", amount: 13.7, date: "2026-12-20" }]);
    expect(dueThisMonth(book(history, [], { rules: [{ ...hosting, last_generated_month: "2026-12" }] }), "2026-12-05").some((item) => item.name === "Hosting")).toBe(false);
  });
});

describe("guessing what is regular", () => {
  const history = PAST.flatMap(month);
  const power = (days: string[], amounts: number[], extra: Partial<Preferences> = {}) =>
    book([...history, ...days.map((date, index): Row => [date, "City Power", amounts[index], "Travel"])], [], { preferences: extra });
  const due = (ledger: ReturnType<typeof book>, today: string) => dueThisMonth(ledger, today).filter((item) => item.name === "City Power");

  it("accepts days and amounts that move a little, and marks the result as a guess", () => {
    expect(due(power(["2026-09-12", "2026-10-15", "2026-11-14"], [98, 110, 104]), "2026-12-05")).toMatchObject([{ id: "spent|city power", name: "City Power", flow: "spent", category: "Travel", amount: 104, date: "2026-12-14", guess: true }]);
  });
  it("does not guess from irregular days, very different amounts, or a month without one", () => {
    expect(due(power(["2026-09-02", "2026-10-15", "2026-11-26"], [100, 100, 100]), "2026-12-05")).toEqual([]);
    expect(due(power(["2026-09-14", "2026-10-14", "2026-11-14"], [40, 100, 100]), "2026-12-05")).toEqual([]);
    expect(due(power(["2026-09-14", "2026-11-14"], [100, 100]), "2026-12-05")).toEqual([]);
  });
  it("stops expecting a cancelled bill", () => {
    const days = ["2026-08-14", "2026-09-14", "2026-10-14", "2026-11-14"]; const ledger = power(days, [100, 100, 100, 100]);
    // A few days late is possible. After ten days it was probably cancelled, and the money is free again.
    expect(due(ledger, "2026-12-20")).toHaveLength(1); expect(due(ledger, "2026-12-25")).toEqual([]);
    expect(due(power(days.slice(0, 3), [100, 100, 100]), "2026-12-05")).toEqual([]);
    const weekly = power(["2026-10-05", "2026-10-12", "2026-10-19", "2026-10-26", "2026-11-02", "2026-11-09"], [30, 30, 30, 30, 30, 30]);
    expect(due(weekly, "2026-11-10").length).toBeGreaterThan(0); expect(due(weekly, "2026-12-05")).toEqual([]);
  });
  it("follows a new price", () => {
    expect(due(power(["2026-09-14", "2026-10-14", "2026-11-14"], [100, 120, 120]), "2026-12-05")[0].amount).toBe(120);
  });
  it("forgets a guess that the person says is not regular", () => {
    const days = ["2026-09-14", "2026-10-14", "2026-11-14"]; const rows = [...history, ...days.map((date): Row => [date, "City Power", 100, "Eating out"])];
    const before = stillToSpend(book(rows), "2026-12-05")!; const after = stillToSpend(book(rows, [], { preferences: { notRegular: ["spent|city power"] } }), "2026-12-05")!;
    expect(after.billsDue).toBe(before.billsDue - 100); expect(after.left).toBe(before.left + 100);
  });
});

describe("what can still be spent", () => {
  it("sets bills that are still due aside, and leaves investments out of the budget", () => {
    const ledger = book([...PAST.flatMap(month), ["2026-12-04", "Market", 100]]);
    expect(stillToSpend(ledger, "2026-12-05")).toEqual({ budget: 2300, spent: 100, billsDue: 1500, setAside: 0, used: 0, givenBack: 0, left: 700, perDay: 25.93, daysLeft: 27, categories: 3, isPartial: false, elsewhere: 0 });
  });
  it("counts today as a day left, and goes below zero when over", () => {
    const ledger = book([["2026-12-01", "Landlord", 1500, "Rent"], ["2026-12-10", "Market", 950]]);
    expect(stillToSpend(ledger, "2026-12-31")).toMatchObject({ left: -150, perDay: 0, daysLeft: 1 });
    expect(stillToSpend(book([["2026-12-01", "Landlord", 1500, "Rent"]], [], { targets: false }), "2026-12-31")).toBeNull();
  });
});

describe("budgets for only some categories", () => {
  const today = "2026-12-18"; const ledger = (options = {}) => createLedger(partBudgets(options));
  it("compares a budget only with spending in categories that have one", () => {
    expect(totalsIn(ledger(), monthRange("2026-12"))).toEqual({ made: 39000, spent: 4860, invested: 40000, leftOver: -5860 });
    expect(stillToSpend(ledger(), today)).toMatchObject({ budget: 1000, spent: 1110, left: -110, categories: 4, isPartial: true, elsewhere: 3750 });
    const { expected, expectedInBudget } = forecastMonth(ledger(), today); expect(expectedInBudget).toBe(1110); expect(expected.spent).toBeGreaterThan(4860);
    // With a budget for everything there is one number.
    const all = forecastMonth(book([...PAST.flatMap(month), ["2026-12-04", "Market", 100]]), "2026-12-05"); expect(all.expectedInBudget).toBe(all.expected.spent);
    // A bill still to come in a category without a budget takes nothing off it.
    const early = createLedger({ ...partBudgets(), transactions: partBudgets().transactions.filter((item) => item.date < "2026-12" || item.vendor === "Big Grocer") });
    expect(dueThisMonth(early, "2026-12-04").some((item) => item.name === "Example Rentals")).toBe(true); expect(stillToSpend(early, "2026-12-04")!.billsDue).toBeLessThan(1000);
  });
  it("knows when budgets are for less than half of the usual spending", () => {
    expect(usualSpending(ledger(), today)).toMatchObject({ isMostlyWithoutBudget: true }); expect(usualSpending(ledger({ rent: 200 }), today)).toMatchObject({ isMostlyWithoutBudget: false });
    expect(usualSpending(book(month("2026-11")), "2026-12-05")).toBeNull();
  });
  it("suggests budgets only where there is none, a fixed bill as it is", () => {
    expect(suggestBudgets(ledger(), today)).toEqual([{ key: "rent", name: "Rent", usual: 3000, amount: 3000 }, { key: "shopping", name: "Shopping", usual: 375, amount: 380 }]);
    expect(suggestBudgets(book(month("2026-11")), "2026-12-05")).toEqual([]);
  });
  it("puts categories over their budget first, also when the same shops come back every month", () => {
    expect(findPatterns(ledger(), "2026-12").map((item) => item.name)).toEqual(expect.arrayContaining(["Big Grocer", "Corner Market", "Noodle House", "The Local"]));
    expect(needsAttention(ledger(), today).map((item) => item.title)).toEqual(["Groceries is $165 over its budget", "Eating out is $90 over its budget", expect.stringMatching(/^Shopping is \$\d+ more than usual by now$/)]);
  });
});

describe("spending by day", () => {
  it("adds up to the month's spending in Reports, without what was invested", () => {
    const ledger = book([...PAST.flatMap(month), ["2026-12-01", "Landlord", 1500, "Rent"], ["2026-12-04", "Market", 120.4], ["2026-12-06", "Market", -20], ["2026-12-05", "Broker", 500, "Index fund"]]);
    const days = spendingByDay(ledger, "2026-12-10")!;
    expect(days.spent).toEqual([1500, 1500, 1500, 1620.4, 1620.4, 1600.4, 1600.4, 1600.4, 1600.4, 1600.4]); expect(days.spent.at(-1)).toBe(totalsIn(ledger, monthRange("2026-12")).spent);
    expect(days.usual).toHaveLength(31); expect([days.usual![0], days.usual![29], days.usual![30]]).toEqual([1500, 2050, 2050]);
    // The same as what Home calls usual by this day.
    expect(days.usual![9]).toBe(usualSpending(ledger, "2026-12-10")!.byNow);
  });
  it("counts only categories with a budget when asked, and entries dated ahead", () => {
    const some = spendingByDay(createLedger(partBudgets()), "2026-12-18", true)!; expect(some.spent).toHaveLength(18); expect(some.spent.at(-1)).toBe(1110);
    expect(spendingByDay(book([["2026-12-20", "Market", 30]]), "2026-12-10")!.spent).toHaveLength(20);
  });
  it("is empty before the first entry, and has no usual month from one month", () => {
    expect(spendingByDay(book(month("2026-11")), "2026-12-05")).toBeNull();
    expect(spendingByDay(book([...month("2026-11"), ["2026-12-01", "Market", 5]]), "2026-12-05")!.usual).toBeNull();
  });
});

describe("bars", () => {
  it("cuts only what would squeeze the others", () => {
    expect(cutBarsAt([9000, 8800, 9100, 32000])).toBe(9100 * 1.3); expect(cutBarsAt([9000, 8800, 9100, 18000])).toBeNull();
    expect(cutBarsAt([5, 5, 5, 5, 5, 5, 40, 30])).toBe(6.5); // Two of eight.
    expect(cutBarsAt([100, 900])).toBeNull(); expect(cutBarsAt([0, 0, 50])).toBeNull(); expect(cutBarsAt([])).toBeNull();
  });
});

describe("comparisons", () => {
  it("compares a running month with the same days of earlier months", () => {
    const ledger = book([...PAST.flatMap(month), ["2026-12-04", "Market", 200]]); const period = { type: "month", month: "2026-12" } as const;
    const [groceries] = compareCategories(ledger, monthRange("2026-12"), "spent", baselinesFor(ledger, period, "usual", "2026-12-05"));
    expect(groceries).toMatchObject({ name: "Groceries", amount: 200, usual: 140, change: 60 }); expect(groceries.shops[0]).toMatchObject({ name: "Market", amount: 200, usual: 140 });
    const [, full] = compareCategories(ledger, monthRange("2026-11"), "spent", baselinesFor(ledger, { type: "month", month: "2026-11" }, "usual", "2026-12-05"));
    expect(full.usual).toBeCloseTo(550, 2);
  });
  it("compares a year with the same days of the year before, and says nothing without data", () => {
    const ledger = book([["2025-01-03", "Market", 10], ["2025-02-10", "Market", 10], ["2025-11-10", "Market", 500], ["2026-02-10", "Market", 30]]);
    expect(baselinesFor(ledger, { type: "year", year: 2026 }, "year", "2026-03-05")).toEqual([{ start: "2025-01-01", end: "2025-03-05" }]);
    expect(baselinesFor(ledger, { type: "year", year: 2025 }, "year", "2026-03-05")).toEqual([]);
    // Entries that began in July say nothing about the whole year.
    expect(baselinesFor(book([["2025-07-01", "Market", 10], ["2026-02-10", "Market", 30]]), { type: "year", year: 2026 }, "year", "2026-12-05")).toEqual([]);
    // Whole months are compared with whole months.
    const long = book([["2025-01-01", "Market", 10], ...PAST.map((key): Row => [`${key}-08`, "Market", 5]), ["2025-09-10", "Market", 5]]); const last = lastMonths("2026-12-18", 3);
    expect(last).toEqual({ start: "2026-09-01", end: "2026-11-30" });
    expect(baselinesFor(long, { type: "custom", ...last }, "before", "2026-12-18")).toEqual([{ start: "2026-06-01", end: "2026-08-31" }]);
    expect(baselinesFor(long, { type: "custom", ...last }, "year", "2026-12-18")).toEqual([{ start: "2025-09-01", end: "2025-11-30" }]);
    expect(baselinesFor(ledger, { type: "custom", start: "2026-02-08", end: "2026-02-14" }, "before", "2026-03-05")).toEqual([]);
    expect(baselinesFor(ledger, { type: "custom", start: "2026-02-08", end: "2026-02-14" }, "year", "2026-03-05")).toEqual([{ start: "2025-02-08", end: "2025-02-14" }]);
    expect(baselinesFor(book([["2026-01-01", "Market", 10], ["2026-02-10", "Market", 30]]), { type: "month", month: "2026-02" }, "usual", "2026-03-05")).toEqual([]);
  });
});

describe("what needs attention", () => {
  const past = [...PAST.flatMap(month), ...PAST.map((key): Row => [`${key}-08`, "Cafe", 60, "Eating out"])];
  it("lists every category over its budget first, and says when that is only its regular bill", () => {
    const dear = PAST.concat("2026-12").map((key): Row => [`${key}-01`, "Landlord", 1900, "Rent"]);
    expect(needsAttention(book([...dear, ["2026-12-04", "Market", 150]]), "2026-12-05")).toMatchObject([{ title: "Rent is $400 over its budget", cause: "Its regular bill, so the budget may be too low" }]);
    // Within its budget, a bill that was paid as planned is nothing to look at.
    expect(needsAttention(book([...PAST.concat("2026-12").map((key): Row => [`${key}-01`, "Landlord", 1500, "Rent"]), ["2026-12-04", "Market", 150]]), "2026-12-05")).toEqual([]);
  });
  it("ranks by dollars, says why, links to the entries and stops at three", () => {
    const ledger = book([...past, ["2026-12-01", "Landlord", 1650, "Rent"], ["2026-12-03", "Grill", 260, "Eating out"], ["2026-12-04", "Cafe", 60, "Eating out"], ["2026-12-05", "Airline", 900, "Travel"], ["2026-12-06", "Market", 80], ["2026-12-07", "Market", 80]], pay(PAST, "02"));
    const items = needsAttention(ledger, "2026-12-08");
    expect(items.map((item) => item.title)).toEqual(["Rent is $150 over its budget", "Eating out is $120 over its budget", "Employer has not come in yet"]);
    expect(items[0].cause).toBe("Landlord: $1,650, usually $1,500"); expect(items[1].cause).toBe("Mostly $260 at Grill on Dec\u00a03");
    expect(items.slice(0, 2).map((item) => ledger.entries.filter((entry) => matchesFilter(entry, item.filter)).length)).toEqual([1, 2]);
    const without = book(ledger.entries.filter((entry) => entry.flow === "spent").map((entry): Row => [entry.date, entry.name, entry.amount, entry.category]), pay([...PAST, "2026-12"], "02"), { targets: false });
    expect(needsAttention(without, "2026-12-08").map((item) => [item.title, item.cause])).toEqual([["Landlord went up $150 in December", "Now $1,650, $1,800 more a year"], ["Travel is $900 more than usual by now", "Mostly $900 at Airline on Dec\u00a05"], ["Eating out is $260 more than usual by now", "Mostly $260 at Grill on Dec\u00a03"]]);
  });
  it("says how far a category is over its budget", () => {
    const [item] = needsAttention(book([...past, ["2026-12-03", "Grill", 150, "Eating out"], ["2026-12-04", "Bistro", 110, "Eating out"]]), "2026-12-05");
    expect(item).toMatchObject({ title: "Eating out is $60 over its budget", tone: "problem", amount: 60, cause: "Mostly $150 at Grill on Dec\u00a03" });
  });
  it("shows the same amounts as Reports, with bills and everyday entries in one category", () => {
    const today = "2026-12-12"; const reports = (ledger: ReturnType<typeof book>) => compareCategories(ledger, monthRange("2026-12"), "spent", baselinesFor(ledger, { type: "month", month: "2026-12" }, "usual", today));
    const change = (ledger: ReturnType<typeof book>) => reports(ledger).find((item) => item.name === "Groceries")!.change;
    const agree = (ledger: ReturnType<typeof book>) => {
      const items = needsAttention(ledger, today).filter((item) => item.id.startsWith("category:"));
      for (const item of items) {
        const category = reports(ledger).find((other) => `category:${other.key}` === item.id)!;
        expect(item.amount).toBe(item.tone === "problem" ? Math.round((category.amount - category.target) * 100) / 100 : category.change);
        expect(item.title).toContain(formatMoney(item.amount, "CAD", 0));
      }
      return items;
    };
    // A food box on the 3rd that counts as a bill, a market visit on the 9th that differs, and one box on the 20th.
    const visits = [60, 180, 110, 60, 200];
    const past = PAST.flatMap((key, index): Row[] => [[`${key}-03`, "Food box", 200 + index], [`${key}-09`, "Market", visits[index]], [`${key}-20`, "Wine club", 80]]);
    const has = (ledger: ReturnType<typeof book>, shop: string) => findPatterns(ledger, "2026-12").some((pattern) => pattern.shop === shop);

    // Without the bill the change would be 150; the whole category is 138 above usual.
    const mixed = book([...past, ["2026-12-03", "Food box", 190], ["2026-12-09", "Market", 260]], [], { targets: false }); expect(has(mixed, "food box")).toBe(true); expect(has(mixed, "market")).toBe(false);
    expect(agree(mixed)).toMatchObject([{ title: "Groceries is $138 more than usual by now", cause: "Mostly Market: $260, usually $110 by now" }]);

    // A refund takes the same off both.
    const refund = book([...past, ["2026-12-03", "Food box", 202], ["2026-12-09", "Market", 260], ["2026-12-10", "Market", -70]], [], { targets: false });
    expect(agree(refund)).toHaveLength(1); expect(agree(refund)[0].amount).toBe(change(refund));

    // A bill that was paid early changes the amount on both, and is no reason to mention the category.
    const early = [...past, ["2026-12-03", "Food box", 202], ["2026-12-11", "Wine club", 80]] as Row[];
    expect(agree(book([...early, ["2026-12-09", "Market", 110]], [], { targets: false }))).toEqual([]);
    const both = book([...early, ["2026-12-09", "Market", 260]], [], { targets: false }); expect(agree(both)).toHaveLength(1); expect(agree(both)[0].amount).toBe(change(both));

    // Over budget: the whole amount over, also when bills are most of it.
    const [over] = agree(book([...past, ["2026-12-03", "Food box", 700], ["2026-12-09", "Market", 40]])); expect(over).toMatchObject({ amount: 140, title: "Groceries is $140 over its budget" });
  });
  it("names a shop only when it is most of the extra spending", () => {
    // The usual 120 at Market is the largest entry, but not the reason.
    const past = PAST.flatMap((key, index): Row[] => [[`${key}-0${index + 2}`, "Market", 100 + index * 10], [`${key}-08`, `Shop ${index}`, 20]]);
    const [item] = needsAttention(book([...past, ["2026-12-04", "Market", 120], ["2026-12-05", "Kiosk", 22], ["2026-12-06", "Deli", 22], ["2026-12-07", "Bakery", 22]], [], { targets: false }), "2026-12-09");
    expect(item).toMatchObject({ title: "Groceries is $46 more than usual by now", cause: "$186 so far, usually $140 by now" });
  });
  it("ignores anything under 20 dollars or 5%", () => {
    expect(needsAttention(book([...past, ["2026-12-03", "Grill", 219, "Eating out"]]), "2026-12-31").filter((item) => item.tone === "problem")).toEqual([]);
    expect(needsAttention(book([["2026-12-03", "Bus", 3.35, "Travel"], ["2026-12-03", "Bus", 3.35, "Travel"], ["2026-12-01", "Market", 625]]), "2026-12-31")).toEqual([]);
  });
  it("points at an entry that may be there twice", () => {
    expect(needsAttention(book([["2026-12-03", "Shoes", 90, "Travel"], ["2026-12-04", "Shoes", 90, "Travel"]]), "2026-12-05")).toMatchObject([{ title: "Shoes may be entered twice", amount: 90 }]);
  });
});

describe("kinds, links and money", () => {
  it("suggests a kind from the name", () => {
    for (const name of ["Canada Investments", "India Transfer Investment", "Savings", "TFSA", "RRSP top-up", "Index fund", "401(k)", "Emergency fund"]) expect([name, suggestKind(name)]).toEqual([name, "invested"]);
    for (const name of ["Groceries", "Investment fees", "Stocking fillers", "Misc.", "Bonding class", "Siphon", "Visa", "Insurance"]) expect([name, suggestKind(name)]).toEqual([name, "spending"]);
  });
  it("keeps the kind when a category is renamed", () => {
    expect(kindOf("My pot", renameKind(undefined, "TFSA", "My pot")!)).toBe("invested"); expect(renameKind(undefined, "Food", "Groceries")).toBeNull();
    expect(renameKind({ food: { kind: "invested", by: "app" } }, "Food", "Groceries")).toEqual({ groceries: { kind: "invested", by: "app" } });
  });
  it("reads back the link it wrote", () => {
    const filter = { flow: "spent", category: "Tea & cake", shop: "A+B", start: "2026-12-01", end: "2026-12-31" } as const;
    expect(readFilter(entriesLink(filter).split("?")[1])).toEqual(filter); expect(readFilter("?review")).toBeNull(); expect(readFilter("?start=nonsense")).toBeNull();
  });
  it("writes amounts", () => {
    expect([formatMoney(1234.5), formatMoney(-20, "EUR"), formatMoney(-0.4, "CAD", 0), formatMoney(1999.6, "INR", 0)]).toEqual(["$1,234.50", "-€20.00", "$0", "₹2,000"]);
  });
});
