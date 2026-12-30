import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLocation } from "react-router-dom";
import { CategoryManager } from "../../src/components/CategoryManager";
import { Home } from "../../src/components/Home";
import { Reports } from "../../src/components/Reports";
import { TransactionsView } from "../../src/components/TransactionsView";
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
const section = (name: string) => within(screen.getByRole("heading", { name }).closest("section")!);

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-06-15T10:00:00")); });
afterEach(() => vi.useRealTimers());

describe("Home", () => {
  it("answers the three questions, with invested money apart from spending", () => {
    show(<Home />);
    // Budgets without the index fund: 1,700. Spent 1,610.
    expect(section("How much can I still spend this month?").getByText("$90.00")).toBeInTheDocument();
    for (const amount of ["$3,000.00", "$1,610.00", "$500.00", "$890.00"]) expect(screen.getByText(amount)).toBeInTheDocument();
    const attention = section("What needs attention?");
    expect(attention.getAllByRole("listitem")).toHaveLength(1);
    expect(attention.getByText(/Shopping is \$160 over its budget/)).toBeInTheDocument();
    expect(section("What’s coming up?").getByText(/By month end you will have spent about/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Smart Forecast|Saving Velocity|Optimized|Steady Growth|allocated budget|balance/i);
  });

  it("opens the entries behind a number", () => {
    show(<Home />);
    fireEvent.click(screen.getByRole("link", { name: "$1,610.00" }));
    expect(address().pathname).toBe("/transactions");
    expect(Object.fromEntries(address().searchParams)).toEqual({ flow: "spent", start: "2026-06-01", end: "2026-06-30" });
  });

  it("folds the categories within budget", () => {
    show(<Home />);
    expect(screen.queryByText("Groceries")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Show all 3/ }));
    expect(screen.getByText("Groceries")).toBeInTheDocument();
    expect(screen.queryByText("Index fund")).not.toBeInTheDocument();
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

describe("Reports", () => {
  it("adds up a year, month by month", () => {
    show(<Reports />, "/reports?year=2026");
    const rows = within(screen.getByRole("table")).getAllByRole("row").map((row) => [...row.querySelectorAll("td")].map((cell) => Number(cell.textContent!.replace(/[^\d.-]/g, ""))));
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

  it("ignores an address that makes no sense", () => {
    show(<Reports />, "/reports?month=2026-99&compare=x");
    expect(screen.getByLabelText("Choose a month")).toHaveValue("2026-06");
  });

  it("shows an empty month without inventing anything", () => {
    show(<Reports />, "/reports", empty);
    expect(screen.getByText("No spending in this time.")).toBeInTheDocument();
    expect(screen.getByText(/no savings rate/)).toBeInTheDocument();
    expect(document.querySelectorAll("[data-bar]")).toHaveLength(0);
  });
});

describe("the entries behind a number", () => {
  const list = (route: string) => show(<TransactionsView transactions={seed.transactions} income={seed.income} expenseCategories={seed.expenseCategories} incomeCategories={seed.incomeCategories} onRefresh={() => {}} />, route);
  it("add up to that number, and can be left again", () => {
    list("/transactions?flow=spent&start=2026-06-01&end=2026-06-30");
    expect(within(screen.getByRole("region", { name: "Shown entries" })).getByText("3 entries, $1,610.00 in total")).toBeInTheDocument();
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
