import { describe, expect, it } from "vitest";
import { readWorkbook } from "../../src/sheets/detect";
import { loadFile } from "../../src/sheets/load";
import { buildExcel, buildSampleCsv, buildSampleExcel, EXPORT_LISTS, listRows, toCsv, type ExportData } from "../../src/utils/exportData";

const data: ExportData = {
  baseCurrency: "CAD",
  transactions: [
    { id: "1", date: "2026-05-03", vendor: 'Shop, "The" Corner', amount: 12.5, category_id: "a", category_name: "Groceries", notes: "line one\nline two" },
    { id: "2", date: "2026-05-13", vendor: "Refund", amount: -4, category_id: "a", category_name: "Groceries", notes: "" },
  ],
  income: [{ id: "3", date: "2026-05-01", source: "Employer", amount: 3000, category: "Salary", notes: "" }],
  expenseCategories: [{ id: "a", name: "Groceries", target_amount: 500 }, { id: "b", name: "Travel", target_amount: 0 }], incomeCategories: [{ id: "c", name: "Salary", target_amount: 3000 }],
};
const read = async (name: string, content: BlobPart) => readWorkbook(await loadFile(new File([content], name)));

describe("exported files can be imported again", () => {
  it("as Excel", async () => {
    const result = await read("export.xlsx", await (await buildExcel(EXPORT_LISTS.map((list) => list.id), data, true)).arrayBuffer());
    expect(result.entries.map((entry) => [entry.kind, entry.date, entry.name, entry.amount, entry.category])).toEqual([
      ["expense", "2026-05-03", 'Shop, "The" Corner', 12.5, "Groceries"], ["expense", "2026-05-13", "Refund", -4, "Groceries"], ["income", "2026-05-01", "Employer", 3000, "Salary"],
    ]);
    expect(result.categories.filter((item) => item.target).map((item) => [item.kind, item.name, item.target])).toEqual([["expense", "Groceries", 500], ["income", "Salary", 3000]]);
    expect(result.categories.map((item) => item.name).sort()).toEqual(["Groceries", "Salary", "Travel"]);
  });

  it("as CSV, one list per file", async () => {
    const kinds: Record<string, [number, number]> = { transactions: [2, 1], income: [1, 1], expenseCategories: [0, 2], incomeCategories: [0, 1] };
    for (const list of EXPORT_LISTS) {
      const result = await read(list.file, toCsv(listRows(list.id, data)));
      expect([list.id, result.entries.length, result.categories.length]).toEqual([list.id, ...kinds[list.id]]);
      expect(new Set([...result.entries, ...result.categories].map((item) => item.kind))).toEqual(new Set([list.id === "transactions" || list.id === "expenseCategories" ? "expense" : "income"]));
    }
  });
});

it("reads its own samples", async () => {
  const excel = await read("vibebudget-sample.xlsx", await (await buildSampleExcel()).arrayBuffer());
  expect([excel.entries.length, excel.categories.filter((item) => item.target).length, excel.lists.some((list) => list.needsHelp || list.unclearDate)]).toEqual([5, 5, false]);
  for (const list of EXPORT_LISTS) { const result = await read(list.file, await buildSampleCsv(list.id).text()); expect(result.entries.length + result.categories.length).toBeGreaterThan(1); }
});
