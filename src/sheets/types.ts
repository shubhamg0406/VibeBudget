/** One spreadsheet cell: the raw value, the text a person sees, and the day when it holds a date. */
export interface SheetCell { value: string | number | boolean | null; text: string; date?: string }

export interface SheetTable { name: string; firstRow: number; lastRow: number; firstColumn: number; lastColumn: number }

/** `dropdowns` lists the choices of a column that has a dropdown, by column number. */
export interface SheetTab { id: string; title: string; hidden: boolean; rows: SheetCell[][]; tables: SheetTable[]; dropdowns?: Record<number, string[]> }

/** `locale` such as "en_CA" settles whether 3/4/2025 is March or April. */
export interface SheetWorkbook { id: string; title: string; locale?: string; tabs: SheetTab[] }

export type EntryKind = "expense" | "income";
export type EntryField = "date" | "name" | "amount" | "debit" | "credit" | "category" | "type" | "notes" | "currency";
export type EntryColumns = Partial<Record<EntryField, number>>;

/** A list of entries found in a tab. `kind` is "mixed" when each row says whether it is income. */
export interface EntryList {
  id: string; tabId: string; tabTitle: string; kind: EntryKind | "mixed"; layout: "list" | "grid";
  headerRow: number; columns: EntryColumns; headers: Array<{ column: number; label: string }>;
  count: number; needsHelp?: EntryField[];
  /** A date from the list that could be read as day/month or month/day, when nothing in the sheet settles it. */
  unclearDate?: string;
  /** A few rows as text, one value per heading, to show next to a question. */
  samples?: string[][];
}

export interface SheetEntry { kind: EntryKind; date: string; name: string; amount: number; category: string; notes: string; currency?: string; where: string }
export interface SheetCategory { kind: EntryKind; name: string; target: number | null; where: string }
export interface SkippedRows { reason: string; count: number; examples: string[] }

/** Currency codes and signs seen next to the amounts, and the currency of the sheet's country. */
export interface CurrencyMarks { codes: string[]; signs: string[]; everyRowHasOne: boolean; local?: string }

export interface SheetReading {
  spreadsheetId: string; title: string; lists: EntryList[]; entries: SheetEntry[]; categories: SheetCategory[]; skipped: SkippedRows[];
  /** Plain sentences about choices the reader made, such as a tab left out because it repeats another. */
  notes: string[];
  currency: CurrencyMarks;
}

/** What someone corrected by hand on the review screen, by list id. */
export type ListCorrections = Record<string, { kind?: EntryKind | "mixed" | "ignore"; columns?: EntryColumns; dayFirst?: boolean }>;

export interface ImportSwitches { expenses: boolean; income: boolean; categories: boolean; targets: boolean }

export interface SheetConnection {
  spreadsheetId: string; url: string; title: string;
  /** "link" reads a sheet that anyone with the link can view; "google" needs the user's Google sign-in. */
  access: "link" | "google";
  corrections: ListCorrections; switches: ImportSwitches; addLookalikes: boolean;
  /** The currency of amounts that do not name one. Missing until the first import. */
  currency?: string;
  /** Only while reviewing: take out entries of the older version that match no row. */
  removeOlder?: boolean;
  lastRefreshAt?: string | null;
  /** Where each list was at the last import, to notice a tab that went missing. */
  tabs: Array<{ title: string; kind: EntryKind | "mixed" }>;
  /** Sheet category ("expense:food") to the app's category, so renaming or deleting it in the app lasts. */
  categoryMap: Record<string, { id: string; target: number | null }>;
  /** Rows left alone last time because the same entry came from somewhere else. */
  lookalikes: number;
}

/** Everything needed to take an import back. Saved before the first write. */
export interface ImportJournal {
  batchId: string; at: string; title: string; tag: string;
  added: number; changed: number; removed: number;
  hidden: { transactions: string[]; income: string[] };
  newCategories: { expense: string[]; income: string[] };
  oldTargets: Array<{ kind: EntryKind; id: string; target: number }>;
  previous?: SheetConnection | null;
}

/** What `users.google_sheets_config` holds. The older version's fields may still sit next to these. */
export interface SheetState {
  connection?: SheetConnection | null; pending?: ImportJournal | null; undo?: ImportJournal | null;
  spreadsheetId?: string; spreadsheetUrl?: string; spreadsheetTitle?: string;
}
