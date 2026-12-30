import type { SheetWorkbook } from "../../src/sheets/types";

/** Answers a spreadsheets.get request the way Google does, for the fields that were asked for. */
export const toGoogleAnswer = (workbook: SheetWorkbook, url: string) => {
  const query = new URL(url).searchParams; const fields = query.get("fields") || "";
  if (fields.startsWith("properties")) return {
    properties: { title: workbook.title, locale: workbook.locale },
    sheets: workbook.tabs.map((tab, index) => ({
      properties: { sheetId: index, title: tab.title, ...(tab.hidden ? { hidden: true } : {}), sheetType: "GRID" },
      ...(tab.tables.length ? { tables: tab.tables.map((table) => ({ name: table.name, range: { sheetId: index, startRowIndex: table.firstRow, endRowIndex: table.lastRow + 1, startColumnIndex: table.firstColumn, endColumnIndex: table.lastColumn + 1 } })) } : {}),
    })),
  };
  const asked = query.getAll("ranges").map((range) => range.replace(/!.*$/, "").replace(/^'|'$/g, "").replace(/''/g, "'"));
  return { sheets: workbook.tabs.filter((tab) => asked.includes(tab.title)).map((tab) => ({
    properties: { title: tab.title },
    data: [{ rowData: tab.rows.map((row, rowIndex) => ({ values: row.map((cell, column) => {
      if (fields.includes("dataValidation")) return rowIndex === 7 && tab.dropdowns?.[column] ? { dataValidation: { condition: { type: "ONE_OF_LIST", values: tab.dropdowns[column].map((value) => ({ userEnteredValue: value })) } } } : {};
      if (cell.date) return { effectiveValue: { numberValue: Date.parse(cell.date) / 86_400_000 + 25_569 }, formattedValue: cell.text, effectiveFormat: { numberFormat: { type: "DATE" } } };
      return cell.value === null ? {} : { effectiveValue: typeof cell.value === "number" ? { numberValue: cell.value } : { stringValue: String(cell.value) }, formattedValue: cell.text };
    }) })) }],
  })) };
};
