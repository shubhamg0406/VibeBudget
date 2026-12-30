import { describe, expect, it } from "vitest";
import { partBudgets } from "../utils/partBudgets";
import { buildBudgetSummary, buildSystemPrompt } from "../../src/server/aiChat";

const now = new Date("2026-04-15T10:00:00.000Z");
const out = (date: string, vendor: string, amount: number, category_name: string, more = {}) => ({ date, vendor, amount, category_id: category_name, category_name, notes: "", ...more });

describe("what the assistant is told", () => {
  it("uses the same numbers as the pages, with invested money apart from spending", () => {
    const summary = buildBudgetSummary({
      transactions: [out("2026-04-10", "Costco", 120, "Groceries", { notes: "Weekly shopping" }), out("2026-04-05", "Safeway", 80, "Groceries"), out("2026-03-02", "Landlord", 1500, "Rent"), out("2026-04-03", "Broker", 300, "Index fund"), out("2026-04-04", "Hotel", 10, "Travel", { currency: "USD" })],
      income: [{ date: "2026-04-01", source: "Employer", amount: 5000, category: "Salary" }],
      categories: [{ name: "Groceries", target_amount: 400 }, { name: "Rent", target_amount: 1600 }],
      preferences: { baseCurrency: "CAD", exchangeRates: [{ currency: "USD", rateToBase: 1.4 }], coreExcludedCategories: [] } as any,
    }, now);
    expect(summary.totals).toEqual({ made: 5000, spent: 1714, invested: 300, leftOver: 2986 });
    expect(summary.thisMonth).toEqual({ made: 5000, spent: 214, invested: 300, leftOver: 4486 });
    expect(summary.topShops[0]).toEqual({ name: "Landlord", total: 1500 });

    const prompt = buildSystemPrompt(summary, now);
    expect(prompt).toContain("Today's date is 2026-04-15. All amounts are in CAD.");
    expect(prompt).toContain("This month so far: Made $5,000.00 | Spent $214.00 | Invested $300.00 | Left over $4,486.00");
    // April's groceries against a monthly budget, not all of history.
    expect(prompt).toContain("- Groceries: $200.00 of $400.00");
    expect(prompt).toContain("- 2026-03: Made $0.00 | Spent $1,500.00");
    expect(prompt).toContain("2026-04-10 | Costco | $120.00 | Groceries | Weekly shopping");
    expect(prompt).toContain("2026-04-01 | Employer | $5,000.00 | Salary");
  });

  it("works with an empty app", () => {
    expect(buildSystemPrompt(buildBudgetSummary({ transactions: [], income: [], categories: [] }, now), now)).toContain("No transactions found.");
  });

  it("compares a budget only with the categories that have one", () => {
    const { expenseCategories, ...data } = partBudgets(); const now = new Date("2026-12-18T10:00:00Z");
    const prompt = buildSystemPrompt(buildBudgetSummary({ ...data, categories: expenseCategories } as any, now), now);
    expect(prompt).toContain("Budget this month: $1,110.00 spent of $1,000.00, $110.00 over. This counts only the 4 categories with a budget. Another $3,750.00 was spent in categories without a budget.");
    expect(prompt).toContain("judge the month by usual spending first");
  });
});
