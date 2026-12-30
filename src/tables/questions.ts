import { at, filled, width } from "./detect";
import type { Columns, FoundTable, TableSchema } from "./types";
import { cellText, dateOrder, isBlank } from "./values";

/** What to ask a person about a list, what to show next to the question, and how to use the answer. */

/** What someone answered about one list. A column of -1 means that the list has no such column. */
export interface Answers<Field extends string> { columns?: Columns<Field>; dayFirst?: boolean }

export const applyAnswers = <Field extends string>(found: Columns<Field>, answers: Answers<Field>, schema: TableSchema<Field>): Columns<Field> => {
  const columns: Columns<Field> = { ...found };
  for (const [field, column] of Object.entries(answers.columns || {}) as Array<[Field, number]>) {
    if (column < 0) { delete columns[field]; continue; }
    // A column holds one thing, so the answer takes it from the field that had it.
    for (const other of Object.keys(columns) as Field[]) if (columns[other] === column) delete columns[other];
    columns[field] = column;
    for (const other of schema.replaces?.[field] || []) delete columns[other];
  }
  return columns;
};

/** The fields that are still open after the answers. */
export const stillOpen = <Field extends string>(table: FoundTable<Field>, columns: Columns<Field>) => table.needsHelp.filter((field) => columns[field] === undefined);

/** Whether 3/4/2025 is 3 April or 4 March. `unclear` is a date to ask about, when neither the list, the locale nor an answer settles it. */
export const findDayOrder = <Field extends string>(table: FoundTable<Field>, column: number | undefined, locale?: string, answer?: boolean): { dayFirst: boolean; unclear?: string } => {
  let open: string | undefined; let settled: "day" | "month" | undefined;
  if (column !== undefined) for (let row = table.firstRow; row <= table.lastRow && !settled; row += 1) {
    const cell = at(table.tab, row, column);
    if (!cell || cell.date || typeof cell.value !== "string") continue;
    const order = dateOrder(cellText(cell));
    if (order === "day" || order === "month") settled = order; else if (order === "either") open ??= cellText(cell);
  }
  // Canada uses both orders, so there the sheet's locale settles nothing.
  const local = !locale || /^(en|fr)_CA/i.test(locale) ? undefined : !/^(en_US|en_PH|fil|es_PA|es_PR)/i.test(locale);
  const dayFirst = answer ?? (settled ? settled === "day" : local ?? false);
  return { dayFirst, ...(open && !settled && local === undefined && answer === undefined ? { unclear: open } : {}) };
};

/** The columns someone can choose from. */
export const columnChoices = <Field extends string>({ tab, headerRow, headerless, ...range }: FoundTable<Field>): Array<{ column: number; label: string }> => headerless
  ? Array.from({ length: width(tab) }, (_, column) => ({ column, label: `Column ${column + 1}: ${cellText(tab.rows.find((row) => !isBlank(row[column]))?.[column])}` }))
  : filled(tab, headerRow, range).map(({ column, cell }) => ({ column, label: cellText(cell) }));

/** Three rows as text, one value per choice. Rows that hold `first` in that column come first. */
export const sampleRows = <Field extends string>(table: FoundTable<Field>, choices: Array<{ column: number }>, first?: { column: number; text: string }): string[][] => {
  const rows: number[] = []; const wanted = (row: number) => Boolean(first && cellText(at(table.tab, row, first.column)) === first.text);
  for (let row = table.firstRow; row <= table.lastRow; row += 1) if (filled(table.tab, row, table).length > 1) rows.push(row);
  if (first) rows.sort((a, b) => Number(wanted(b)) - Number(wanted(a)));
  return rows.slice(0, 3).map((row) => choices.map(({ column }) => cellText(at(table.tab, row, column))));
};

export type TableQuestion<Field extends string, List> = { list: List; field: Field | "day-order" };

/** Only what is unclear, in the order to ask. Show the first one, apply the answer, and look again. */
export const openQuestions = <Field extends string, List extends { needsHelp?: Field[]; unclearDate?: string }>(lists: List[]): Array<TableQuestion<Field, List>> =>
  lists.flatMap((list) => [...(list.needsHelp || []).map((field) => ({ list, field })), ...(list.unclearDate ? [{ list, field: "day-order" as const }] : [])]);
