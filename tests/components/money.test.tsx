import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLocation } from "react-router-dom";
import { CategoryManager } from "../../src/components/CategoryManager";
import { Home } from "../../src/components/Home";
import { Reports } from "../../src/components/Reports";
import { TransactionsView } from "../../src/components/TransactionsView";
import { partBudgets } from "../utils/partBudgets";
import { renderWithProviders } from "../utils/renderWithProviders";

// Invented entries.
const out = (date: string, vendor: string, amount: number, category_name: string) => ({ id: `${date}-${vendor}`, date, vendor, amount, category_name, category_id: category_name, currency: "CAD", notes: "" });
const pay = (date: string, amount = 3000) => ({ id: `pay-${date}`, date, source: "Lumen Labs", amount, category: "Salary", category_id: "Salary", currency: "CAD", notes: "" });
const months = ["2026-01", "2026-02", "2026-03", "2026-04", "2026-05"];
const seed = {
  user: { uid: "u", email: "sam@example.com", displayName: "Sam" },
  preferences: { baseCurrency: "CAD", exchangeRates: [], coreExcludedCategories: [] },
  expenseCategories: [["Rent", 1200], ["Groceries", 400], ["Shopping", 100], ["Index fund", 500]].map(([name, target_amount]) => ({ id: name, name, target_amount })),
  incomeCategories: [{ id: "Salary", name: "Salary", target_amount: 3000 }],
  transactions: [
    ...months.flatMap((month, index) => [out(`${month}-01`, "Maple Property", 1200, "Rent"), out(`${month}-08`, "Fresh Basket", 180 + index * 7, "Groceries"), out(`${month}-${20 + (index % 2) * 7}`, `Market ${"ABCDE"[index]}`, 40 + index * 35, "Groceries"), out(`${month}-06`, "Fund Co", 500, "Index fund")]),
    out("2026-06-01", "Maple Property", 1200, "Rent"), out("2026-06-08", "Fresh Basket", 150, "Groceries"), out("2026-06-06", "Fund Co", 500, "Index fund"), out("2026-06-12", "Gadget Hub", 260, "Shopping"),
  ],
  income: [...months, "2026-06"].map((month) => pay(`${month}-02`)),
} as any;
const empty = { ...seed, transactions: [], income: [] };
const Address = () => { const { pathname, search } = useLocation(); return <output data-testid="address">{pathname + search}</output>; };
const address = () => new URL(screen.getByTestId("address").textContent!, "http://x");
const show = (page: React.ReactElement, route = "/", data = seed) => renderWithProviders(<>{page}<Address /></>, { seed: data, route });
const section = (name: string) => within(screen.getByRole("heading", { name, level: 2 }).closest("section")!);

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-06-15T10:00:00")); });
afterEach(() => vi.useRealTimers());

describe("Home", () => {
  it("answers the three questions, with invested money apart from spending", () => {
    show(<Home />);
    // Budgets without the index fund: 1,700. Spent 1,610.
    expect(section("Left to spend").getByText("$90")).toBeInTheDocument();
    for (const amount of ["$3,000", "$1,610", "$500", "$890"]) expect(section("Left to spend").getAllByText(amount)[0]).toBeInTheDocument();
    const attention = section("Needs a look");
    expect(attention.getAllByRole("link")).toHaveLength(1);
    expect(attention.getByText(/Shopping is \$160 over its budget/)).toBeInTheDocument();
    expect(section("Coming up").getByText("Expected spending")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Smart Forecast|Saving Velocity|Optimized|Steady Growth|allocated budget|balance/i);
  });

  it("draws a bar that stays true when more went out than came in", () => {
    const widths = () => Object.fromEntries([...document.querySelectorAll<HTMLElement>("[data-part]")].map((part) => [part.dataset.part, Math.round(parseFloat(part.style.width) || 0)]));
    const view = show(<Home />);
    expect(widths()).toEqual({ spent: 54, invested: 17, "left-over": 0 }); expect(document.querySelector("[data-made-line]")).toBeNull();
    view.unmount();
    // 2,110 went out and 1,055 came in: the bar is all that went out, with a line halfway.
    const short = show(<Home />, "/", { ...seed, income: [...months.map((month) => pay(`${month}-02`)), pay("2026-06-02", 1055)] });
    expect(widths()).toEqual({ spent: 76, invested: 24 });
    expect(document.querySelector<HTMLElement>("[data-made-line]")!.style.left).toBe("50%");
    expect(document.body).toHaveTextContent("You made $1,055 so far, the line in the bar. You spent $555 more than that, and invested $500.");
    short.unmount();
    show(<Home />, "/", { ...seed, income: months.map((month) => pay(`${month}-02`)) });
    expect(widths()).toEqual({ spent: 76, invested: 24 }); expect(screen.getByText("No income was entered for this time yet.")).toBeInTheDocument();
  });

  it("opens the entries behind a number", () => {
    show(<Home />);
    fireEvent.click(screen.getByRole("link", { name: "$1,610" }));
    expect(address().pathname).toBe("/transactions");
    expect(Object.fromEntries(address().searchParams)).toEqual({ flow: "spent", start: "2026-06-01", end: "2026-06-30" });
  });

  it("lists the six categories closest to their budget, paid bills last, and folds the rest", () => {
    const more = ["Pets", "Books", "Garden", "Toys"].map((name, index) => ({ id: name, name, target_amount: 100 + index }));
    show(<Home />, "/", { ...seed, expenseCategories: [...seed.expenseCategories, ...more], transactions: [...seed.transactions, out("2026-06-10", "Vet", 90, "Pets")] });
    const names = () => section("Categories").getAllByRole("listitem").map((item) => item.querySelector("a > span > span")!.textContent);
    expect(names()).toHaveLength(6); expect(names().slice(0, 3)).toEqual(["Shopping", "Pets", "Groceries"]); expect(names()).not.toContain("Rent");
    fireEvent.click(screen.getByRole("button", { name: "Show all 7" }));
    expect(names().at(-1)).toBe("Rent"); expect(names()).not.toContain("Index fund");
  });

  it("draws spending day by day, and reads out a day by keyboard and by pointing", () => {
    show(<Home />); const chart = screen.getByRole("slider", { name: "Spending by day" }); const line = (name: string) => chart.querySelector(`[data-line="${name}"]`);
    expect(chart).toHaveAttribute("aria-valuetext", expect.stringMatching(/^\$1,610 spent by Jun\s15, usually \$1,3\d\d, budget \$1,700$/)); expect(line("budget")).not.toBeNull(); expect(line("usual")).not.toBeNull();
    fireEvent.keyDown(chart, { key: "Home" }); expect(chart).toHaveAttribute("aria-valuetext", expect.stringMatching(/\$1,200 spent by Jun\s1,/));
    fireEvent.keyDown(chart, { key: "End" }); expect(chart).toHaveAttribute("aria-valuetext", expect.stringMatching(/Jun\s30 is still to come/));
    chart.getBoundingClientRect = () => ({ left: 0, width: 290 }) as DOMRect;
    fireEvent(chart, new MouseEvent("pointermove", { clientX: 80, bubbles: true })); expect(chart).toHaveAttribute("aria-valuetext", expect.stringMatching(/\$1,350 spent by Jun\s9,/));
    fireEvent.blur(chart); expect(chart).toHaveAttribute("aria-valuenow", "15");
  });

  it("draws no chart before the first entry of the month", () => {
    show(<Home />, "/", { ...seed, transactions: seed.transactions.filter((entry: any) => entry.date < "2026-06") });
    expect(screen.queryByRole("slider")).toBeNull(); expect(document.body).toHaveTextContent("Your spending shows here day by day");
  });

  it("lists the six latest entries, newest first", () => {
    show(<Home />); const rows = section("Latest entries").getAllByRole("listitem");
    expect(rows).toHaveLength(6); expect(rows[0]).toHaveTextContent("Gadget HubJun 12, Shopping$260.00"); expect(rows.map((row) => row.textContent).join()).toContain("+$3,000.00");
  });

  it("marks a guessed bill, and takes it out when it is not regular", () => {
    const updatePreferences = vi.fn(async () => {}); const gym = months.map((month) => out(`${month}-24`, "City Gym", 40, "Shopping"));
    renderWithProviders(<Home />, { seed: { ...seed, transactions: [...seed.transactions, ...gym] }, firebase: { updatePreferences } as any });
    const coming = section("Coming up"); expect(coming.getByText("Jun 24, a guess")).toBeInTheDocument();
    fireEvent.click(coming.getByRole("button", { name: /City Gym/ })); fireEvent.click(coming.getByRole("button", { name: "Not a regular bill" }));
    expect(updatePreferences).toHaveBeenCalledWith({ notRegular: ["spent|city gym"] });
  });

  it("says once when categories that were left out before count as spending now", () => {
    const updatePreferences = vi.fn(async () => {}); const preferences = { ...seed.preferences, coreExcludedCategories: ["Rent", "Index fund"] };
    const view = renderWithProviders(<Home />, { seed: { ...seed, preferences }, firebase: { updatePreferences } as any });
    expect(screen.getByRole("region", { name: "What changed" })).toHaveTextContent("Rent, which you left out of some totals before, now counts as spending.");
    fireEvent.click(screen.getByRole("button", { name: "Got it" })); expect(updatePreferences).toHaveBeenCalledWith({ coreNoticeRead: true });
    view.unmount(); renderWithProviders(<Home />, { seed: { ...seed, preferences: { ...preferences, coreNoticeRead: true } } });
    expect(screen.queryByRole("region", { name: "What changed" })).not.toBeInTheDocument();
  });

  it("says why there is no estimate with little history", () => {
    show(<Home />, "/", { ...seed, transactions: seed.transactions.filter((item: any) => item.date >= "2026-05"), income: [pay("2026-05-02")] });
    expect(screen.getByText(/needs two full months of entries. You have one so far/)).toBeInTheDocument();
  });

  it("helps to start when the app is empty", () => {
    show(<Home />, "/", empty);
    fireEvent.click(screen.getByRole("button", { name: "Add your first entry" }));
    expect(address().pathname).toBe("/transactions");
  });
});

describe("Home with budgets for only some categories", () => {
  const load = (options = {}) => { vi.setSystemTime(new Date("2026-12-18T10:00:00")); return partBudgets(options) as any; };

  it("leads with what was spent, and gives no false alarm", () => {
    show(<Home />, "/", load()); const top = section("Spent so far");
    expect(top.getAllByText("$4,860")[0]).not.toHaveClass("text-fintech-danger"); expect(top.getByText(/^\$399 more than usual by this day$/)).toBeInTheDocument(); expect(top.queryByText(/A usual month|Expected at month end|You made/)).toBeNull();
    expect(top.getByText("You invested $5,860 more than was left.")).toBeInTheDocument(); expect(top.getByRole("button", { name: "Set budgets from what you usually spend" })).toBeInTheDocument(); expect(top.getAllByText("$4,860")).toHaveLength(2);
    expect(section("Categories").getByText("$110 over in the 4 categories with a budget")).toBeInTheDocument();
    expect(document.querySelector("[data-cut]")).toBeNull();
    expect(document.body).toHaveTextContent("$110 over budget in the 4 categories with a budget."); expect(document.body).not.toHaveTextContent("$3,860");
    expect(top.getByText("-$5,860")).not.toHaveClass("text-fintech-danger");
    expect(document.querySelector('[data-line="usual"]')).not.toBeNull(); expect(document.querySelector('[data-line="budget"]')).toBeNull();
    for (const part of document.querySelectorAll<HTMLElement>("[data-part]")) expect(part.style.minWidth).toBe("6px");
  });

  it("leads with the budget when it is for most of the spending, and says which categories", () => {
    show(<Home />, "/", load({ rent: 200 })); const top = section("Over your budget");
    expect(top.getByText("$110")).toBeInTheDocument(); expect(top.getByRole("slider")).toHaveAttribute("aria-valuetext", expect.stringMatching(/^\$1,110 spent by Dec\s18, .*budget \$1,000$/)); expect(top.getByText("You spent $1,110 of a $1,000 budget in the 4 categories with a budget.")).toBeInTheDocument();
    expect(section("Categories").getByText("$950 spent in categories without a budget.")).toBeInTheDocument();
  });

  it("keeps ordinary amounts readable beside a very large investment", () => {
    const seedOf = () => { const data = load(); return { ...data, income: data.income.map((item: any) => (item.date.startsWith("2026-12") ? { ...item, amount: 8800 } : item)) }; };
    const home = show(<Home />, "/", seedOf()); const part = (name: string) => parseFloat(document.querySelector<HTMLElement>(`[data-part="${name}"]`)!.style.width);
    expect(section("Spent so far").getByText("You invested $36,060 more than was left.")).toBeInTheDocument(); expect(document.querySelector("[data-cut]")).not.toBeNull(); expect(part("spent")).toBeGreaterThan(25); home.unmount();
    show(<Reports />, "/reports", seedOf()); const top = section("Spent so far");
    expect(top.getAllByText("$4,860.00")).toHaveLength(2); expect(top.getByText("-$36,060.00").closest("div")).toHaveTextContent("Left over so far-$36,060.00"); expect(top.queryByText("Savings rate")).toBeNull();
    const months = section("Where each month went"); expect(months.getByText("Invested in December was $40,000. That bar is cut short to keep the other months readable.")).toBeInTheDocument();
    const spent = [...document.querySelectorAll<HTMLElement>('[data-bar-part="spent"]')].map((bar) => parseFloat(bar.style.height)); expect(Math.min(...spent)).toBeGreaterThan(25);
  });

  it("writes a refund as in Entries", () => {
    show(<Home />, "/", { ...seed, transactions: [...seed.transactions, out("2026-06-14", "Fresh Basket", -24.5, "Groceries")] });
    const first = section("Latest entries").getAllByRole("listitem")[0]; expect(first).toHaveTextContent("Fresh BasketJun 14, Groceries, refund+$24.50"); expect(within(first).getByText("+$24.50")).toHaveClass("text-fintech-success");
  });

  it("saves suggested budgets only when asked, without the ones that were unticked", async () => {
    const save = vi.fn(async () => {}); renderWithProviders(<Home />, { seed: load(), firebase: { updateExpenseCategoryTarget: save } }); const open = () => fireEvent.click(screen.getByRole("button", { name: "Set budgets from what you usually spend" }));
    open(); expect(screen.getByLabelText("Budget for Rent")).toHaveValue("3000"); expect(screen.queryByLabelText("Budget for Groceries")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" })); expect(screen.queryByLabelText("Budget for Rent")).toBeNull();
    open(); fireEvent.click(screen.getByRole("checkbox", { name: /Shopping/ })); fireEvent.change(screen.getByLabelText("Budget for Rent"), { target: { value: "0" } });
    expect(screen.getByRole("button", { name: "Save 1 budget" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Budget for Rent"), { target: { value: "3100" } }); expect(save).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Save 1 budget" }));
    expect(await screen.findByText("1 budget saved.")).toBeInTheDocument(); expect(save.mock.calls).toEqual([["Rent", 3100]]);
  });

  it("keeps the suggestions that could not be saved", async () => {
    const save = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("offline")).mockResolvedValue(undefined);
    renderWithProviders(<Home />, { seed: load(), firebase: { updateExpenseCategoryTarget: save } });
    fireEvent.click(screen.getByRole("button", { name: "Set budgets from what you usually spend" })); fireEvent.click(screen.getByRole("button", { name: "Save 2 budgets" }));
    expect(await screen.findByText("1 budget saved, but the rest was not. Please try again.")).toBeInTheDocument(); expect(screen.queryByLabelText("Budget for Rent")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save 1 budget" }));
    expect(await screen.findByText("2 budgets saved.")).toBeInTheDocument(); expect(save.mock.calls).toEqual([["Rent", 3000], ["Shopping", 380], ["Shopping", 380]]);
  });

  it("keeps red in Reports for spending more than was made", () => {
    const first = show(<Reports />, "/reports?month=2026-12", (vi.setSystemTime(new Date("2027-01-05T10:00:00")), partBudgets() as any));
    expect(screen.getAllByText("-$5,860.00")[0]).not.toHaveClass("text-fintech-danger"); first.unmount();
    show(<Reports />, "/reports?month=2026-12", { ...partBudgets(), income: [] } as any); expect(screen.getAllByText("-$44,860.00")[0]).toHaveClass("text-fintech-danger");
  });
});

describe("Home and Reports", () => {
  // One category with a regular food box, everyday shopping, a refund, and a wine box that usually comes on the 20th.
  const mixed = { ...seed, expenseCategories: seed.expenseCategories.map((category: any) => ({ ...category, target_amount: 0 })), transactions: [
    ...months.flatMap((month, index) => [out(`${month}-03`, "Food box", 200 + index, "Groceries"), out(`${month}-09`, "Market", [60, 180, 110, 60, 200][index], "Groceries"), out(`${month}-20`, "Wine club", 80, "Groceries")]),
    out("2026-06-03", "Food box", 190, "Groceries"), out("2026-06-09", "Market", 300, "Groceries"), out("2026-06-10", "Market", -40, "Groceries"), out("2026-06-11", "Wine club", 80, "Groceries"),
  ] };

  it("show the same amount for a category", () => {
    const home = show(<Home />, "/", mixed);
    const onHome = section("Needs a look").getByText(/^Groceries is/).textContent!.match(/\$[\d,]+/)![0]; home.unmount();
    show(<Reports />, "/reports", mixed);
    expect(screen.getByRole("button", { name: /^Groceries/ })).toHaveTextContent(`${onHome} more`); expect(onHome).toBe("$218");
  });

  it("say each thing once, and leave out what is zero", () => {
    const home = show(<Home />, "/", { ...mixed, transactions: mixed.transactions.filter((entry) => entry.vendor === "Market") });
    expect(section("Coming up").getByText(/of everyday spending/)).toHaveTextContent(/so far and \$/); expect(document.body).not.toHaveTextContent("in bills to come"); home.unmount();
    const reports = show(<Reports />, "/reports");
    expect(screen.getAllByText("Left over so far")).toHaveLength(1); expect(screen.getByText("Savings rate").nextSibling).toHaveTextContent("46%"); reports.unmount();
    show(<Reports />, "/reports", { ...seed, income: [] }); expect(screen.queryByText("Savings rate")).toBeNull();
  });
});

describe("Reports", () => {
  it("adds up a year, month by month", () => {
    show(<Reports />, "/reports?year=2026");
    const rows = within(screen.getByRole("table")).getAllByRole("row").map((row) => [...row.querySelectorAll("td [data-cents]")].map((cell) => Number(cell.textContent!.replace(/[^\d.-]/g, ""))));
    const [total, ...body] = [rows.at(-1)!, ...rows.slice(1, -1)];
    expect(body).toHaveLength(6);
    total.forEach((value, column) => expect(value).toBeCloseTo(body.reduce((sum, row) => sum + row[column], 0), 2));
    for (const [made, spent, invested, left] of [...body, total]) expect(left).toBeCloseTo(made - spent - invested, 2);
  });

  it("compares a running month with the same days, and shows the shop behind a change", () => {
    show(<Reports />, "/reports");
    expect(screen.getByText(/the same days of your last 5 full months/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Shopping/ }));
    fireEvent.click(screen.getByRole("link", { name: /Gadget Hub/ }));
    expect(Object.fromEntries(address().searchParams)).toEqual({ flow: "spent", category: "Shopping", shop: "Gadget Hub", start: "2026-06-01", end: "2026-06-30" });
  });

  it("keeps the period in the address, and survives a broken one", () => {
    show(<Reports />, "/reports?month=2026-05");
    expect(screen.getByLabelText("Choose a month")).toHaveValue("2026-05");
    fireEvent.click(screen.getByRole("button", { name: "Month before" }));
    expect(address().searchParams.get("month")).toBe("2026-04");
    fireEvent.click(screen.getByRole("button", { name: "Year" }));
    expect(address().searchParams.get("year")).toBe("2026");
  });

  it("has quick dates of whole months, next to the same months last year", () => {
    show(<Reports />, "/reports?start=2026-06-01&end=2026-06-15");
    fireEvent.click(screen.getByRole("button", { name: "Last 3 months" }));
    expect(Object.fromEntries(address().searchParams)).toEqual({ start: "2026-03-01", end: "2026-05-31", compare: "year" });
    expect(screen.getByRole("option", { name: "the same months last year" })).toBeInTheDocument();
    expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(5);
  });

  it("ignores an address that makes no sense", () => {
    show(<Reports />, "/reports?month=2026-99&compare=x");
    expect(screen.getByLabelText("Choose a month")).toHaveValue("2026-06");
  });

  it("shows an empty month without inventing anything", () => {
    show(<Reports />, "/reports", empty);
    expect(screen.getByText("No spending in this time.")).toBeInTheDocument();
    expect(screen.getByText(/No income was entered/)).toBeInTheDocument();
    expect(document.querySelectorAll("[data-bar]")).toHaveLength(0);
  });
});

describe("the entries behind a number", () => {
  const list = (route: string) => show(<TransactionsView transactions={seed.transactions} income={seed.income} expenseCategories={seed.expenseCategories} incomeCategories={seed.incomeCategories} onRefresh={() => {}} />, route);
  it("add up to that number, and can be left again", () => {
    list("/transactions?flow=spent&start=2026-06-01&end=2026-06-30");
    expect(within(screen.getByRole("region", { name: "Shown entries" })).getByText(/^3 of \d+ entries, \$1,610\.00$/)).toBeInTheDocument();
    expect(screen.queryByText("Fund Co")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    expect(address().search).toBe("");
    expect(screen.getAllByText("Fund Co").length).toBeGreaterThan(0);
  });
});

describe("Spending or Invested", () => {
  it("is suggested by name and can be changed", () => {
    const updatePreferences = vi.fn(async () => {});
    renderWithProviders(<CategoryManager />, { seed, firebase: { updatePreferences } as any });
    expect(screen.getByLabelText("Index fund counts as")).toHaveValue("invested");
    expect(screen.getByLabelText("Groceries counts as")).toHaveValue("spending");
    fireEvent.change(screen.getByLabelText("Groceries counts as"), { target: { value: "invested" } });
    expect(updatePreferences).toHaveBeenCalledWith({ categoryKinds: { groceries: { kind: "invested", by: "app" } } });
  });
});
