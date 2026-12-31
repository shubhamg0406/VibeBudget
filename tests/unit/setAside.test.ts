import { describe, expect, it } from "vitest";
import { createLedger, dueThisMonth, findBills, forecastMonth, needsAttention, patternId, setAsideFor, stillToSpend, totalsIn, monthRange } from "../../src/utils/money";
import { convertSetAside, costsToAskAbout, coveredBy, goalReachedIn, mergeSetAside, monthlyFor, setAsideNow } from "../../src/utils/setAside";
import { addMonthsToKey, listMonthsInclusive } from "../../src/utils/recurring";
import type { SetAside } from "../../src/types";
import { insurance, laptop, trip } from "../utils/costs";

let count = 0;
const out = (date: string, vendor: string, amount: number, category: string, id = `e${(count += 1)}`) => ({ id, date, vendor, amount, category_id: category, category_name: category, notes: "" });
type Line = ReturnType<typeof out>;
/** Budgets of 3,000 a month, 95 of it for insurance. Travel has none. */
const book = (plans: SetAside[], lines: Line[] = [], preferences = {}) => createLedger({
  transactions: lines, income: [], incomeCategories: [], preferences: { baseCurrency: "CAD", exchangeRates: [], setAside: plans, ...preferences },
  expenseCategories: [["Living", 2905], ["Insurance", 95], ["Travel", 0]].map(([name, target_amount]) => ({ id: String(name), name: String(name), target_amount: Number(target_amount) })),
} as Parameters<typeof createLedger>[0]);
const left = (plans: SetAside[], lines: Line[], today: string) => stillToSpend(book(plans, lines), today)!.left;
const cost = (plans: SetAside[], lines: Line[], today: string) => setAsideNow(book(plans, lines), today).costs[0];
const paid = (date: string, amount = 1140, vendor = "Northline Insurance") => out(date, vendor, amount, "Insurance", "bill");

describe("a yearly bill with money set aside", () => {
  it("takes what is still needed in equal parts, and the same amount every month after that", () => {
    expect(["2026-12-05", "2027-01-05", "2027-02-05"].map((day) => [cost([insurance()], [], day).setAside, cost([insurance()], [], day).saved])).toEqual([[380, 380], [380, 760], [380, 1140]]);
    const months = cost([insurance()], [paid("2027-03-04"), out("2028-03-03", "Northline Insurance", 1140, "Insurance")], "2028-12-01").months;
    expect(months.slice(3).map((item) => item.setAside)).toEqual(Array(22).fill(95));
  });

  it("gives the numbers of the agreed example, across the end of the year", () => {
    expect(left([insurance()], [out("2026-12-04", "Shop", 2000, "Living")], "2026-12-20")).toBe(620);
    expect(left([insurance()], [], "2027-03-01")).toBe(2905);
    const march = (amount: number) => left([insurance()], [paid("2027-03-04", amount), out("2027-03-02", "Shop", 300, "Living")], "2027-03-10");
    expect([march(1140), march(1200), march(1100)]).toEqual([2605, 2545, 2645]);
  });

  it("is paid early: uses what is there and saves nothing more for it", () => {
    const lines = [paid("2027-01-20")]; const january = cost([insurance()], lines, "2027-01-25");
    expect([january.setAside, january.used, january.givenBack]).toEqual([380, 760, 0]);
    expect(left([insurance()], lines, "2027-01-25")).toBe(3000 - 760);
    const february = cost([insurance()], lines, "2027-02-10"); expect([february.setAside, february.startsAgain, february.due]).toEqual([0, "2027-03", "2028-03-03"]);
    expect(cost([insurance()], lines, "2027-03-10").setAside).toBe(95);
  });

  it("is paid late: the money stays until then", () => {
    const lines = [paid("2027-04-02")];
    expect(cost([insurance()], lines, "2027-03-20").saved).toBe(1140); expect(left([insurance()], [], "2027-03-20")).toBe(2905);
    const april = cost([insurance()], lines, "2027-04-10"); expect([april.setAside, april.used, april.saved]).toEqual([95, 1140, 190]);
    expect(left([insurance()], lines, "2027-04-10")).toBe(2905);
  });

  it("is never paid: asks after a month, and gives the money back only when told", () => {
    expect(costsToAskAbout(book([insurance()]), "2027-04-02")).toHaveLength(0);
    const ledger = book([insurance()]); expect(costsToAskAbout(ledger, "2027-04-03")).toHaveLength(1);
    expect(needsAttention(ledger, "2027-04-03")[0]).toMatchObject({ title: "Was Northline Insurance paid?", to: "/reports/set-aside" });
    const skipped = insurance({ skipped: { "2027-03-03": "2027-04" } }); const april = cost([skipped], [], "2027-04-10");
    expect([april.givenBack, april.reason, april.saved, april.due]).toEqual([1140, "skipped", 190, "2028-03-03"]);
    expect(left([skipped], [], "2027-04-10")).toBe(3000 - 95 + 1140);
    // Nobody answers for a year: the money is kept for the next bill, and none is added to it.
    expect(cost([insurance()], [], "2028-02-10")).toMatchObject({ due: "2028-03-03", saved: 1140 + 95 * 9 + 0 });
  });

  it("starts late: what is missing is taken in the months that are left, or comes up as a bill", () => {
    expect(cost([insurance({ start: "2027-02" })], [], "2027-02-10").setAside).toBe(1140);
    expect(left([insurance({ start: "2027-03" })], [], "2027-03-01")).toBe(3000 - 95 - 1140);
    expect(dueThisMonth(book([insurance({ start: "2027-02", saved: 200, changes: [] })]), "2027-03-01")[0]).toMatchObject({ amount: 1140, covered: 1140 });
    expect(cost([insurance({ saved: 540 })], [], "2026-12-10").setAside).toBe(200);
    expect([monthlyFor(1140, 540, "2027-03-03", "2026-12", 12), monthlyFor(1140, 0, "2026-12-30", "2026-12", 12), monthlyFor(1140, 0, "2026-12-30", "2026-12", 0)]).toEqual([200, 95, 0]);
  });

  it("shows the real number when it goes below zero", () => {
    const spendable = stillToSpend(book([insurance({ start: "2027-02" })], [out("2027-02-02", "Shop", 2500, "Living")]), "2027-02-10")!;
    expect([spendable.left, spendable.setAside]).toEqual([-640, 1140]);
  });

  it("is turned off: everything saved comes back that month, and nothing after", () => {
    const off = insurance({ off: "2027-02" }); const february = cost([off], [], "2027-02-10");
    expect([february.setAside, february.givenBack, february.reason, february.saved]).toEqual([0, 760, "off", 0]);
    // Money that was there before the plan was never taken off, so it does not come back either.
    expect(left([insurance({ saved: 900, off: "2026-12" })], [], "2026-12-10")).toBe(3000); expect(left([insurance({ saved: 900, off: "2027-02" })], [], "2027-02-10")).toBe(3160);
    expect(left([insurance({ saved: 900, skipped: { "2027-03-03": "2027-03" } })], [], "2027-03-10")).toBe(3000 - 95 + 240); expect(left([insurance({ saved: 900 })], [paid("2027-03-04", 600)], "2027-03-10")).toBe(3000 - 600 - 95 + 600 + 240);
    expect(left([off], [], "2027-02-10")).toBe(3760); expect(left([off], [], "2027-03-10")).toBe(3000); expect(cost([off], [], "2027-03-10").state).toBe("off");
  });

  it("changes its amount or its day from that month on, and keeps what was saved", () => {
    const more = insurance({ changes: [{ from: "2027-02", amount: 1300, every: 12 }] });
    expect(cost([more], [], "2027-01-10").setAside).toBe(380); expect(cost([more], [], "2027-02-10")).toMatchObject({ setAside: 540, saved: 1300 });
    const moved = insurance({ changes: [{ from: "2027-01", amount: 1140, every: 12, move: ["2027-03-03", "2027-05-31"] }] });
    expect(cost([moved], [], "2027-01-10")).toMatchObject({ setAside: 190, saved: 570, due: "2027-05-31" });
    expect(cost([moved], [out("2027-05-31", "Northline Insurance", 1140, "Insurance")], "2027-06-10").due).toBe("2028-05-31");
  });

  it("does not take a small purchase at the same shop for the bill, and lets the person correct it", () => {
    expect(cost([insurance()], [paid("2027-01-20", 25)], "2027-01-25").used).toBe(0);
    expect(cost([insurance({ marks: { bill: false } })], [paid("2027-03-04")], "2027-03-10").used).toBe(0);
    expect(cost([insurance({ marks: { bill: true } })], [out("2027-03-04", "Broker", 700, "Living", "bill")], "2027-03-10")).toMatchObject({ used: 700, givenBack: 440 });
  });
});

describe("money that was already set aside before the plan", () => {
  // 1,140 in March with 900 already there: the app takes 80 a month from December to February, 240 in all.
  const plan = (change: Partial<SetAside> = {}) => insurance({ saved: 900, ...change }); const back = (change: Partial<SetAside>, lines: Line[], today: string) => cost([plan(change)], lines, today).givenBack;
  it("sets aside only what is missing", () => expect(["2026-12", "2027-01", "2027-02"].map((month) => cost([plan()], [], `${month}-10`).setAside)).toEqual([80, 80, 80]));

  it("gives back only what the app took when it is turned off or skipped, and undo restores it exactly", () => {
    expect([back({ off: "2027-03" }, [], "2027-03-10"), back({ skipped: { "2027-03-03": "2027-03" } }, [], "2027-03-10")]).toEqual([240, 240]);
    expect(cost([plan({ off: "2027-03" })], [], "2027-03-10")).toMatchObject({ kept: 900, saved: 0, ahead: 0 }); expect([left([plan({ off: "2027-03" })], [], "2027-03-10"), left([plan({ skipped: { "2027-03-03": "2027-03" } })], [], "2027-03-10")]).toEqual([3240, 3240 - 95]);
    const { item: _before, ...before } = cost([plan()], [], "2027-03-10"); const { item: _after, ...after } = cost([plan({ off: undefined, skipped: {} })], [], "2027-03-10"); expect(after).toEqual(before); expect(before.saved).toBe(1140);
  });
  it("gives nothing back when it is turned off before anything was taken", () => { expect(back({ off: "2026-12" }, [], "2026-12-10")).toBe(0); expect(left([plan({ off: "2026-12" })], [], "2026-12-10")).toBe(3000); });

  it("uses the money from before first when the bill comes", () => {
    const march = (amount: number) => { const lines = [paid("2027-03-04", amount)]; return [back({}, lines, "2027-03-10"), 3000 - 95 - left([plan()], lines, "2027-03-10")]; };
    // What comes back, and what the bill takes out of Left to spend.
    expect([march(1140), march(1000), march(800), march(1200)]).toEqual([[0, 0], [140, -140], [240, -240], [0, 60]]);
  });

  it("starts the next time clean", () => {
    for (const [change, lines] of [[{}, [paid("2027-03-04")]], [{}, [paid("2027-03-04", 800)]], [{ skipped: { "2027-03-03": "2027-03" } }, []]] as Array<[Partial<SetAside>, Line[]]>) {
      expect(cost([plan(change)], lines, "2027-03-10")).toMatchObject({ setAside: 95, saved: 95, due: "2028-03-03" }); expect(cost([plan(change)], lines, "2028-02-10").saved).toBe(1140);
      expect(cost([plan({ ...change, off: "2028-02" })], lines, "2028-02-10")).toMatchObject({ givenBack: 1045, kept: 0 }); expect(back(change, [...lines, out("2028-03-03", "Northline Insurance", 1000, "Insurance")], "2028-03-10")).toBe(140);
    }
  });

  it("works for several purchases too", () => {
    // 2,000 in July with 1,000 already there: 200 a month from February to June.
    const gifts = (change: Partial<SetAside> = {}) => trip({ saved: 1000, ...change }); const rest = (spent: number, today: string) => cost([gifts()], [out("2027-07-02", "Hotel", spent, "Travel")], today);
    expect(cost([gifts()], [], "2027-06-10")).toMatchObject({ setAside: 200, saved: 2000 });
    expect([rest(1500, "2027-08-05"), rest(700, "2027-08-05"), rest(2300, "2027-08-05")].map((item) => [item.givenBack, item.kept])).toEqual([[500, 0], [1000, 300], [0, 0]]);
    expect(cost([gifts({ off: "2027-04" })], [], "2027-04-10")).toMatchObject({ givenBack: 400, kept: 1000 });
  });

  it("holds when the amount, or what was there before, is changed later", () => {
    const amount = (value: number) => ({ changes: [{ from: "2027-02", amount: value, every: 12 as const }] });
    expect(cost([plan(amount(1500))], [], "2027-02-10")).toMatchObject({ setAside: 440, saved: 1500 }); expect(back({ ...amount(1500), off: "2027-03" }, [], "2027-03-10")).toBe(600);
    expect(cost([plan(amount(600))], [], "2027-02-10")).toMatchObject({ setAside: 0, saved: 1060 }); expect(back({ ...amount(600), off: "2027-03" }, [], "2027-03-10")).toBe(160);
    expect(cost([plan({ saved: 540 })], [], "2027-02-10")).toMatchObject({ setAside: 200, saved: 1140 }); expect(back({ saved: 540, off: "2027-03" }, [], "2027-03-10")).toBe(600); expect(back({ saved: 5000, off: "2027-03" }, [], "2027-03-10")).toBe(0);
  });
});

describe("several purchases", () => {
  it("uses the money in the due month and the month before, and gives back the rest after it", () => {
    const lines = [out("2027-05-05", "Diner", 50, "Travel"), out("2027-06-05", "Rail", 300, "Travel"), out("2027-07-09", "Hotel", 900, "Travel")];
    const at = (day: string) => cost([trip()], lines, day);
    expect(at("2027-05-10")).toMatchObject({ setAside: 400, used: 0, saved: 1600 }); expect(at("2027-06-10")).toMatchObject({ setAside: 400, used: 300, saved: 1700 });
    expect(at("2027-07-20")).toMatchObject({ used: 900, saved: 800, givenBack: 0 }); expect(at("2027-08-01")).toMatchObject({ givenBack: 800, reason: "unused" });
    // Travel has no budget: its spending was never taken off, so only the rest comes back.
    expect(left([trip()], lines, "2027-07-20")).toBeCloseTo(3000 - 166.67, 2); expect(left([trip()], lines, "2027-08-05")).toBeCloseTo(3000 - 166.67 + 800, 2);
  });
  it("takes an earlier purchase that the person chose, also from before the plan", () => {
    const flight = out("2027-04-03", "Airline", 800, "Travel", "flight"); const early = out("2027-01-03", "Airline", 800, "Travel", "flight");
    expect(cost([trip({ marks: { flight: true } })], [flight], "2027-04-10")).toMatchObject({ setAside: 400, used: 800, saved: 400 });
    expect(cost([trip({ marks: { flight: true } })], [flight], "2027-05-10").setAside).toBe(400);
    expect(cost([trip({ marks: { flight: true } })], [early], "2027-02-10")).toMatchObject({ setAside: 240, used: 0 }); expect(cost([trip()], [flight], "2027-04-10").used).toBe(0);
  });
});

describe("savings goals", () => {
  it("shares what is missing over the months up to its last one, or takes a fixed amount", () => {
    expect(cost([laptop()], [], "2026-12-10")).toMatchObject({ setAside: 200, saved: 200 }); expect(cost([laptop()], [], "2027-11-10")).toMatchObject({ setAside: 200, saved: 2400, isReached: true, state: "saving" });
    const steady = laptop({ due: "", monthly: 500, saved: 600 }); expect(["2026-12", "2027-03", "2027-04"].map((month) => cost([steady], [], `${month}-10`).setAside)).toEqual([500, 300, 0]);
    expect(goalReachedIn(1800, 500, "2026-12")).toBe("2027-03"); expect(goalReachedIn(1300, 500, "2026-12", 1)).toBe("2027-03"); expect(goalReachedIn(1000, 500, "2026-12")).toBe("2027-01");
  });
  it("skips a month or takes another amount, and the plan adjusts", () => {
    expect(cost([laptop({ months: { "2026-12": 0 } })], [], "2026-12-10")).toMatchObject({ setAside: 0, saved: 0 }); expect(cost([laptop({ months: { "2026-12": 0 } })], [], "2027-01-10").setAside).toBe(218.18);
    expect(cost([laptop({ months: { "2026-12": 1300 } })], [], "2027-01-10").setAside).toBe(100); expect(cost([laptop({ months: { "2026-12": 9999 } })], [], "2026-12-10").setAside).toBe(2400);
    // Its month went by without all the money: it stops, and does not ask for the rest at once.
    expect(cost([laptop({ due: "2026-12-01", months: { "2026-12": 100 } })], [], "2027-01-10")).toMatchObject({ setAside: 0, saved: 100, isReached: false });
    expect(cost([laptop({ changes: [{ from: "2027-01", amount: 1400, every: 0, due: "", monthly: 300 }] })], [], "2027-01-10")).toMatchObject({ setAside: 300, saved: 500 });
  });
  it("lowers what is left to spend, and a purchase from it is not taken off again", () => {
    const buy = out("2027-12-05", "Tech Barn", 2200, "Living", "buy"); expect(left([laptop()], [], "2026-12-10")).toBe(2800); expect(left([laptop()], [], "2027-12-10")).toBe(3000);
    const used = laptop({ finished: "2027-12", marks: { buy: true } }); expect(cost([used], [buy], "2027-12-10")).toMatchObject({ used: 2200, givenBack: 200, state: "done", saved: 0 }); expect(left([used], [buy], "2027-12-10")).toBe(3200);
    // Without a purchase in the app nothing comes back, because nothing was entered as spent.
    expect(left([laptop({ finished: "2027-12" })], [], "2027-12-10")).toBe(3000); expect(cost([laptop({ finished: "2027-12" })], [], "2028-01-10")).toMatchObject({ state: "done", used: 0 });
  });
  it("gives back what is taken out early, but not money from before", () => {
    const early = laptop({ out: { "2027-01": 300 } }); expect(cost([early], [], "2027-01-10")).toMatchObject({ givenBack: 300, saved: 100, reason: "taken" }); expect(left([early], [], "2027-01-10")).toBe(3000 - 200 + 300); expect(cost([early], [], "2027-02-10").setAside).toBe(230);
    expect(cost([laptop({ saved: 1000, amount: 3400, out: { "2026-12": 500 } })], [], "2026-12-10")).toMatchObject({ givenBack: 200, kept: 300, saved: 700 });
  });
  it("says once that it is reached, and is never a bill, spending or something that comes up", () => {
    const titles = (change = {}) => needsAttention(book([laptop({ saved: 2400, ...change })]), "2026-12-10").map((item) => item.title); expect(titles()).toEqual(["You reached your goal: New laptop"]); expect(titles({ reachedSeen: true })).toEqual([]); expect(titles({ finished: "2026-12" })).toEqual([]);
    const ledger = book([laptop()], [out("2026-12-04", "Shop", 100, "Living")]); expect(dueThisMonth(ledger, "2027-11-01")).toEqual([]); expect(costsToAskAbout(ledger, "2028-06-01")).toEqual([]); expect(totalsIn(ledger, monthRange("2026-12")).spent).toBe(100);
  });
  it("converts every amount when the main currency changes", () => {
    const [goal, cheaper, gone] = convertSetAside([laptop({ saved: 100, monthly: 50, months: { "2026-12": 20 }, out: { "2027-01": 10 }, changes: [{ from: "2027-01", amount: 2000, every: 0, monthly: 60 }] }), insurance(), { id: "x", removed: true } as SetAside], 0.5, "now")!;
    expect(goal).toMatchObject({ amount: 1200, saved: 50, monthly: 25, months: { "2026-12": 10 }, out: { "2027-01": 5 }, changes: [{ amount: 1000, monthly: 30 }], updated: "now" }); expect(cheaper.amount).toBe(570); expect(gone).toEqual({ id: "x", removed: true });
  });
});

describe("in step with the rest of the app", () => {
  const history = listMonthsInclusive("2026-09", "2027-02").flatMap((month) => [out(`${month}-05`, "Shop", 1000, "Living")]);
  const yearly = [out("2025-03-03", "Northline Insurance", 1140, "Insurance"), out("2026-03-03", "Northline Insurance", 1140, "Insurance"), ...history];

  it("forecasts the bill once, and set-aside money is no spending", () => {
    const without = forecastMonth(book([], yearly), "2027-03-01"); const planned = forecastMonth(book([insurance()], yearly), "2027-03-01");
    expect(without.due.filter((item) => item.name === "Northline Insurance")).toHaveLength(1); expect(planned.due.filter((item) => item.name === "Northline Insurance")).toHaveLength(1);
    expect(planned.expected).toEqual(without.expected); expect(forecastMonth(book([insurance()], yearly), "2027-01-10").expected).toEqual(forecastMonth(book([], yearly), "2027-01-10").expected);
    expect(planned.expectedInBudget).toBe(without.expectedInBudget - 1140);
    expect(totalsIn(book([insurance()], yearly), monthRange("2027-01"))).toEqual(totalsIn(book([], yearly), monthRange("2027-01")));
  });
  it("does not call its category over budget", () => {
    const lines = [...yearly, paid("2027-03-04")]; const titles = (plans: SetAside[]) => needsAttention(book(plans, lines), "2027-03-10").map((item) => item.title).join();
    expect(titles([])).toContain("Insurance"); expect(titles([insurance()])).toBe(""); expect(setAsideFor(book([insurance()], lines), "insurance", monthRange("2027-03"))).toBe(1140);
  });
  it("stays one cost when the bill is marked as not a subscription", () => {
    const ledger = book([insurance()], yearly, { notRegular: [patternId({ flow: "spent", shop: "northline insurance" })] });
    expect(findBills(ledger, "2027-03-01").some((bill) => bill.name === "Northline Insurance")).toBe(false); expect(dueThisMonth(ledger, "2027-03-01").filter((item) => item.flow === "spent" && /Northline/.test(item.name))).toHaveLength(1);
    expect(stillToSpend(ledger, "2027-03-01")!.left).toBe(2905 - dueThisMonth(ledger, "2027-03-01").filter((item) => item.name === "Shop").reduce((total, item) => total + item.amount, 0));
  });
  it("pays a bill whose price went up", () => {
    const lines = [...yearly, paid("2027-03-03", 1250)]; const item = cost([insurance()], lines, "2027-03-10");
    expect(item).toMatchObject({ used: 1140, givenBack: 0, due: "2028-03-03" }); expect(item.payments[0].entry.amount).toBe(1250);
  });
  it("knows the bill under a new shop name, and does not count it twice a year later", () => {
    const renamed = [...yearly, paid("2027-03-04", 1180, "NL Insure Group"), out("2028-03-04", "NL Insure Group", 1180, "Insurance"), ...listMonthsInclusive("2028-10", "2029-02").map((month) => out(`${month}-05`, "Shop", 1000, "Living"))];
    expect(cost([insurance()], renamed, "2027-03-10").used).toBe(1140);
    const ledger = book([insurance()], renamed); expect(coveredBy(setAsideNow(ledger, "2029-03-01"), "nl insure group")?.id).toBe("ins");
    expect(findBills(ledger, "2029-03-01").some((bill) => bill.name === "NL Insure Group" && bill.cycle === "year")).toBe(true);
    expect(dueThisMonth(ledger, "2029-03-01").filter((item) => item.category === "Insurance").map((item) => item.name)).toEqual(["Northline Insurance"]);
    // A shop that is paid every month is never taken for it.
    const monthly = listMonthsInclusive("2026-12", "2027-03").map((month) => out(`${month}-02`, "Car Insure", 1150, "Insurance")); expect(cost([insurance()], monthly, "2027-03-10").used).toBe(0);
  });
  it("follows a category that gets a new name", () => {
    const ledger = createLedger({ transactions: [out("2027-07-02", "Hotel", 500, "Holidays")], income: [], incomeCategories: [], expenseCategories: [{ id: "c1", name: "Holidays", target_amount: 0 }], preferences: { baseCurrency: "CAD", exchangeRates: [], setAside: [trip({ categoryId: "c1" })] } } as any);
    expect(setAsideNow(ledger, "2027-07-10").costs[0].used).toBe(500);
  });
  it("ignores a plan it cannot read", () => expect(setAsideNow(book([{ id: "x" }, null, { ...insurance(), amount: Number.NaN }, { id: "ins", updated: "", removed: true }] as any), "2027-01-10").costs).toEqual([]));
});

describe("two devices", () => {
  it("keeps the later change of each cost", () => {
    const old = insurance(); const mine = insurance({ amount: 1200, updated: "2026-12-03T00:00:00Z" }); const theirs = trip({ updated: "2026-12-02T00:00:00Z" });
    expect(mergeSetAside([old, theirs], [mine])).toEqual([mine, theirs]); expect(mergeSetAside([mine], [old, theirs])).toEqual([mine, theirs]);
    const removed = { ...old, removed: true as const, updated: "2026-12-04T00:00:00Z" }; expect(mergeSetAside([removed], [mine])[0].removed).toBe(true); expect(mergeSetAside(undefined, undefined)).toEqual([]);
  });
});

describe("over random books and 24 months", () => {
  let seed = 7; const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647; const pick = <T,>(list: T[]) => list[Math.floor(random() * list.length)]; const upTo = (value: number) => Math.floor(random() * value);
  const day = (month: string) => `${month}-${String(1 + upTo(28)).padStart(2, "0")}`; const months = listMonthsInclusive("2026-03", "2028-02");
  it("sets aside exactly what is used, given back or still reserved", () => {
    const seen = { used: 0, givenBack: 0, off: 0, skipped: 0, reserved: 0, early: 0, kept: 0, goals: 0 };
    for (let round = 0; round < 1500; round += 1) {
      const lines: Line[] = []; const plans: SetAside[] = [];
      for (let index = 0; index < 1 + upTo(4); index += 1) {
        const start = months[upTo(12)]; const every = pick([0, 3, 6, 12] as const); const amount = 50 + upTo(200000) / 100; const due = day(addMonthsToKey(start, upTo(12))); const isBill = random() < 0.6; const name = `Shop ${"ABCD"[index]}`; const category = pick(["Living", "Insurance", "Travel"]);
        const marks: Record<string, boolean> = {}; const skipped: Record<string, string> = {};
        for (let turn = 0, date = due; date.slice(0, 7) <= "2028-02" && turn < 9; turn += 1, date = `${addMonthsToKey(date.slice(0, 7), every || 99)}${due.slice(7)}`) {
          if (random() < 0.2) { skipped[date] = addMonthsToKey(date.slice(0, 7), upTo(3)); continue; }
          for (let part = 0; part < (isBill ? 1 : 1 + upTo(4)); part += 1) { const line = out(day(addMonthsToKey(date.slice(0, 7), upTo(6) - 3)), random() < 0.8 ? name : "Renamed", Math.round(amount * (isBill ? 0.5 + random() : random()) * 100) / 100, category); lines.push(line); if (random() < 0.25) marks[line.id] = random() < 0.7; }
        }
        plans.push({ id: `p${index}`, updated: "", name, category, kind: isBill ? "bill" : "purchases", shops: [`shop ${"abcd"[index]}`], amount, due, every, start, saved: random() < 0.6 ? Math.round(amount * random() * 130) / 100 : 0, marks, skipped, off: random() < 0.2 ? addMonthsToKey(start, upTo(20)) : undefined,
          changes: random() < 0.4 ? [{ from: addMonthsToKey(start, upTo(10)), amount: 50 + upTo(2000), every: every || 12, ...(random() < 0.5 ? { move: [due, day(addMonthsToKey(due.slice(0, 7), upTo(4)))] as [string, string] } : {}) }] : undefined });
      }
      if (random() < 0.7) {
        const start = months[upTo(12)]; const dated = random() < 0.5; const goal = laptop({ id: "goal", start, due: dated ? `${addMonthsToKey(start, upTo(16))}-01` : "", monthly: dated ? undefined : 20 + upTo(400), amount: 200 + upTo(5000), saved: random() < 0.6 ? upTo(3000) : 0, months: {}, out: {}, marks: {} });
        for (const month of months) { if (random() < 0.15) goal.months![month] = pick([0, upTo(600)]); if (random() < 0.1) goal.out![month] = 1 + upTo(500); }
        const end = addMonthsToKey(start, 4 + upTo(14)); const fate = random(); if (fate < 0.3) { goal.finished = end; if (random() < 0.7) { const line = out(day(end), "Tech Barn", 100 + upTo(4000), "Living"); lines.push(line); goal.marks![line.id] = true; } } else if (fate < 0.5) goal.off = end;
        plans.push(goal); seen.goals += 1;
      }
      const ledger = book(plans, lines); const { costs } = setAsideNow(ledger, "2028-02-28"); const claimed = costs.flatMap((item) => item.payments.map(({ entry }) => entry)); expect(new Set(claimed).size).toBe(claimed.length);
      for (const item of costs) {
        let reserved = item.item.saved || 0; let taken = 0; let back = 0;
        for (const month of item.months) {
          expect(Math.min(month.setAside, month.used, month.givenBack, month.reserved)).toBeGreaterThanOrEqual(0);
          reserved = reserved + month.setAside - month.used - month.givenBack - month.kept; expect(reserved).toBeCloseTo(month.reserved, 1);
          // Never more comes back to Left to spend than was taken off it until then.
          taken += month.setAside; back += month.givenBack; expect(back).toBeLessThanOrEqual(taken + 0.01); seen.kept += Number(month.kept > 0);
          seen.used += Number(month.used > 0); seen.givenBack += Number(month.givenBack > 0);
        }
        const total = (key: "setAside" | "used" | "givenBack" | "kept") => item.months.reduce((sum, month) => sum + month[key], 0);
        expect(Math.abs(Math.round(((item.item.saved || 0) + total("setAside") - total("used") - total("givenBack") - total("kept") - item.saved - item.ahead) * 100))).toBe(0);
        expect(total("kept")).toBeLessThanOrEqual((item.item.saved || 0) + 0.01);
        for (const { entry, used } of item.payments) expect(used).toBeLessThanOrEqual(entry.amount);
        // Any month on its own says the same as the whole run.
        const at = item.months[upTo(item.months.length)]; expect(setAsideNow(ledger, `${at.month}-15`).costs.find(({ id }) => id === item.id)).toMatchObject({ setAside: at.setAside, used: at.used, givenBack: at.givenBack });
        if (item.state === "off") { seen.off += 1; expect(item.saved + item.ahead).toBe(0); } if (Object.keys(item.item.skipped || {}).length) seen.skipped += 1; if (item.saved > 0) seen.reserved += 1;
        if (item.payments.some(({ entry, due }) => entry.date.slice(0, 7) < due.slice(0, 7))) seen.early += 1;
      }
    }
    for (const [name, times] of Object.entries(seen)) expect(times, name).toBeGreaterThan(100);
  }, 120_000);
});
