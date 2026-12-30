import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MonthlyAnalysis } from "../../src/components/MonthlyAnalysis";
import { renderWithProviders } from "../utils/renderWithProviders";
import { makeExpenseCategory, makeIncome, makeIncomeCategory, makeTransaction } from "../utils/fixtures";

describe("MonthlyAnalysis", () => {
  it("lets users select a month and updates the analysis totals", () => {
    renderWithProviders(
      <MonthlyAnalysis
        expenseCategories={[makeExpenseCategory({ target_amount: 500 })]}
        incomeCategories={[makeIncomeCategory({ target_amount: 5000 })]}
        allTransactions={[
          makeTransaction({ id: "march-expense", date: "2026-03-08", amount: 75 }),
          makeTransaction({ id: "april-expense", date: "2026-04-10", amount: 120 }),
        ]}
        allIncome={[
          makeIncome({ id: "march-income", date: "2026-03-01", amount: 2000 }),
          makeIncome({ id: "april-income", date: "2026-04-01", amount: 4500 }),
        ]}
      />,
    );

    const monthSelector = screen.getByLabelText("Select analysis month");
    fireEvent.change(monthSelector, { target: { value: "2026-04" } });

    expect(screen.getByText(/April 2026/)).toBeInTheDocument();
    expect(screen.getAllByText("$120.00").length).toBeGreaterThan(0);
    expect(screen.getAllByText("$4,500.00").length).toBeGreaterThan(0);
    expect(screen.queryByText("$75.00")).not.toBeInTheDocument();
  });

  const show = (amounts: Record<string, number>, targets: Record<string, number> = {}) => {
    const names = ["Food", "Bus", "Gifts", "Rent"];
    const view = renderWithProviders(<MonthlyAnalysis incomeCategories={[]} allIncome={[]} expenseCategories={names.map((name) => makeExpenseCategory({ id: name, name, target_amount: targets[name] || 0 }))}
      allTransactions={Object.entries(amounts).map(([name, amount]) => makeTransaction({ id: name, date: "2026-04-10", amount, category_id: name, category_name: name }))} />);
    fireEvent.change(screen.getByLabelText("Select analysis month"), { target: { value: "2026-04" } });
    const section = within(view.container.querySelector("h3")!.closest("section")!);
    const bar = (name: string) => (section.getByText(name).closest(".rounded-lg")!.querySelector(".h-1\\.5 > div") as HTMLElement).style.width;
    return { section, bar };
  };

  it("says when nothing was spent, and keeps the categories behind a button", () => {
    const { section, bar } = show({}, { Food: 100 });
    expect(section.getByText("No spending this month")).toBeInTheDocument(); expect(section.queryByText("Food")).toBeNull();
    fireEvent.click(section.getByRole("button", { name: "Show all categories" }));
    expect(bar("Food")).toBe("0%"); expect(bar("Bus")).toBe("0%");
  });

  it("lists spending first and folds the rest, with bars that match the percentage", () => {
    const { section, bar } = show({ Food: 300, Bus: 0.01, Gifts: -20 }, { Food: 100, Rent: 900 });
    expect(section.queryByText("Rent")).toBeNull();
    expect(bar("Food")).toBe("100%"); expect(bar("Bus")).toBe("2%"); expect(bar("Gifts")).toBe("0%");
    fireEvent.click(section.getByRole("button", { name: "Show all categories" })); expect(bar("Rent")).toBe("0%");
    fireEvent.click(section.getByRole("button", { name: "Hide categories without spending" })); expect(section.queryByText("Rent")).toBeNull();
  });
});
