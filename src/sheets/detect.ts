import type { EntryColumns, EntryField, EntryKind, EntryList, ListCorrections, SheetCategory, SheetCell, SheetEntry, SheetReading, SheetTab, SheetWorkbook } from "./types";
import { findCurrencyMarks } from "./currency";
import { cellText, clean, dateOrder, isBlank, key, monthNumber, readAmount, readDate, readMonth, toDay, usesCommaDecimals, yearIn, type DateHints } from "./values";

/**
 * Works out what a spreadsheet holds, from headings and from the values under them. There are no
 * settings and no AI: every rule here is a plain guess that the review screen lets a person correct.
 */

const EXPENSE_WORDS = /\b(expen[sc]es?|spending|spent|spend|purchases?|bills?|costs?|outgoings?|payments?|shopping)\b/;
const INCOME_WORDS = /\b(incomes?|earnings?|revenue|salary|salaries|wages?|paychecks?|paycheques?|money in|deposits?)\b/;
const DASHBOARD_WORDS = /\b(dashboard|summary|overview|report|analysis|analytics|charts?|pivot|calc|calculations?|lookup|helper|stats|statistics|trends?|recap)\b/;
const TARGET_WORDS = /\b(budget(ed)?|target|plan(ned)?|goal|limit|allocat(ed|ion)|allowance)\b/;
const ACTUAL_WORDS = /\b(actuals?|diff(erence)?|variance|remaining|left|over|under|vs)\b/;
const SUMMARY_NAMES = /^((sub|grand )?totals?\b.*|.*\btotals?|net\b.*|.*\bbalance|remaining.*|left ?over.*|surplus.*|deficit.*|savings rate.*|difference|averages?|sum|planned|actual|(planned|actual|budgeted|projected) (spend|spending|expenses?|income|investments?|savings?)|(un)?allocated|budget)$/;
const EXAMPLE = /^(for )?(e\.?g\.?|examples?|samples?)( (row|entry|line|transaction))?( ?:.*)?$/;

/** Headings lose units, currency signs and hints: "Notes (Optional)" and "$ Amount" become "notes" and "amount". */
const heading = (cell?: SheetCell) => key(cellText(cell)).replace(/\((optional|required|[a-z]{3}|[^a-z]*)\)/g, " ").replace(/[$€£₹*#:_]/g, " ").replace(/\s+/g, " ").trim();

const FIELD_RULES: Array<[EntryField, RegExp, number]> = [
  ["date", /^(date|transaction date|trans(\.|action)? date|purchase date|date of .*|day)$/, 3], ["date", /^(when|posted( date| on)?|posting date|value date|.*\bdate)$/, 1],
  ["amount", /^(amount|transaction amount|amt|total amount|amount .*|.* amount)$/, 3], ["amount", /^(cost|price|total|value|sum|paid|charge|total (cost|paid|price)|how much|cad|usd|eur|gbp|inr|aud)$/, 2],
  ["debit", /^(debits?( amount)?|withdrawals?( amount)?|money out|paid out|outflow|out|expenses?|spent|spending)$/, 2],
  ["credit", /^(credits?( amount)?|deposits?( amount)?|money in|paid in|inflow|in|incomes?|received|earned)$/, 2],
  ["category", /^(category|categories|(expense|income|spending|budget)s? (category|type)|type of (expense|income|spending))$/, 3], ["category", /^(.*\bcategory|bucket|envelope|class|classification|tags?|category .*)$/, 1],
  ["type", /^(type|transaction type|kind|in ?\/ ?out|(income|expense|exp|inc) ?(\/|or) ?(income|expense|exp|inc)|debit ?\/ ?credit|dr ?\/ ?cr|direction|flow)$/, 2],
  ["name", /^(store|vendor|merchant|payee|shop|store ?\/ ?vendor|vendor ?\/ ?store|source|income source|employer|client|customer|from|received from|paid to|payer|(merchant|payee|vendor|store) name|payee ?\/.*|source ?\/.*)$/, 4],
  ["name", /^(description|transaction|transaction (description|details)|name|item|title|what|details?|particulars|narration|expenses?|incomes?|purpose|where|who|reference)$/, 2],
  ["notes", /^(notes?|comments?|memo|remarks?)$/, 3], ["notes", /^(description|details?|purpose|reference)$/, 1],
  ["currency", /^(currency|ccy|curr)$/, 2],
];
const NUMERIC_FIELDS: EntryField[] = ["amount", "debit", "credit"];
const EXPENSE_NAMES = /\b(store|vendor|merchant|payee|shop|paid to)\b/;
const INCOME_NAMES = /\b(source|employer|client|customer|received from|payer)\b/;

const typeOf = (text: string): EntryKind | "transfer" | null => {
  if (/^(transfers?|internal transfer)$/.test(text)) return "transfer";
  if (/^(income|incomes|inc|credit|cr|deposit|in|inflow|received|earning|earnings|salary|revenue|\+)$/.test(text)) return "income";
  if (/^(expense|expenses|exp|debit|dr|withdrawal|out|outflow|spending|spend|spent|purchase|sale|payment|fee|bill|-)$/.test(text)) return "expense";
  return null;
};

interface Range { firstRow: number; lastRow: number; firstColumn: number; lastColumn: number }
interface Block extends Range { tab: SheetTab; headerRow: number; columns: EntryColumns; needsHelp: EntryField[]; fromTable?: string; headerless?: boolean }

const at = (tab: SheetTab, row: number, column: number) => tab.rows[row]?.[column];
const width = (tab: SheetTab) => tab.rows.reduce((most, row) => Math.max(most, row.length), 0);
const isLabel = (cell?: SheetCell) => Boolean(cell && !cell.date && typeof cell.value === "string" && /[a-z]/i.test(cellText(cell)) && !readDate(cell, { dayFirst: false }) && readAmount(cell) === null);
const overlaps = (a: Range, b: Range) => a.firstColumn <= b.lastColumn && b.firstColumn <= a.lastColumn;
const filled = (tab: SheetTab, row: number, range: { firstColumn: number; lastColumn: number }) => {
  const cells: Array<{ column: number; cell: SheetCell }> = [];
  for (let column = range.firstColumn; column <= range.lastColumn; column += 1) { const cell = at(tab, row, column); if (cell && !isBlank(cell)) cells.push({ column, cell }); }
  return cells;
};

/** How the values under a heading look. Only the first 300 filled cells are needed to tell. */
const profile = (tab: SheetTab, column: number, firstRow: number, lastRow: number) => {
  let seen = 0; let dates = 0; let numbers = 0; const texts = new Map<string, number>();
  for (let row = firstRow; row <= lastRow && seen < 300; row += 1) {
    const cell = at(tab, row, column);
    if (!cell || isBlank(cell)) continue;
    seen += 1;
    if (readDate(cell, { dayFirst: false, year: 2000 }) || readDate(cell, { dayFirst: true, year: 2000 })) dates += 1;
    else if (readAmount(cell) !== null) numbers += 1;
    else texts.set(key(cellText(cell)), (texts.get(key(cellText(cell))) || 0) + 1);
  }
  const text = seen - dates - numbers;
  return { seen, dates, numbers, text, distinct: texts.size, values: [...texts.keys()], isDate: seen > 0 && dates / seen >= 0.5, isNumber: seen > 0 && numbers / seen >= 0.5, isText: seen > 0 && text / seen >= 0.5 };
};

const matchColumns = (tab: SheetTab, headerRow: number, range: Range): EntryColumns => {
  const options: Array<{ field: EntryField; column: number; score: number }> = [];
  for (const { column, cell } of filled(tab, headerRow, range)) {
    const label = heading(cell);
    const values = profile(tab, column, range.firstRow, range.lastRow);
    for (const [field, pattern, score] of FIELD_RULES) {
      if (!pattern.test(label)) continue;
      // The values decide between look-alike headings, such as "Expense" as a name and as an amount.
      if (NUMERIC_FIELDS.includes(field) && values.seen > 0 && !values.isNumber) continue;
      if (field === "date" && values.seen > 0 && !values.isDate && !values.isNumber) continue;
      if (["name", "category", "type"].includes(field) && values.seen > 0 && !values.isText) continue;
      if (field === "type") {
        const known = values.values.filter((value) => typeOf(value)).length;
        if (values.seen > 0 && known < values.distinct * 0.6) continue;
      }
      options.push({ field, column, score: score + (values.seen > 0 ? 0.5 : 0) });
    }
  }
  options.sort((a, b) => b.score - a.score || a.column - b.column);
  const columns: EntryColumns = {}; const used = new Set<number>();
  for (const { field, column } of options) if (columns[field] === undefined && !used.has(column)) { columns[field] = column; used.add(column); }
  // "Type" that holds things like "Food" is a category under another name.
  if (columns.category === undefined) {
    const found = filled(tab, headerRow, range).find(({ column, cell }) => !used.has(column) && /^(type|kind|group)$/.test(heading(cell)) && profile(tab, column, range.firstRow, range.lastRow).isText);
    if (found) { columns.category = found.column; used.add(found.column); }
  }
  // One of a pair on its own is a plain amount: "Date, Item, Spent".
  if (columns.amount !== undefined) { delete columns.debit; delete columns.credit; }
  else if ((columns.debit === undefined) !== (columns.credit === undefined)) { columns.amount = columns.debit ?? columns.credit; delete columns.debit; delete columns.credit; }
  return columns;
};

/** Splits a heading row where a second list starts next to the first one. */
const splitHeader = (tab: SheetTab, row: number): Array<{ firstColumn: number; lastColumn: number }> => {
  const cells = filled(tab, row, { firstColumn: 0, lastColumn: (tab.rows[row]?.length || 1) - 1 });
  if (cells.length === 0) return [];
  const runs: typeof cells[] = [[]];
  cells.forEach((cell, index) => { if (index > 0 && cell.column - cells[index - 1].column > 1) runs.push([]); runs[runs.length - 1].push(cell); });
  const has = (run: typeof cells, pattern: RegExp) => run.some(({ cell }) => pattern.test(heading(cell)));
  const isList = (run: typeof cells) => has(run, /\bdate$|^day$|^when$/) && run.length >= 2;
  const parts: typeof cells[] = [];
  for (const run of runs) {
    if (parts.length > 0 && !(isList(run) && isList(parts[parts.length - 1]))) parts[parts.length - 1].push(...run); else parts.push([...run]);
  }
  return parts.flatMap((part) => {
    // No gap between two lists: the same first heading comes up again.
    const again = part.findIndex(({ cell }, index) => index > 1 && heading(cell) === heading(part[0].cell));
    const halves = again > 0 && isList(part.slice(0, again)) && isList(part.slice(again)) ? [part.slice(0, again), part.slice(again)] : [part];
    return halves.map((half) => ({ firstColumn: half[0].column, lastColumn: half[half.length - 1].column }));
  });
};

const looksLikeEntryHeader = (tab: SheetTab, row: number, range: { firstColumn: number; lastColumn: number }) => {
  const cells = filled(tab, row, range);
  if (cells.length < 2 || !cells.every(({ cell }) => isLabel(cell))) return false;
  const labels = cells.map(({ cell }) => heading(cell));
  const matches = (field: EntryField) => labels.some((label) => FIELD_RULES.some(([name, pattern]) => name === field && pattern.test(label)));
  const known = labels.filter((label) => FIELD_RULES.some(([, pattern]) => pattern.test(label))).length;
  if (matches("date") && known >= 2) return true;
  // Unusual headings: go by the dates right below.
  if (cells.length < 3) return false;
  let next = row + 1; while (next < tab.rows.length && next < row + 4 && filled(tab, next, range).length === 0) next += 1;
  const below = filled(tab, next, range);
  return below.some(({ cell }) => readDate(cell, { dayFirst: false }) || readDate(cell, { dayFirst: true })) && below.some(({ cell }) => readAmount(cell) !== null);
};

const isFilledEntry = (tab: SheetTab, row: number, columns: EntryColumns) => {
  const date = columns.date !== undefined && (readDate(at(tab, row, columns.date), { dayFirst: false, year: 2000 }, true) || readDate(at(tab, row, columns.date), { dayFirst: true, year: 2000 }, true));
  return Boolean(date) && [columns.amount, columns.debit, columns.credit].some((column) => column !== undefined && readAmount(at(tab, row, column)) !== null);
};

const findBlocks = (tab: SheetTab): Block[] => {
  const headers: Array<Range & { headerRow: number; fromTable?: string }> = [];
  const lastRow = tab.rows.length - 1;
  for (const table of tab.tables) {
    const range = { firstRow: table.firstRow + 1, lastRow: Math.min(table.lastRow, lastRow), firstColumn: table.firstColumn, lastColumn: table.lastColumn };
    if (looksLikeEntryHeader(tab, table.firstRow, range)) headers.push({ ...range, headerRow: table.firstRow, fromTable: table.name });
  }
  const tables = [...headers];
  for (let row = 0; row <= lastRow; row += 1) {
    for (const part of splitHeader(tab, row)) {
      const range = { ...part, firstRow: row + 1, lastRow };
      // Where someone made a real table, a stray heading above or below it is not another list.
      if (tables.some((table) => overlaps(table, range)) || !looksLikeEntryHeader(tab, row, part)) continue;
      headers.push({ ...range, headerRow: row });
    }
  }
  const blocks: Block[] = [];
  for (const header of headers) {
    const next = headers.filter((other) => other !== header && other.headerRow > header.headerRow && overlaps(other, header)).sort((a, b) => a.headerRow - b.headerRow)[0];
    const range = { ...header, lastRow: next ? Math.min(header.lastRow, next.headerRow - 1) : header.lastRow };
    const columns = matchColumns(tab, header.headerRow, range);
    const unused = () => filled(tab, header.headerRow, range).map(({ column }) => column).filter((column) => !Object.values(columns).includes(column))
      .map((column) => ({ column, label: heading(at(tab, header.headerRow, column)), ...profile(tab, column, range.firstRow, range.lastRow) }));
    columns.date ??= unused().find((column) => column.isDate)?.column;
    const needsHelp: EntryField[] = [];
    if (columns.amount === undefined && columns.debit === undefined && columns.credit === undefined) {
      const numeric = unused().filter((column) => column.isNumber && !/\b(balance|id|no|number|account|qty|quantity|rate|tax|tip)\b/.test(column.label));
      if (numeric.length === 1) columns.amount = numeric[0].column; else if (numeric.length > 1) needsHelp.push("amount");
    }
    if (columns.date === undefined) needsHelp.push("date");
    if (columns.name === undefined) {
      const texts = unused().filter((column) => column.isText).sort((a, b) => b.distinct - a.distinct);
      if (texts.length > 0) columns.name = texts[0].column; else if (columns.notes !== undefined) { columns.name = columns.notes; delete columns.notes; }
    }
    for (const field of Object.keys(columns) as EntryField[]) if (columns[field] === undefined) delete columns[field];
    blocks.push({ ...range, tab, headerRow: header.headerRow, columns, needsHelp, fromTable: header.fromTable });
  }
  const count = (block: Block) => { let rows = 0; for (let row = block.firstRow; row <= block.lastRow; row += 1) if (isFilledEntry(tab, row, block.columns)) rows += 1; return rows; };
  const sized = blocks.map((block) => ({ block, rows: count(block) }));
  return sized.filter(({ block, rows }) => {
    if (block.fromTable) return true;
    if (rows === 0 && block.needsHelp.length === 0) return false;
    // A heading that is not followed by its own rows is a leftover: titles and examples come first.
    const rival = sized.find((other) => other.block !== block && other.block.headerRow > block.headerRow && overlaps(other.block, block) && other.rows > rows);
    if (!rival || rows > 2) return true;
    let first = block.firstRow; while (first <= block.lastRow && filled(tab, first, block).length === 0) first += 1;
    return isFilledEntry(tab, first, block.columns);
  }).map(({ block }) => block);
};

/** A list without any headings, as some banks export it: dates, text and numbers side by side. */
const findHeaderless = (tab: SheetTab): Block | null => {
  const range = { firstRow: 0, lastRow: tab.rows.length - 1, firstColumn: 0, lastColumn: width(tab) - 1 };
  const columns = Array.from({ length: width(tab) }, (_, column) => ({ column, ...profile(tab, column, 0, range.lastRow) }));
  const date = columns.find((column) => column.isDate && column.dates >= 3 && column.dates / column.seen > 0.9);
  const numbers = columns.filter((column) => column.isNumber && column.numbers >= 3 && column.numbers / column.seen > 0.9);
  const texts = columns.filter((column) => column.isText && column.seen >= 3).sort((a, b) => b.distinct - a.distinct);
  if (!date || numbers.length === 0 || texts.length === 0) return null;
  const found: EntryColumns = { date: date.column, name: texts[0].column };
  if (texts[1]) found.category = texts[1].column;
  if (numbers.length === 1) found.amount = numbers[0].column;
  return { ...range, tab, headerRow: -1, columns: found, needsHelp: numbers.length === 1 ? [] : ["amount"], headerless: true };
};

/** The nearest text above a heading row, such as "Income" over the second of two lists. */
const titleAbove = (tab: SheetTab, headerRow: number, range: { firstColumn: number; lastColumn: number }) => {
  for (let row = headerRow - 1; row >= Math.max(0, headerRow - 5); row -= 1) {
    const cells = filled(tab, row, range).filter(({ cell }) => isLabel(cell));
    const found = cells.map(({ cell }) => key(cellText(cell))).find((text) => text.length < 60 && EXPENSE_WORDS.test(text) !== INCOME_WORDS.test(text));
    if (found) return found;
  }
  return "";
};
const kindOf = (text: string): EntryKind | null => { const expense = EXPENSE_WORDS.test(text); return expense === INCOME_WORDS.test(text) ? null : expense ? "expense" : "income"; };

interface ReadList { list: EntryList; entries: SheetEntry[]; skipped: Array<{ reason: string; example: string }>; isDashboard: boolean }

const readBlock = (block: Block, id: string, workbook: SheetWorkbook, incomeNames: Set<string>, correction: ListCorrections[string] = {}): ReadList => {
  const { tab } = block;
  const columns: EntryColumns = { ...block.columns };
  for (const [field, column] of Object.entries(correction.columns || {}) as Array<[EntryField, number]>) {
    if (column < 0) { delete columns[field]; continue; }
    for (const other of Object.keys(columns) as EntryField[]) if (columns[other] === column) delete columns[other];
    columns[field] = column;
    if (field === "amount") { delete columns.debit; delete columns.credit; }
  }
  const label = (field: EntryField) => columns[field] === undefined ? "" : heading(at(tab, block.headerRow, columns[field]!));
  const cells = (column?: number) => { const found: Array<SheetCell | undefined> = []; if (column !== undefined) for (let row = block.firstRow; row <= block.lastRow; row += 1) found.push(at(tab, row, column)); return found; };

  const orders = cells(columns.date).filter((cell) => cell && !cell.date && typeof cell.value === "string").map((cell) => ({ text: cellText(cell), order: dateOrder(cellText(cell)) }));
  const settled = orders.find(({ order }) => order === "day" || order === "month")?.order;
  const unclear = settled ? undefined : orders.find(({ order }) => order === "either")?.text;
  // Canada uses both orders, so there the sheet's locale settles nothing.
  const localeDayFirst = !workbook.locale || /^(en|fr)_CA/i.test(workbook.locale) ? undefined : !/^(en_US|en_PH|fil|es_PA|es_PR)/i.test(workbook.locale);
  const dayFirst = correction.dayFirst ?? (settled ? settled === "day" : localeDayFirst ?? false);
  const hints: DateHints = { dayFirst, year: yearIn(tab.title) ?? yearIn(workbook.title) };
  const commaDecimals = usesCommaDecimals([...cells(columns.amount), ...cells(columns.debit), ...cells(columns.credit)]);

  const rows: Array<{ row: number; date: string; name: string; category: string; notes: string; currency?: string; type: ReturnType<typeof typeOf>; amount: number | null; side?: EntryKind }> = [];
  const skipped: ReadList["skipped"] = [];
  const skip = (row: number, reason: string, ...parts: string[]) => skipped.push({ reason, example: `${tab.title}, row ${row + 1}${parts.some(Boolean) ? `: ${parts.filter(Boolean).join(", ")}` : ""}` });
  let exampleNext = false;
  for (let row = block.firstRow; row <= block.lastRow; row += 1) {
    const found = filled(tab, row, block);
    if (found.length === 0) continue;
    const text = (field: EntryField) => columns[field] === undefined ? "" : cellText(at(tab, row, columns[field]!));
    const isExample = found.some(({ cell }) => EXAMPLE.test(key(cellText(cell))) && cellText(cell).length < 30);
    const date = columns.date === undefined ? "" : readDate(at(tab, row, columns.date), hints, true);
    const name = text("name"); const category = text("category");
    let amount: number | null = null; let side: EntryKind | undefined;
    if (columns.amount !== undefined) amount = readAmount(at(tab, row, columns.amount), commaDecimals);
    else {
      const debit = columns.debit === undefined ? null : readAmount(at(tab, row, columns.debit), commaDecimals);
      const credit = columns.credit === undefined ? null : readAmount(at(tab, row, columns.credit), commaDecimals);
      if (debit && credit) { skip(row, "Both money in and money out", text("date"), name); continue; }
      if (credit || (debit === null && credit !== null)) { amount = Math.abs(credit!); side = "income"; }
      else if (debit !== null) { amount = Math.abs(debit); side = "expense"; }
    }
    if (exampleNext || (isExample && date && amount !== null)) { skip(row, "Example row", text("date"), name); exampleNext = false; continue; }
    if (isExample) { exampleNext = true; continue; }
    // Unused rows of a table can still hold a formula result, a dropdown default or a ready-made date.
    if (!name && !text("notes") && (!amount || (!date && !category))) continue;
    if (!date && SUMMARY_NAMES.test(key(name || text("date") || category))) continue;
    if (!date && amount === null) { if (name && found.length > 1) skip(row, "No date and no amount", name); continue; }
    if (!date) { skip(row, text("date") ? "The date could not be read" : "No date", text("date"), name, String(amount)); continue; }
    if (amount === null) { skip(row, "No amount", text("date"), name); continue; }
    rows.push({ row, date, name, category, notes: text("notes"), currency: /^[a-z]{3}$/i.test(text("currency")) ? text("currency").toUpperCase() : undefined, type: columns.type === undefined ? null : typeOf(key(text("type"))), amount, side });
  }

  const typed = rows.filter((row) => row.type).length > rows.length / 2;
  const table = block.fromTable && !/^table ?\d*$/i.test(block.fromTable) ? key(block.fromTable.replace(/_/g, " ")) : "";
  const categoryKind = /\bincome\b/.test(label("category")) ? "income" : /\b(expense|spending)\b/.test(label("category")) ? "expense" : null;
  const nameKind = EXPENSE_NAMES.test(label("name")) === INCOME_NAMES.test(label("name")) ? null : EXPENSE_NAMES.test(label("name")) ? "expense" as const : "income" as const;
  const negatives = rows.filter((row) => row.amount! < 0).length; const positives = rows.filter((row) => row.amount! > 0).length;
  const split = columns.amount === undefined && columns.debit !== undefined && columns.credit !== undefined;
  const isIncomeName = (row: { category: string; name: string }) => incomeNames.has(key(row.category)) || INCOME_WORDS.test(key(row.category)) || /\b(interest|refunds?|dividends?|bonus|pension)\b/.test(key(row.category));
  let kind: EntryKind | "mixed" = (split || typed ? "mixed" : null) || categoryKind || kindOf(titleAbove(tab, block.headerRow, block)) || kindOf(key(tab.title)) || kindOf(table) || kindOf(label("amount"))
    || (negatives > 0 && positives > 0 && (negatives >= positives / 4 || rows.some((row) => row.amount! > 0 && isIncomeName(row))) ? "mixed" : null)
    || (rows.some(isIncomeName) && !rows.every(isIncomeName) ? "mixed" : rows.length > 0 && rows.every(isIncomeName) ? "income" : null) || nameKind || "expense";
  if (correction.kind && correction.kind !== "ignore") kind = correction.kind;

  // Some people write spending as -20, others as 20. Within one kind the majority is the normal direction.
  const kindFor = (row: typeof rows[number]): EntryKind | "transfer" => {
    if (kind !== "mixed") return kind;
    if (row.type) return row.type;
    if (row.side) return row.side;
    if (negatives > 0 && positives > 0) return row.amount! < 0 ? "expense" : "income";
    return isIncomeName(row) ? "income" : "expense";
  };
  const signs: Record<EntryKind, number> = { expense: 0, income: 0 };
  for (const row of rows) { const rowKind = kindFor(row); if (rowKind !== "transfer") signs[rowKind] += Math.sign(row.amount!); }
  const entries: SheetEntry[] = [];
  for (const row of rows) {
    const rowKind = kindFor(row);
    if (rowKind === "transfer") { skip(row.row, "Transfer between accounts", row.date, row.name); continue; }
    const amount = signs[rowKind] < 0 ? -row.amount! : row.amount!;
    entries.push({ kind: rowKind, date: row.date, name: row.name || row.notes || row.category || "No name", amount: amount || 0, category: clean(row.category), notes: row.name ? row.notes : "", currency: row.currency, where: `${tab.title}, row ${row.row + 1}` });
  }

  const needsHelp = block.needsHelp.filter((field) => columns[field] === undefined);
  const headers = block.headerless
    ? Array.from({ length: width(tab) }, (_, column) => ({ column, label: `Column ${column + 1}: ${cellText(tab.rows.find((row) => !isBlank(row[column]))?.[column])}` }))
    : filled(tab, block.headerRow, block).map(({ column, cell }) => ({ column, label: cellText(cell) }));
  const samples: string[][] = [];
  const sampleRows = Array.from({ length: Math.max(0, block.lastRow - block.firstRow + 1) }, (_, index) => block.firstRow + index).filter((row) => filled(tab, row, block).length > 1);
  if (unclear) sampleRows.sort((a, b) => Number(cellText(at(tab, b, columns.date!)) === unclear) - Number(cellText(at(tab, a, columns.date!)) === unclear));
  for (const row of sampleRows.slice(0, 3)) samples.push(headers.map(({ column }) => cellText(at(tab, row, column))));
  const unclearDate = unclear && localeDayFirst === undefined && correction.dayFirst === undefined ? unclear : undefined;
  return {
    list: { id, tabId: tab.id, tabTitle: tab.title, kind, layout: "list", headerRow: block.headerRow, columns, headers, samples, count: entries.length, ...(needsHelp.length ? { needsHelp } : {}), ...(unclearDate ? { unclearDate } : {}) },
    entries, skipped, isDashboard: DASHBOARD_WORDS.test(key(tab.title)),
  };
};

// ─── Categories by month ─────────────────────────────────────────────

interface Grid { tab: SheetTab; headerRow: number; nameColumn: number; months: Array<{ column: number; month: number; year?: number }>; rows: Array<{ row: number; name: string; kind: EntryKind; cells: Array<SheetCell | undefined> }>; isPlan: boolean; year?: number }

const transpose = (tab: SheetTab): SheetTab => ({ ...tab, tables: [], rows: Array.from({ length: width(tab) }, (_, column) => tab.rows.map((row) => row[column] || { value: null, text: "" })) });

const findGrids = (tab: SheetTab, workbook: SheetWorkbook): Grid[] => {
  const grids: Grid[] = [];
  for (let headerRow = 0; headerRow < tab.rows.length; headerRow += 1) {
    const months = (tab.rows[headerRow] || []).map((cell, column) => ({ column, ...readMonth(cell)! })).filter((item) => item.month);
    // Entries hold dates too, but a grid has several different months on one line.
    if (new Set(months.map((item) => `${item.year}-${item.month}`)).size < 3 || months.length > 60) continue;
    let nameColumn = months[0].column - 1;
    while (nameColumn > 0 && !profile(tab, nameColumn, headerRow + 1, Math.min(headerRow + 60, tab.rows.length - 1)).isText) nameColumn -= 1;
    if (nameColumn < 0) continue;
    const above = Array.from({ length: Math.min(headerRow + 1, 6) }, (_, index) => (tab.rows[headerRow - index] || []).slice(0, months[0].column).map((cell) => key(cellText(cell))).join(" ")).join(" ");
    const title = key(tab.title);
    let kind: EntryKind = kindOf(key(cellText(at(tab, headerRow, nameColumn)))) || kindOf(title) || kindOf(above) || "expense";
    const rows: Grid["rows"] = [];
    let row = headerRow + 1; let blanks = 0;
    for (; row < tab.rows.length && blanks < 6; row += 1) {
      const nameCell = at(tab, row, nameColumn); const name = cellText(nameCell);
      const cells = months.map(({ column }) => at(tab, row, column));
      if (months.filter(({ column }) => readMonth(at(tab, row, column))).length >= 3) break;
      if (!name) { blanks += 1; continue; }
      blanks = 0;
      if (cells.every((cell) => isBlank(cell))) { kind = kindOf(key(name)) || kind; continue; }
      if (!isLabel(nameCell) || SUMMARY_NAMES.test(key(name)) || cells.every((cell) => readAmount(cell) === null)) continue;
      rows.push({ row, name, kind, cells });
    }
    if (rows.length > 0) grids.push({ tab, headerRow, nameColumn, months, rows, isPlan: TARGET_WORDS.test(`${title} ${above}`) && !/\bactual/.test(`${title} ${above}`), year: yearIn(tab.title) ?? yearIn(above) ?? yearIn(workbook.title) });
    headerRow = row - 1;
  }
  return grids;
};

// ─── Categories and targets ──────────────────────────────────────────

interface CategoryList { categories: Array<SheetCategory & { loose?: boolean }>; withActuals: boolean; hasTargets: boolean; isDashboard: boolean }

const CATEGORY_HEADING = /^((expense|income|spending|budget)s? (categor(y|ies)|types?|items?|sources?)|categor(y|ies)( name)?|sources?|income sources?|expenses?|incomes?|budget items?|items?|names?|bills?|envelopes?)$/;

const readCategoryLists = (tab: SheetTab, entryBlocks: Block[], usedNames: Set<string>): CategoryList[] => {
  const lists: CategoryList[] = [];
  const isDashboard = DASHBOARD_WORDS.test(key(tab.title));
  const isHeader = (row: number) => {
    const cells = (tab.rows[row] || []).map((cell, column) => ({ column, cell })).filter(({ cell }) => !isBlank(cell));
    if (cells.length === 0 || !cells.every(({ cell }) => isLabel(cell))) return null;
    if (cells.some(({ cell }) => /\bdate$/.test(heading(cell))) || cells.filter(({ cell }) => readMonth(cell)).length >= 3) return null;
    const labels = cells.map(({ column, cell }) => ({ column, label: heading(cell) }));
    const targets = labels.filter(({ label }) => TARGET_WORDS.test(label) && !ACTUAL_WORDS.test(label) && !/categor|item|name/.test(label));
    const names = labels.filter(({ label }) => CATEGORY_HEADING.test(label));
    return targets.length > 0 || names.some(({ label }) => /categor|source/.test(label)) ? { labels, targets, names } : null;
  };
  const inEntries = (row: number) => entryBlocks.some((block) => block.tab === tab && row >= block.headerRow && row <= block.lastRow);
  for (let headerRow = 0; headerRow < tab.rows.length; headerRow += 1) {
    if (inEntries(headerRow)) continue;
    const header = isHeader(headerRow);
    if (!header) continue;
    let lastRow = headerRow + 1; while (lastRow < tab.rows.length && !inEntries(lastRow) && !isHeader(lastRow)) lastRow += 1;
    lastRow -= 1;
    const groups: Array<{ name: number; target?: number; yearly?: boolean; label: string }> = [];
    for (const { column, label } of header.targets) {
      const values = profile(tab, column, headerRow + 1, lastRow);
      if (values.seen > 0 && !values.isNumber) continue;
      const left = header.names.filter((name) => name.column < column).pop();
      let name = left?.column ?? column - 1;
      if (left === undefined) while (name >= 0 && !profile(tab, name, headerRow + 1, lastRow).isText) name -= 1;
      if (name < 0) continue;
      const yearly = /\b(annual|year|yearly|yr)\b/.test(label);
      const same = groups.find((group) => group.name === name);
      if (same) { if (same.yearly && !yearly) Object.assign(same, { target: column, yearly }); continue; }
      groups.push({ name, target: column, yearly, label: left?.label || "" });
    }
    if (groups.length === 0) for (const { column, label } of header.names) if (/categor|source/.test(label) && profile(tab, column, headerRow + 1, lastRow).isText) groups.push({ name: column, label });
    const first = groups.map((group) => group.name);
    groups.forEach((group, index) => {
      const range = { firstColumn: group.name, lastColumn: (first[index + 1] ?? width(tab)) - 1 };
      const labels = header.labels.filter(({ column }) => column >= range.firstColumn && column <= range.lastColumn);
      const typeColumn = labels.find(({ label }) => /^(type|kind)$/.test(label))?.column;
      let kind: EntryKind = kindOf(group.label) || (/source/.test(group.label) ? "income" : null) || kindOf(titleAbove(tab, headerRow, { firstColumn: range.firstColumn, lastColumn: range.lastColumn })) || kindOf(key(tab.title)) || "expense";
      const categories: CategoryList["categories"] = [];
      for (let row = headerRow + 1; row <= lastRow; row += 1) {
        const cell = at(tab, row, group.name); const name = cellText(cell); const id = key(name);
        if (!name || !isLabel(cell) || name.length > 60) continue;
        const others = filled(tab, row, range).filter(({ column }) => column !== group.name);
        const blankBefore = filled(tab, row - 1, range).length === 0;
        if (others.length === 0 && group.target !== undefined && !usedNames.has(id)) {
          // Alone on its line: a title, a note or a group name, unless entries use it as a category.
          if (/^(income|incomes|income sources?|income categories)$/.test(id)) { kind = "income"; continue; }
          if (/^(expenses?|spending|expense categories)$/.test(id)) { kind = "expense"; continue; }
          if (/\b(plan|planned|actuals?|vs|summary|overview|notes?|tips?)\b/.test(id) && blankBefore) break;
          if (blankBefore || row === headerRow + 1) continue;
        }
        if (SUMMARY_NAMES.test(id) || EXAMPLE.test(id) || monthNumber(id) || CATEGORY_HEADING.test(id)) continue;
        const type = typeColumn === undefined ? null : typeOf(key(cellText(at(tab, row, typeColumn))));
        const raw = group.target === undefined ? null : readAmount(at(tab, row, group.target), false);
        const target = raw === null ? null : Math.round((group.yearly ? raw / 12 : raw) * 100) / 100;
        categories.push({ kind: type === "income" || type === "expense" ? type : kind, name, target: target === null ? null : Math.abs(target), where: `${tab.title}, row ${row + 1}` });
      }
      if (categories.length > 0) lists.push({ categories, isDashboard, hasTargets: categories.some((category) => category.target !== null), withActuals: labels.some(({ label }) => ACTUAL_WORDS.test(label)) || /\bactual|\bvs\b/.test(titleText(tab, headerRow)) });
    });
    headerRow = lastRow;
  }
  return lists;
};
const titleText = (tab: SheetTab, headerRow: number) => {
  for (let row = headerRow - 1; row >= Math.max(0, headerRow - 3); row -= 1) { const cells = (tab.rows[row] || []).filter((cell) => !isBlank(cell)); if (cells.length) return cells.length <= 2 ? key(cells.map(cellText).join(" ")) : ""; }
  return "";
};

// ─── The whole workbook ──────────────────────────────────────────────

const sameEntry = (entry: SheetEntry) => [entry.kind, entry.date, key(entry.name), entry.amount.toFixed(2), key(entry.category)].join("|");

export const readWorkbook = (workbook: SheetWorkbook, corrections: ListCorrections = {}, today = new Date()): SheetReading => {
  const notes: string[] = [];
  const tabs = workbook.tabs.filter((tab) => !tab.hidden && tab.rows.some((row) => row.some((cell) => !isBlank(cell))));
  const blocks = tabs.flatMap(findBlocks);
  if (blocks.length === 0) for (const tab of tabs) { const block = findHeaderless(tab); if (block) blocks.push(block); }

  // Income categories first: they tell which rows of a combined list are income.
  const incomeNames = new Set(tabs.flatMap((tab) => readCategoryLists(tab, blocks, new Set())).flatMap((list) => list.categories).filter((category) => category.kind === "income").map((category) => key(category.name)));
  const ordinals = new Map<string, number>();
  let read = blocks.map((block) => {
    const place = `${block.tab.title}:${block.firstColumn}`; const ordinal = ordinals.get(place) || 0; ordinals.set(place, ordinal + 1);
    const id = `${place}:${ordinal}`;
    return { block, ...readBlock(block, id, workbook, incomeNames, corrections[id]) };
  });
  // Lists that need an answer only matter when they hold something.
  read = read.filter(({ list, block }) => list.count > 0 || block.fromTable || corrections[list.id] || (list.needsHelp && !DASHBOARD_WORDS.test(key(list.tabTitle))));
  if (read.some(({ list }) => list.count > 0)) read = read.filter(({ list, block }) => list.count > 0 || block.fromTable || corrections[list.id] || !list.needsHelp?.includes("date"));

  // A dashboard often shows some of the same rows again. Importing them would count them twice.
  const bySize = [...read].sort((a, b) => Number(a.isDashboard) - Number(b.isDashboard) || b.entries.length - a.entries.length);
  const dropped = new Set<string>();
  bySize.forEach((item, index) => {
    if (item.entries.length === 0 || corrections[item.list.id]?.kind) return;
    const larger = bySize.slice(0, index).find((other) => {
      if (dropped.has(other.list.id) || other.list.tabTitle === item.list.tabTitle) return false;
      const left = new Map<string, number>(); for (const entry of other.entries) left.set(sameEntry(entry), (left.get(sameEntry(entry)) || 0) + 1);
      return (item.entries.length >= 3 || item.isDashboard) && item.entries.every((entry) => { const count = left.get(sameEntry(entry)) || 0; left.set(sameEntry(entry), count - 1); return count > 0; });
    });
    if (larger || (item.isDashboard && bySize.some((other) => !other.isDashboard && other.entries.length > 0))) {
      dropped.add(item.list.id);
      notes.push(larger ? `The ${item.list.tabTitle} tab repeats rows from ${larger.list.tabTitle}, so it was left out.` : `The ${item.list.tabTitle} tab looks like a summary, so it was left out.`);
    }
  });
  read = read.filter(({ list }) => !dropped.has(list.id));

  // Categories by month: a plan gives targets; amounts spent give one entry per month, unless a list already does.
  const lists = read.map(({ list }) => list);
  const ignored = (id: string) => corrections[id]?.kind === "ignore";
  const active = read.filter(({ list }) => !ignored(list.id));
  let entries = active.flatMap((item) => item.entries);
  const skipped = active.flatMap((item) => item.skipped);
  const plans: SheetCategory[] = [];
  const kindsListed = new Set(entries.map((entry) => entry.kind));
  const thisMonth = today.getFullYear() * 12 + today.getMonth() + 1;
  for (const tab of tabs) {
    if (blocks.some((block) => block.tab === tab && read.some((item) => item.block === block))) continue;
    let grids = findGrids(tab, workbook);
    if (grids.length === 0 && tab.rows.length <= 400) grids = findGrids(transpose(tab), workbook);
    grids.forEach((grid, index) => {
      const id = `${tab.title}:grid:${index}`;
      const fallback = grid.year ?? today.getFullYear();
      if (grid.isPlan) {
        for (const row of grid.rows) {
          // The plan for this month, else the latest one before it, else the first one there is.
          const planned = row.cells.map((cell, place) => ({ amount: readAmount(cell), when: (grid.months[place].year ?? fallback) * 12 + grid.months[place].month })).filter((item) => item.amount !== null);
          const current = planned.filter((item) => item.when <= thisMonth).pop() || planned[0];
          if (current) plans.push({ kind: row.kind, name: row.name, target: Math.abs(current.amount!), where: tab.title });
        }
        return;
      }
      const found: SheetEntry[] = [];
      for (const row of grid.rows) {
        if (kindsListed.has(row.kind) && !corrections[id]?.kind) continue;
        row.cells.forEach((cell, place) => {
          const amount = readAmount(cell); const { month, year } = grid.months[place];
          if (amount) found.push({ kind: corrections[id]?.kind === "income" ? "income" : row.kind, date: toDay(year ?? fallback, month, 1), name: row.name, amount: Math.abs(amount), category: row.name, notes: "", where: tab.title });
        });
      }
      if (found.length === 0) return;
      const kinds = new Set(found.map((entry) => entry.kind));
      lists.push({ id, tabId: tab.id, tabTitle: tab.title, kind: kinds.size > 1 ? "mixed" : [...kinds][0], layout: "grid", headerRow: grid.headerRow, columns: {}, headers: [], count: found.length });
      if (ignored(id)) return;
      entries = entries.concat(found);
      notes.push(`The ${tab.title} tab has one amount per category and month. Each becomes one entry on the first of that month.`);
      if (!grid.year && grid.months.some((item) => !item.year)) notes.push(`The ${tab.title} tab does not say which year it is, so ${fallback} was used.`);
    });
  }

  // Categories: a clean list wins over a plan-versus-actual table, and that wins over a dashboard.
  const usedNames = new Set(entries.map((entry) => key(entry.category)).filter(Boolean));
  const all = tabs.flatMap((tab) => readCategoryLists(tab, blocks, usedNames));
  const rank = (list: CategoryList) => (list.isDashboard ? 2 : 0) + (list.withActuals ? 1 : 0);
  const best = Math.min(...all.map(rank));
  const categories = new Map<string, SheetCategory>();
  const add = (category: SheetCategory) => {
    const id = `${category.kind}:${key(category.name)}`; const existing = categories.get(id);
    if (!existing) categories.set(id, { kind: category.kind, name: clean(category.name), target: category.target, where: category.where });
    else if (existing.target === null) existing.target = category.target;
  };
  all.filter((list) => rank(list) === best).sort((a, b) => Number(b.hasTargets) - Number(a.hasTargets)).forEach((list) => list.categories.forEach(add));
  plans.forEach(add);
  for (const { block, list } of active) {
    const choices = list.columns.category === undefined ? undefined : block.tab.dropdowns?.[list.columns.category];
    if (choices && list.kind !== "mixed") for (const name of choices) if (clean(name)) add({ kind: list.kind, name, target: null, where: `${list.tabTitle} dropdown` });
  }
  for (const entry of entries) {
    if (!entry.category) continue;
    const id = `${entry.kind}:${key(entry.category)}`;
    if (!categories.has(id)) add({ kind: entry.kind, name: entry.category, target: null, where: entry.where });
    entry.category = categories.get(id)!.name;
  }

  const reasons = new Map<string, { reason: string; count: number; examples: string[] }>();
  for (const { reason, example } of skipped) {
    const item = reasons.get(reason) || { reason, count: 0, examples: [] };
    item.count += 1; if (item.examples.length < 5) item.examples.push(example);
    reasons.set(reason, item);
  }
  return { spreadsheetId: workbook.id, title: workbook.title, lists, entries, categories: [...categories.values()], skipped: [...reasons.values()].sort((a, b) => b.count - a.count), notes,
    currency: findCurrencyMarks(workbook, lists.filter((list) => !ignored(list.id)), entries.length > 0 && entries.every((entry) => entry.currency)) };
};
