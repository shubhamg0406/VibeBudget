import { describe, expect, it } from "vitest";
import { decideCurrency } from "../../src/sheets/currency";
import { readWorkbook } from "../../src/sheets/detect";
import { book, tab } from "../utils/sheetFixtures";

const decide = (heading: string, texts: string[], locale: string | undefined, base: string, readBefore = false) => {
  const sheet = book([tab("Expenses", [["Date", "Shop", heading], ...texts.map((_, index) => [`2026-01-${index + 10}`, `Shop ${index}`, 5 + index])])]);
  texts.forEach((text, index) => { sheet.tabs[0].rows[index + 1][2].text = text; });
  return decideCurrency(readWorkbook({ ...sheet, locale }).currency, base, readBefore);
};

describe("the currency of a sheet", () => {
  it.each([
    ["a sign that is one currency", "Amount", ["\u20ac5.00", "\u20ac6.00"], "en_US", "CAD", { code: "EUR", sure: true }],
    ["a code in the heading", "Amount (GBP)", ["5", "6"], "en_US", "CAD", { code: "GBP", sure: true }],
    ["CA$", "Amount", ["CA$5.00", "CA$6.00"], undefined, "USD", { code: "CAD", sure: true }],
    ["$ in a Canadian sheet, main currency CAD", "Amount", ["$5.00", "$6.00"], "en_CA", "CAD", { code: "CAD", sure: true }],
    ["$ in an American sheet, main currency CAD", "Amount", ["$5.00", "$6.00"], "en_US", "CAD", { code: "CAD", sure: false }],
    ["$ with an unknown country", "Amount", ["$5.00", "$6.00"], undefined, "CAD", { code: "CAD", sure: false }],
    ["plain numbers from the same country", "Amount", ["5", "6"], "en_CA", "CAD", { code: "CAD", sure: true }],
    ["plain numbers from elsewhere", "Amount", ["5", "6"], "en_GB", "CAD", { code: "CAD", sure: false }],
    ["two currencies", "Amount", ["\u20ac5.00", "\u00a36.00"], "en_US", "CAD", { code: "CAD", sure: false }],
  ])("%s", (_, heading, texts, locale, base, expected) => expect(decide(heading, texts, locale, base)).toEqual(expected));

  it("does not ask about a sheet the older version already read", () => expect(decide("Amount", ["$5.00"], "en_US", "CAD", true)).toEqual({ code: "CAD", sure: true }));
});
