import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { findTables } from "../../src/tables/detect";
import { applyAnswers, columnChoices, findDayOrder, openQuestions, sampleRows, stillOpen } from "../../src/tables/questions";
import type { TableSchema } from "../../src/tables/types";
import { readAmount, readNumber } from "../../src/tables/values";
import { book, tab } from "../utils/sheetFixtures";

/** Something other than a budget: a list of plants, with no date in it. All of it is invented. */
type Field = "plant" | "count" | "height" | "bed" | "planted";
const PLANTS: TableSchema<Field> = {
  rules: [["plant", /^(plant|species)$/, 3], ["plant", /^name$/, 1], ["count", /^(count|how many)$/, 3], ["height", /^(height|.* height)$/, 2], ["bed", /^(bed|place)$/, 2], ["planted", /^planted$/, 2]],
  kinds: { plant: "text", count: "number", height: "number", bed: "text", planted: "date" },
  anchors: ["plant", "count"], listStart: /^(plant|species)$/, rowNeeds: [["plant"], ["count", "height"]], required: ["plant", "count"],
  fallbacks: [{ field: "count", kind: "number", pick: "only", unless: ["height"], never: /\bid\b/ }, { field: "plant", kind: "text", pick: "most varied" }],
  replaces: { count: ["height"] },
};
const find = (...rows: Parameters<typeof tab>[1]) => findTables(tab("Garden", rows), PLANTS);

describe("finding lists", () => {
  it("finds the heading row under a title and an example, and matches the columns", () => {
    const [table, ...rest] = find(["My garden"], [], ["Plant", "Count"], ["Example:"], ["Rose", 1], [], ["Bed", "Species", "How many", "Final height (optional)"], ["North", "Fern", 3, 40], ["South", "Moss", 12, 2], ["South", "Ivy", 1, 90]);
    expect(rest).toEqual([]);
    expect(table).toMatchObject({ headerRow: 6, firstRow: 7, lastRow: 9, columns: { bed: 0, plant: 1, count: 2, height: 3 }, needsHelp: [] });
  });
  it("reads two lists side by side, with and without a gap", () => {
    const columns = (tables: ReturnType<typeof find>) => tables.map((table) => [table.firstColumn, table.lastColumn, table.columns]);
    expect(columns(find(["Plant", "Count", "", "Plant", "Count"], ["Fern", 3, "", "Moss", 12]))).toEqual([[0, 1, { plant: 0, count: 1 }], [3, 4, { plant: 3, count: 4 }]]);
    expect(columns(find(["Plant", "Bed", "Count", "Plant", "Bed", "Count"], ["Fern", "North", 3, "Moss", "South", 12]))).toEqual([[0, 2, { plant: 0, bed: 1, count: 2 }], [3, 5, { plant: 3, bed: 4, count: 5 }]]);
  });
  it("lets the values decide between look-alike headings", () => {
    expect(find(["Species", "Count", "Name"], [101, 3, "Fern"], [102, 12, "Moss"])[0].columns).toEqual({ plant: 2, count: 1 });
  });
  it("prefers a table that someone made over a stray heading", () => {
    const sheet = tab("Garden", [["Plant", "Count"], ["Plant", "Count"], ["Fern", 3]], { tables: [{ name: "Beds", firstRow: 1, lastRow: 2, firstColumn: 0, lastColumn: 1 }] });
    expect(findTables(sheet, PLANTS)).toMatchObject([{ headerRow: 1, fromTable: "Beds" }]);
  });
  it("finds nothing where no heading is known", () => expect(find(["Guest", "Table"], ["Ana", 3])).toEqual([]));
  it("keeps the id of a list when rows are added", () => {
    const rows = [["Plant", "Count"], ["Fern", 3]];
    expect(find(...rows, ["Moss", 1])[0].id).toBe(find(...rows)[0].id);
  });
});

describe("asking only what is unclear", () => {
  const unclear = () => find(["Species", "Bed", "Spring", "Autumn", "Plant id"], ["Fern", "North", 3, 4, 9], ["Moss", "South", 5, 6, 8], ["Ivy", "South", 1, 2, 7], ["Reed", "South", 1, 2, 6])[0];
  it("asks nothing when everything is matched", () => expect(openQuestions<Field, { needsHelp?: Field[] }>(find(["Plant", "Count"], ["Fern", 3]))).toEqual([]));
  it("asks about the one field with several candidates, with three rows to go by", () => {
    const table = unclear(); const choices = columnChoices(table);
    expect(openQuestions<Field, typeof table>([table]).map(({ field }) => field)).toEqual(["count"]);
    expect(choices.map(({ label }) => label)).toEqual(["Species", "Bed", "Spring", "Autumn", "Plant id"]);
    expect(sampleRows(table, choices)).toEqual([["Fern", "North", "3", "4", "9"], ["Moss", "South", "5", "6", "8"], ["Ivy", "South", "1", "2", "7"]]);
  });
  it("uses the answer, and takes the column from the field that had it", () => {
    const table = unclear();
    expect(stillOpen(table, table.columns)).toEqual(["count"]);
    const answered = applyAnswers(table.columns, { columns: { count: 3 } }, PLANTS);
    expect(answered).toMatchObject({ plant: 0, count: 3 }); expect(stillOpen(table, answered)).toEqual([]);
    expect(applyAnswers({ plant: 0, bed: 1, height: 2 }, { columns: { count: 1, plant: -1 } }, PLANTS)).toEqual({ count: 1 });
  });
  it("asks for a required field that nothing fits", () => expect(find(["Plant", "Bed"], ["Fern", "North"])[0].needsHelp).toEqual(["count"]));
});

describe("day or month first", () => {
  const order = (dates: string[], locale?: string, answer?: boolean) => {
    const [table] = findTables(book([tab("Garden", [["Plant", "Count", "Planted"], ...dates.map((date) => ["Fern", 3, date])])]).tabs[0], PLANTS);
    return findDayOrder(table, table.columns.planted, locale, answer);
  };
  it.each([
    [["3/4/2025"], undefined, undefined, { dayFirst: false, unclear: "3/4/2025" }], [["3/4/2025"], "en_CA", undefined, { dayFirst: false, unclear: "3/4/2025" }],
    [["3/4/2025"], "en_GB", undefined, { dayFirst: true }], [["3/4/2025"], "en_US", undefined, { dayFirst: false }],
    [["3/4/2025", "25/4/2025"], undefined, undefined, { dayFirst: true }], [["3/4/2025"], undefined, true, { dayFirst: true }], [["2025-04-03"], undefined, undefined, { dayFirst: false }],
  ] as const)("%j in %s, answered %s", (dates, locale, answer, expected) => expect(order([...dates], locale, answer)).toEqual(expected));
});

it("keeps every decimal of a number, and rounds only amounts of money", () => {
  const cell = (value: string | number) => ({ value, text: String(value) });
  expect(readNumber(cell(0.12345))).toBe(0.12345); expect(readNumber(cell("1,234.5678"))).toBe(1234.5678); expect(readNumber(cell("(0.125)"))).toBe(-0.125);
  expect(readAmount(cell(0.12345))).toBe(0.12); expect(readAmount(cell("1,234.5678"))).toBe(1234.57);
});

it("stands on its own: no React, no budget words, nothing imported from the rest of the app", () => {
  const folder = `${process.cwd()}/src/tables/`;
  const files = readdirSync(folder); expect(files.length).toBeGreaterThan(3);
  for (const file of files) {
    const code = readFileSync(folder + file, "utf8");
    for (const [, from] of code.matchAll(/from "([^"]+)"/g)) expect(`${file} ${from}`).toMatch(/ \.\/(types|values|detect|questions)$/);
    const rules = code.replace(/\/\*\*[\s\S]*?\*\/|\/\/.*/g, "");
    expect(rules).not.toMatch(/\b(income|budget|vendor|category|spending|react)\b/i);
  }
});
