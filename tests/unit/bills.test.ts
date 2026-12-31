import { describe, expect, it } from "vitest";
import { billTotals, createLedger, dueThisMonth, findBills, needsAttention, type Ledger } from "../../src/utils/money";
import { billSeed } from "../utils/bills";

const TODAY = "2026-12-18"; type Seed = ReturnType<typeof billSeed>;
const bookOf = (change: (seed: Seed) => void = () => undefined, preferences = {}) => { const seed = billSeed({ preferences }); change(seed); return createLedger(seed as any); };
/** What was known on that day. */
const until = (ledger: Ledger, today: string): Ledger => ({ ...ledger, entries: ledger.entries.filter((entry) => entry.date <= today), months: new Map([...ledger.months].map(([key, entries]) => [key, entries.filter((entry) => entry.date <= today)] as const).filter(([, entries]) => entries.length > 0)) });
const line = (date: string, vendor: string, amount: number, category = "Entertainment") => ({ id: `${date}${vendor}${amount}`, date, vendor, amount, currency: "CAD", category_id: category, category_name: category, notes: "" });
const bill = (ledger: Ledger, name: string, today = TODAY) => findBills(until(ledger, today), today).find((item) => item.name === name);
const rises = (ledger: Ledger, today = TODAY) => needsAttention(until(ledger, today), today).filter((item) => item.rise);
const monthly = (name: string, amounts: number[], last = 12, day = "07") => (seed: Seed) => { seed.transactions = [...seed.transactions.filter((item) => item.vendor !== "Citywide Mobile"), ...amounts.map((amount, index) => line(`2026-${String(last - amounts.length + 1 + index).padStart(2, "0")}-${day}`, name, amount))]; };

describe("subscriptions and bills", () => {
  it("lists each with its amount, how often, next date and yearly cost, and leaves shops out", () => {
    const bills = findBills(bookOf(), TODAY);
    expect(bills.map((item) => [item.name, item.amount, item.cycle, item.next, item.yearly, item.stopped])).toEqual([
      ["Maple Property", 1950, "month", "2027-01-01", 23400, false],
      ["Hydro One West", 106, "month", "2026-12-20", 1272, false],
      ["Northline Insurance", 1140, "year", "2027-03-03", 1140, false],
      ["Citywide Mobile", 65, "month", "2027-01-09", 780, false],
      ["Pure Water Co", 78, "quarter", "2027-02-12", 312, false],
      ["Streamly", 17.99, "month", "2026-12-22", 215.88, false],
      ["City Gym", 45, "month", "2026-10-05", 540, true],
    ]);
    expect(bills.filter((item) => item.varies).map((item) => item.name)).toEqual(["Hydro One West"]);
    expect(billTotals(bills)).toEqual({ yearly: 27119.88, monthly: 2259.99 });
  });

  it("agrees with Coming up", () => {
    const ledger = bookOf();
    for (const today of ["2026-10-02", "2026-11-03", "2026-12-02", TODAY]) for (const due of dueThisMonth(until(ledger, today), today).filter((item) => item.flow === "spent" && item.date >= today)) expect(bill(ledger, due.name, today)).toMatchObject({ amount: due.amount, next: due.date });
    expect(dueThisMonth(until(ledger, "2026-11-03"), "2026-11-03").map((item) => item.name)).toContain("Pure Water Co");
  });

  it("needs three payments for a quarterly bill, two for a yearly one, and no other purchases there", () => {
    const only = (rows: Array<[string, number]>) => bill(bookOf((seed) => { seed.transactions.push(...rows.map(([date, amount]) => line(date, "Some Shop", amount))); }), "Some Shop");
    expect(only([["2026-05-10", 40], ["2026-08-10", 40]])).toBeUndefined(); expect(only([["2026-05-10", 40], ["2026-08-10", 40], ["2026-11-10", 40]])?.cycle).toBe("quarter");
    expect(only([["2026-08-10", 90]])).toBeUndefined(); expect(only([["2025-08-10", 90], ["2026-08-12", 95]])?.cycle).toBe("year");
    expect(only([["2025-08-10", 90], ["2026-08-12", 140]])).toBeUndefined(); expect(only([["2025-08-10", 90], ["2026-04-01", 12], ["2026-08-12", 95]])).toBeUndefined();
  });

  it("does not forget a payment made a few days early or late", () => {
    const paid = bookOf((seed) => { seed.transactions.find((item) => item.vendor === "Maple Property" && item.date === "2026-12-01")!.date = "2026-11-29"; });
    expect(bill(paid, "Maple Property")).toMatchObject({ next: "2027-01-01", stopped: false });
  });
});

describe("price rises", () => {
  it("says how much, since when and what it costs in a year", () => {
    const [item, ...rest] = rises(bookOf()); expect(rest).toEqual([]);
    expect(item).toMatchObject({ title: "Citywide Mobile went up $7 in November", cause: "Now $65, $84 more a year", tone: "notice", rise: { id: "spent|citywide mobile", from: "2026-11-09" }, filter: { flow: "spent", shop: "Citywide Mobile" } });
    expect(rises(bookOf(), "2026-11-10").map((other) => other.title)).toEqual(["Citywide Mobile went up $7 in November"]); expect(rises(bookOf(), "2026-11-08")).toEqual([]);
  });

  it("stays quiet for bills that vary, small changes, short histories, one odd charge and a lower price", () => {
    for (const amounts of [[80, 96, 74, 88, 91, 105], [20, 20, 20, 20, 20.6], [50, 50, 50, 50, 51], [58, 65], [58, 58, 65], [58, 58, 58, 58, 95], [58, 58, 58, 80, 58], [65, 65, 65, 65, 58], [8, 8, 8, 8, 8.7]])
      expect([amounts, rises(bookOf(monthly("Service", amounts)))]).toEqual([amounts, []]);
  });

  it("finds a rise after a part of a month, a large one once it came twice, and cents", () => {
    expect(rises(bookOf(monthly("Service", [58, 58, 58, 61.5, 65, 65])))[0].title).toBe("Service went up $7 in November");
    const large = bookOf(monthly("Service", [20, 20, 20, 20, 34, 34])); expect(rises(large, "2026-11-20")).toEqual([]); expect(bill(large, "Service")).toMatchObject({ amount: 34, rise: { by: 14, from: "2026-11-07" } }); expect(rises(large, "2027-01-03")[0]).toMatchObject({ title: "Service went up $14 in November" });
    expect(rises(bookOf(monthly("Service", [16.99, 16.99, 16.99, 16.99, 18.49])))[0]).toMatchObject({ title: "Service went up $1.50 in December", cause: "Now $18.49, $18 more a year" });
  });

  it("keeps a bill after a rise of more than a quarter, at its new price", () => {
    const ledger = bookOf(monthly("Service", [20, 20, 20, 20, 28], 11)); expect(bill(ledger, "Service", "2026-12-02")).toMatchObject({ amount: 28, next: "2026-12-07" });
    expect(dueThisMonth(ledger, "2026-12-02").find((item) => item.name === "Service")?.amount).toBe(28);
  });

  it("is hidden once seen, until the next one, and after three months", () => {
    const seen = { priceRisesSeen: { "spent|citywide mobile": "2026-11-09" } }; expect(rises(bookOf(undefined, seen))).toEqual([]);
    const again = bookOf((seed) => { seed.transactions = seed.transactions.filter((item) => item.vendor !== "Citywide Mobile"); seed.transactions.push(...[58, 58, 58, 58, 65, 65, 65, 72].map((amount, index) => line(`2026-${String(index + 5).padStart(2, "0")}-09`, "Citywide Mobile", amount, "Phone"))); }, { priceRisesSeen: { "spent|citywide mobile": "2026-09-09" } });
    expect(rises(again).map((item) => item.title)).toEqual(["Citywide Mobile went up $7 in December"]);
    const old = bookOf(monthly("Service", [58, 58, 58, 58, 65, 65, 65, 65, 65, 65])); expect(rises(old)).toEqual([]); expect(bill(old, "Service")?.rise).toMatchObject({ by: 7, from: "2026-07-07" });
  });

  it("is said once: the same bill is not also higher than usual", () => {
    const ledger = bookOf(monthly("Service", [100, 100, 100, 100, 130])); const about = needsAttention(ledger, TODAY).filter((item) => /Service/.test(item.title));
    expect(about.map((item) => item.title)).toEqual(["Service went up $30 in December"]);
  });
});

describe("stopped bills", () => {
  it("marks one only when it is a full cycle late", () => {
    const ledger = bookOf(); expect(bill(ledger, "City Gym", "2026-10-20")).toMatchObject({ stopped: false, next: "2026-10-05" }); expect(bill(ledger, "City Gym", "2026-11-04")?.stopped).toBe(false);
    expect(bill(ledger, "City Gym", "2026-11-05")?.stopped).toBe(true); expect(needsAttention(ledger, TODAY).some((item) => /Gym/.test(item.title))).toBe(false);
    expect(bill(ledger, "Pure Water Co", "2027-04-01")?.stopped).toBe(false); expect(bill(ledger, "Pure Water Co", "2027-05-20")?.stopped).toBe(true);
  });

  it("does not mark a shop where the person still pays, or one with three payments", () => {
    expect(bill(bookOf((seed) => { seed.transactions.push(line("2026-11-28", "City Gym", 12, "Health")); }), "City Gym")).toBeUndefined();
    expect(bill(bookOf(monthly("Diner", [40, 40, 40], 9)), "Diner")).toBeUndefined();
  });

  it("forgets what the person says is no subscription", () => { expect(bill(bookOf(undefined, { notRegular: ["spent|city gym", "spent|streamly"] }), "City Gym")).toBeUndefined(); });
});


describe("everyday shops are no bills", () => {
  const shop = (category: string, name: string, visits: Array<[string, number]>, preferences = {}) => bookOf((seed) => { seed.transactions.push(...visits.map(([date, amount]) => line(date, name, amount, category))); }, preferences);
  const each = (from: number, amounts: number[], day = "06"): Array<[string, number]> => amounts.map((amount, index) => [`2026-${String(from + index).padStart(2, "0")}-${day}`, amount]);
  const total = billTotals(findBills(bookOf(), TODAY)); const of = (ledger: Ledger, name: string, today = TODAY) => findBills(until(ledger, today), today).filter((item) => item.name === name);

  it("keeps groceries, fuel and restaurants out of the bills and the totals", () => {
    for (const [category, name] of [["Groceries", "Green Foods"], ["Fuel", "City Pump"], ["Transport", "City Fuel"], ["Eating out", "Pizza Nova"], ["Shopping", "Corner Market"]]) {
      const once = shop(category, name, each(7, [80, 88, 76, 84, 91])); expect(of(once, name).map((item) => item.sure)).toEqual([false]); expect(billTotals(findBills(once, TODAY))).toEqual(total);
      const twice = shop(category, name, [...each(7, [80, 88, 76, 84, 91], "05"), ...each(7, [79, 85, 81, 90, 87], "18")]); expect(of(twice, name).map((item) => item.sure)).toEqual([false, false]); expect(billTotals(findBills(twice, TODAY))).toEqual(total);
      for (const item of [once, twice]) expect(rises(item).some((rise) => rise.title.startsWith(name))).toBe(false);
    }
  });

  it("wants six payments of exactly the same amount there, and nothing else bought", () => {
    for (const [category, name] of [["Groceries", "Green Foods"], ["Transport", "City Fuel"], ["Eating out", "Pizza Nova"]]) {
      const sure = (visits: Array<[string, number]>) => of(shop(category, name, visits), name).map((item) => item.sure);
      expect(sure(each(10, [50, 50, 50]))).toEqual([]); expect(sure(each(9, [50, 50, 50, 50]))).toEqual([false]); expect(sure(each(7, [50, 50.3, 49.8, 50.2, 50, 50.4]))).toEqual([false]);
      expect(sure(each(7, [50, 50, 50, 50, 50, 50]))).toEqual([true]); expect(sure(each(6, [50, 50, 50, 50, 50, 50, 54]))).toEqual([true]);
      expect(sure([...each(7, [50, 50, 50, 50, 50, 50]), ["2026-10-21", 12]])).toEqual([false]);
    }
    expect(rises(shop("Eating out", "Pizza Nova", each(8, [20, 20, 20, 20, 24]))).some((item) => /Pizza/.test(item.title))).toBe(false);
  });

  it("counts a varying amount only for a typical bill that comes once", () => {
    for (const [category, sure] of [["Utilities", true], ["Phone and internet", true], ["Car insurance", true], ["Rent", true], ["Daycare", true], ["Student loan", true], ["Gym membership", true], ["Health", false], ["Gifts", false], ["Kids", false]] as const)
      expect([category, of(shop(category, "Someone", each(7, [80, 88, 76, 84, 91])), "Someone").map((item) => item.sure)]).toEqual([category, [sure]]);
    const twice = [...each(7, [80, 88, 76, 84, 91], "05"), ...each(7, [79, 85, 81, 90, 87], "18")]; expect(of(shop("Utilities", "Someone", twice), "Someone").map((item) => item.sure)).toEqual([false, false]);
    // The same bill entered twice is still one bill.
    expect(of(shop("Utilities", "Someone", [...each(7, [80, 88, 76, 84, 91]), ["2026-11-06", 91]]), "Someone").map((item) => item.sure)).toEqual([true]);
  });

  it("counts what the person chose, and never marks another shop as stopped", () => {
    const visits = each(7, [80, 88, 76, 84, 91]); expect(of(shop("Groceries", "Green Foods", visits, { countAsBill: ["spent|green foods"] }), "Green Foods")).toMatchObject([{ sure: true, varies: true }]);
    expect(of(shop("Groceries", "Green Foods", each(4, [80, 88, 76, 84, 91])), "Green Foods")).toEqual([]);
  });

  it("does not put them in Coming up because they come every three months, or change the expected amount", () => {
    const quarterly = shop("Groceries", "Farm Box", [["2026-03-20", 60], ["2026-06-20", 66], ["2026-09-20", 58]]); expect(dueThisMonth(quarterly, TODAY).some((item) => item.name === "Farm Box")).toBe(false); expect(of(quarterly, "Farm Box")).toMatchObject([{ cycle: "quarter", sure: false }]);
    const once = shop("Groceries", "Green Foods", each(9, [80, 80, 90], "20")); expect(dueThisMonth(once, TODAY).find((item) => item.name === "Green Foods")?.amount).toBe(80);
  });

  it("finds a yearly bill and its price rise among ordinary entries", () => {
    const ledger = shop("Fun", "Yearly Club", [["2024-12-10", 100], ["2025-12-10", 100], ["2026-12-10", 109]]);
    expect(of(ledger, "Yearly Club")).toMatchObject([{ cycle: "year", amount: 109, yearly: 109, next: "2027-12-10", sure: true, rise: { by: 9, yearly: 9, from: "2026-12-10" } }]);
    expect(rises(ledger).map((item) => [item.title, item.cause])).toContainEqual(["Yearly Club went up $9 in December", "Now $109, $9 more a year"]);
  });
});
