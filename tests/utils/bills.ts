/** Invented bills on December 18, 2026: a price rise, a varying bill, a quarterly and a yearly one, one that stopped, and shops that are no bills. */
const line = (date: string, vendor: string, amount: number, category: string) => ({ id: `${date}-${vendor}-${amount}`, date, vendor, amount, currency: "CAD", category_id: category, category_name: category, notes: "" });
export const billSeed = (options: { preferences?: object } = {}) => {
  const months = ["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]; const at = (key: string) => months.indexOf(key);
  return {
    user: { uid: "u", email: "sam@example.com", displayName: "Sam" }, preferences: { baseCurrency: "CAD", exchangeRates: [], coreExcludedCategories: [], ...options.preferences }, recurringRules: [],
    expenseCategories: [["Rent", 1950], ["Phone", 100], ["Utilities", 160], ["Entertainment", 80], ["Insurance", 150], ["Groceries", 700], ["Health", 60]].map(([name, target_amount]) => ({ id: name, name, target_amount })) as Array<{ id: string; name: string; target_amount: number }>,
    incomeCategories: [{ id: "Salary", name: "Salary", target_amount: 5200 }],
    transactions: [
      ...months.flatMap((key, index) => [
        line(`${key}-01`, "Maple Property", 1950, "Rent"), line(`${key}-09`, "Citywide Mobile", key >= "2026-11" ? 65 : 58, "Phone"),
        line(`${key}-04`, "Corner Grocer", 61 + (index * 37) % 50, "Groceries"), line(`${key}-${10 + (index * 5) % 8}`, "Fresh Basket", 44 + (index * 53) % 70, "Groceries"),
        line(`${key}-${String(3 + (index * 11) % 24).padStart(2, "0")}`, "Warehouse Club", 90 + (index * 29) % 80, "Groceries"),
      ]),
      ...months.slice(0, 11).flatMap((key, index) => [line(`${key}-20`, "Hydro One West", [131, 122, 108, 96, 84, 79, 92, 90, 99, 106, 118][index], "Utilities"), line(`${key}-22`, "Streamly", 17.99, "Entertainment")]),
      ...months.slice(0, at("2026-10")).map((key) => line(`${key}-05`, "City Gym", 45, "Health")),
      ...["2026-02-12", "2026-05-12", "2026-08-12", "2026-11-12"].map((date) => line(date, "Pure Water Co", 78, "Utilities")),
      ...["2025-03-03", "2026-03-03"].map((date) => line(date, "Northline Insurance", 1140, "Insurance")),
    ],
    income: ["2025-12", ...months].map((key) => ({ id: `pay-${key}`, date: `${key}-15`, source: "Lumen Labs", amount: 5220, currency: "CAD", category_id: "Salary", category: "Salary", notes: "" })),
  };
};
