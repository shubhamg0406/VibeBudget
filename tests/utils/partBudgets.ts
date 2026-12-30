/**
 * An invented month where only four of six categories have a budget, investments are eight times the spending,
 * and the same shops are visited on the same days every month. December: made 39,000, invested 40,000, spent 4,860.
 */
export const partBudgets = ({ rent = 3000 } = {}) => {
  const line = (date: string, vendor: string, amount: number, category: string) => ({ id: `${date}-${vendor}`, date, vendor, amount, currency: "CAD", category_id: category, category_name: category, notes: "" });
  const monthOf = (key: string, groceries: number[], eatingOut: number[], shopping: number, invested: number) => [
    line(`${key}-01`, "Example Rentals", rent, "Rent"), line(`${key}-03`, "Big Grocer", groceries[0], "Groceries"), line(`${key}-10`, "Corner Market", groceries[1], "Groceries"),
    line(`${key}-06`, "Noodle House", eatingOut[0], "Eating out"), line(`${key}-13`, "The Local", eatingOut[1], "Eating out"), line(`${key}-09`, "Phone Co", 85, "Phone"),
    line(`${key}-12`, "Cinema", 70, "Fun"), line(`${key}-08`, "Home Store", shopping, "Shopping"), line(`${key}-05`, "Fund Co", invested, "Investments"),
  ];
  const past = ["2026-08", "2026-09", "2026-10", "2026-11"];
  const pay = (key: string, amount: number) => ({ id: `pay-${key}`, date: `${key}-02`, source: "Example Employer", amount, currency: "CAD", category_id: "Salary", category: "Salary", notes: "" });
  return {
    user: { uid: "u", email: "sam@example.com", displayName: "Sam" }, preferences: { baseCurrency: "CAD", exchangeRates: [], coreExcludedCategories: [] }, recurringRules: [],
    expenseCategories: [["Rent", 0], ["Groceries", 400], ["Eating out", 300], ["Phone", 100], ["Fun", 200], ["Shopping", 0], ["Investments", 0]].map(([name, target_amount]) => ({ id: name, name, target_amount })) as Array<{ id: string; name: string; target_amount: number }>,
    incomeCategories: [{ id: "Salary", name: "Salary", target_amount: 0 }],
    transactions: [...past.flatMap((key, index) => monthOf(key, [330 + index * 4, 220 - index * 3], [170 + index * 5, 205 - index * 2], [310, 520, 280, 440][index], 3000)), ...monthOf("2026-12", [340, 225], [185, 205], 750, 40000)],
    income: [...past.map((key) => pay(key, 9000)), pay("2026-12", 39000)],
  };
};
