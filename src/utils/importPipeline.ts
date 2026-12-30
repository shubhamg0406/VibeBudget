import type {
  ExpenseCategory,
  ImportBatch,
  ImportPreviewOptions,
  ImportRecord,
  ImportRecordKind,
  ImportRecordStatus,
  ImportSource,
  Income,
  IncomeCategory,
  Transaction,
} from "../types";
import { normalizeDateString } from "./dateUtils";
import { parseAndroidNotificationHistory } from "./androidNotificationImport";
import { buildMerchantCategoryMap, mapMerchantToCategory } from "./merchantCategoryMap";
import type { MerchantCategoryMap } from "./merchantCategoryMap";

interface PreviewImportArgs {
  source: ImportSource;
  payload: string | unknown[] | Record<string, unknown>;
  options?: ImportPreviewOptions;
  existing: {
    transactions: Transaction[];
    income: Income[];
    expenseCategories: ExpenseCategory[];
    incomeCategories: IncomeCategory[];
  };
}

interface ParsedRecordCandidate {
  kind: ImportRecordKind;
  source_id?: string;
  date?: string;
  merchant?: string;
  amount?: number;
  category?: string;
  notes?: string;
  raw_description?: string;
  currency?: string;
  raw_payload?: unknown;
}

/** Sources whose rows carry the bank's own transaction id, so equal rows are still distinct. */
const SOURCES_WITH_UNIQUE_IDS = new Set<ImportSource>(["plaid", "bank_feed"]);

const DEFAULT_EXPENSE_CATEGORY = "Misc.";
const DEFAULT_INCOME_CATEGORY = "Uncategorized";

const normalizeText = (value: string | undefined) => (value || "").trim().replace(/\s+/g, " ");
const normalizeKeyText = (value: string | undefined) => normalizeText(value).toLowerCase();

const normalizeAmount = (value: unknown) => {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  const cleaned = String(value || "").replace(/[^-0-9.]/g, "");
  const parsed = Number.parseFloat(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
};

const hashString = (value: string) => {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
};

const makeBatchId = (source: ImportSource, payload: unknown) => {
  const payloadKey = typeof payload === "string" ? payload.slice(0, 5000) : JSON.stringify(payload).slice(0, 5000);
  return `import-${source}-${hashString(`${Date.now()}|${payloadKey}`)}`;
};

/** Splits CSV text into rows, keeping line breaks that sit inside quoted cells. */
export const splitCsvLines = (text: string): string[] => {
  const lines: string[] = [];
  let current = "";
  let inQuotes = false;
  for (const char of text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n")) {
    if (char === "\"") inQuotes = !inQuotes;
    if (char === "\n" && !inQuotes) {
      lines.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  lines.push(current);
  return lines;
};

/** Quotes every cell that needs it, so that an export can be imported again unchanged. */
export const toCsv = (headers: string[], rows: unknown[][]) => [headers, ...rows]
  .map((row) => row.map((cell) => {
    const text = String(cell ?? "");
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }).join(","))
  .join("\n");

export const splitDelimitedRow = (row: string, delimiter: string) => {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let index = 0; index < row.length; index += 1) {
    const char = row[index];
    if (char === "\"") {
      if (inQuotes && row[index + 1] === "\"") {
        current += "\"";
        index += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === delimiter && !inQuotes) {
      result.push(current);
      current = "";
    } else {
      current += char;
    }
  }

  result.push(current);
  return result.map((value) => value.trim().replace(/^"|"$/g, ""));
};

const normalizeDate = (value: unknown) => {
  const raw = String(value || "").trim();
  if (!raw) return "";
  return normalizeDateString(raw) || raw;
};

const detectDelimiter = (text: string) => {
  const sample = text.split(/\r?\n/).slice(0, 5).join("\n");
  const tabCount = (sample.match(/\t/g) || []).length;
  const commaCount = (sample.match(/,/g) || []).length;
  return tabCount > commaCount ? "\t" : ",";
};

const parseCsvCandidates = (payload: string, options?: ImportPreviewOptions): ParsedRecordCandidate[] => {
  const type = options?.type || "expenses";
  const delimiter = detectDelimiter(payload);
  const lines = splitCsvLines(payload).filter((line) => line.trim() !== "");
  const dataLines = options?.hasHeader === false ? lines : lines.slice(1);

  return dataLines.map((line) => {
    const [first, second, third, fourth, fifth] = splitDelimitedRow(line, delimiter);

    if (type === "expenseCategories" || type === "incomeCategories") {
      return {
        kind: type === "expenseCategories" ? "expenseCategory" : "incomeCategory",
        merchant: first,
        amount: normalizeAmount(second),
        raw_payload: line,
      };
    }

    return {
      kind: type === "income" ? "income" : "expense",
      date: normalizeDate(first),
      merchant: second,
      amount: normalizeAmount(third),
      category: fourth,
      notes: fifth || "",
      raw_description: line,
      raw_payload: line,
    };
  });
};

const parseRowsCandidates = (
  payload: unknown[],
  options?: ImportPreviewOptions
): ParsedRecordCandidate[] => {
  const type = options?.type || "expenses";
  return payload.map((row) => {
    const wrapped = (!Array.isArray(row) && row && typeof row === "object")
      ? row as { __row?: unknown[]; __sourceId?: string; __rawDescription?: string; __currency?: string }
      : null;
    const values = Array.isArray(row) ? row : (Array.isArray(wrapped?.__row) ? wrapped.__row : []);
    const [first, second, third, fourth, fifth] = values;
    const sourceId = wrapped?.__sourceId;

    if (type === "expenseCategories" || type === "incomeCategories") {
      return {
        kind: type === "expenseCategories" ? "expenseCategory" : "incomeCategory",
        source_id: sourceId,
        merchant: normalizeText(String(first || "")),
        amount: normalizeAmount(second),
        raw_payload: row,
      };
    }

    return {
      kind: type === "income" ? "income" : "expense",
      source_id: sourceId,
      date: normalizeDate(first),
      merchant: normalizeText(String(second || "")),
      amount: normalizeAmount(third),
      category: normalizeText(String(fourth || "")),
      notes: normalizeText(String(fifth || "")),
      raw_description: wrapped?.__rawDescription || (Array.isArray(row) ? row.join(", ") : undefined),
      currency: wrapped?.__currency,
      raw_payload: row,
    };
  });
};

const parseManualBackupCandidates = (payload: string | Record<string, unknown>): ParsedRecordCandidate[] => {
  const parsed = typeof payload === "string" ? JSON.parse(payload) : payload;
  const transactions = Array.isArray(parsed.transactions) ? parsed.transactions as Transaction[] : [];
  const income = Array.isArray(parsed.income) ? parsed.income as Income[] : [];
  const expenseCategories = Array.isArray(parsed.expenseCategories) ? parsed.expenseCategories as ExpenseCategory[] : [];
  const incomeCategories = Array.isArray(parsed.incomeCategories) ? parsed.incomeCategories as IncomeCategory[] : [];

  return [
    ...expenseCategories.map((category) => ({
      kind: "expenseCategory" as const,
      source_id: `backup-expense-category-${category.id || hashString(category.name)}`,
      merchant: category.name,
      amount: category.target_amount,
      raw_payload: category,
    })),
    ...incomeCategories.map((category) => ({
      kind: "incomeCategory" as const,
      source_id: `backup-income-category-${category.id || hashString(category.name)}`,
      merchant: category.name,
      amount: category.target_amount,
      raw_payload: category,
    })),
    ...transactions.map((item) => ({
      kind: "expense" as const,
      source_id: item.source_id || `backup-expense-${item.id}`,
      date: item.date,
      merchant: item.vendor,
      amount: item.amount,
      category: item.category_name,
      notes: item.notes,
      raw_description: item.raw_description || item.notes,
      currency: item.currency,
      raw_payload: item,
    })),
    ...income.map((item) => ({
      kind: "income" as const,
      source_id: item.source_id || `backup-income-${item.id}`,
      date: item.date,
      merchant: item.source,
      amount: item.amount,
      category: item.category,
      notes: item.notes,
      raw_description: item.raw_description || item.notes,
      currency: item.currency,
      raw_payload: item,
    })),
  ];
};

const parseAndroidCandidates = (payload: string, options?: ImportPreviewOptions): ParsedRecordCandidate[] => {
  const type = options?.type === "income" ? "income" : "expenses";
  const parsed = parseAndroidNotificationHistory(payload, type);
  return parsed.rows.map((row, index) => {
    const [date, merchant, amount, category, notes] = row;
    return {
      kind: type === "income" ? "income" : "expense",
      source_id: `android-${hashString(row.join("|")) || index}`,
      date,
      merchant,
      amount,
      category,
      notes,
      raw_description: notes,
      raw_payload: row,
    };
  });
};

const makeFallbackKey = (
  kind: ImportRecordKind,
  date: string | undefined,
  merchant: string | undefined,
  amount: number | undefined,
  notes: string | undefined
) => [
  kind,
  date || "",
  normalizeKeyText(merchant),
  Number.isFinite(amount) ? Number(amount).toFixed(2) : "0.00",
  normalizeKeyText(notes),
].join("|");

type ExistingRow = { item: Transaction | Income; kind: "expense" | "income"; used: boolean };

/**
 * Pairs every incoming row with at most one row already in the app, so that two
 * identical coffees in a sheet stay two coffees, and importing again adds nothing.
 *
 * 1. By source id. This still matches after the user edits the row in the app.
 * 2. By content (date, merchant, amount, notes) for rows from another source or an
 *    older version. Notes, not raw_description, because its format changed over time.
 *
 * Rows without an id get one from their content. Ids based on row position used to make
 * the second file imported look like a copy of the first.
 */
const matchExistingRows = (
  candidates: ParsedRecordCandidate[],
  source: ImportSource,
  existing: PreviewImportArgs["existing"],
) => {
  const rows: ExistingRow[] = [
    ...existing.transactions.map((item) => ({ item, kind: "expense" as const, used: false })),
    ...existing.income.map((item) => ({ item, kind: "income" as const, used: false })),
  // Prefer a live row over one the user deleted when both could match.
  ].sort((a, b) => Number(Boolean(a.item.deleted)) - Number(Boolean(b.item.deleted)));
  const bySourceId = new Map<string, ExistingRow>();
  const byContent = new Map<string, ExistingRow[]>();
  for (const row of rows) {
    const { item, kind } = row;
    if (item.import_source === source && item.source_id && !bySourceId.has(`${kind}|${item.source_id}`)) {
      bySourceId.set(`${kind}|${item.source_id}`, row);
    }
    if (SOURCES_WITH_UNIQUE_IDS.has(source) && item.import_source === source) continue;
    const merchant = kind === "expense" ? (item as Transaction).vendor : (item as Income).source;
    const key = makeFallbackKey(kind, item.date, merchant, item.amount, item.notes);
    byContent.set(key, [...(byContent.get(key) || []), row]);
  }

  const contentKeys = candidates.map((candidate) =>
    makeFallbackKey(candidate.kind, candidate.date, candidate.merchant, candidate.amount, candidate.notes));
  // Repeats inside one file are kept, because the same coffee can be bought twice, but flagged.
  const seen = new Set<string>();
  const repeats = contentKeys.map((key) => {
    const repeated = seen.has(key) && !SOURCES_WITH_UNIQUE_IDS.has(source);
    seen.add(key);
    return repeated;
  });
  const usedIds = new Set<string>();
  const sourceIds = candidates.map((candidate, index) => {
    if (candidate.kind !== "expense" && candidate.kind !== "income") return candidate.source_id;
    const base = candidate.source_id || `${source}-${candidate.kind}-${hashString(contentKeys[index])}`;
    let id = base;
    for (let copy = 2; usedIds.has(`${candidate.kind}|${id}`); copy += 1) id = `${base}-${copy}`;
    usedIds.add(`${candidate.kind}|${id}`);
    return id;
  });

  const matches: Array<ExistingRow | undefined> = candidates.map((candidate, index) => {
    const row = bySourceId.get(`${candidate.kind}|${sourceIds[index]}`);
    if (row) row.used = true;
    return row;
  });
  candidates.forEach((_, index) => {
    if (matches[index]) return;
    const row = byContent.get(contentKeys[index])?.find((entry) => !entry.used);
    if (!row) return;
    row.used = true;
    matches[index] = row;
  });

  return {
    sourceIds,
    matches,
    repeats,
    unmatched: rows.filter((row) => !row.used && !row.item.deleted && row.item.import_source === source).map((row) => row.item.id),
  };
};

const classifyCandidate = (
  rawCandidate: ParsedRecordCandidate,
  sourceId: string | undefined,
  match: ExistingRow | undefined,
  isRepeat: boolean,
  source: ImportSource,
  knownExpenseCategories: Set<string>,
  merchantCategoryMap?: MerchantCategoryMap,
): ImportRecord => {
  const warnings: string[] = [];
  const candidate = { ...rawCandidate, source_id: sourceId };

  let category = normalizeText(candidate.category);
  const merchant = normalizeText(candidate.merchant);
  const amount = Number(candidate.amount || 0);
  const date = normalizeText(candidate.date);

  if (candidate.kind === "expense") {
    // Someone who deleted all categories gets the ones that come in.
    if (!category || (knownExpenseCategories.size > 0 && !knownExpenseCategories.has(normalizeKeyText(category)))) {
      const mapped = merchant && merchantCategoryMap
        ? mapMerchantToCategory(merchant, merchantCategoryMap)
        : null;
      if (mapped && knownExpenseCategories.has(normalizeKeyText(mapped))) {
        category = mapped;
      } else {
        if (category && normalizeKeyText(category) !== normalizeKeyText(DEFAULT_EXPENSE_CATEGORY)) {
          warnings.push(`Unknown expense category "${category}" mapped to ${DEFAULT_EXPENSE_CATEGORY}.`);
        }
        category = DEFAULT_EXPENSE_CATEGORY;
      }
    }
  }

  if (candidate.kind === "income" && !category) {
    category = DEFAULT_INCOME_CATEGORY;
    warnings.push(`Missing income category mapped to ${DEFAULT_INCOME_CATEGORY}.`);
  }

  if ((candidate.kind === "expense" || candidate.kind === "income") && !date) warnings.push("Missing date.");
  if ((candidate.kind === "expense" || candidate.kind === "income") && date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    warnings.push(`Missing a readable date (found "${date}").`);
  }
  if ((candidate.kind === "expense" || candidate.kind === "income") && !merchant) warnings.push("Missing merchant/source.");
  // A backup holds what the app had saved, refunds and zero amounts included.
  const amountIsUsable = source === "manual_backup" ? candidate.amount !== undefined && Number.isFinite(amount) : amount > 0;
  if ((candidate.kind === "expense" || candidate.kind === "income") && !amountIsUsable) warnings.push("Missing or invalid amount.");
  if ((candidate.kind === "expenseCategory" || candidate.kind === "incomeCategory") && !merchant) warnings.push("Missing category name.");

  const invalid = warnings.some((warning) => warning.startsWith("Missing"));
  const duplicate = Boolean(match);
  if (isRepeat && !duplicate && (candidate.kind === "expense" || candidate.kind === "income")) {
    warnings.push("Repeats another row in this import. Leave it out if it is not a separate purchase.");
  }
  if (match?.item.deleted) warnings.push("You deleted this in VibeBudget, so it is skipped.");
  const status: ImportRecordStatus = invalid ? "invalid" : duplicate ? "duplicate" : warnings.length > 0 ? "warning" : "new";

  return {
    id: `${source}-${hashString(JSON.stringify(candidate))}`,
    kind: candidate.kind,
    status,
    source,
    source_id: candidate.source_id,
    date,
    merchant,
    amount,
    category,
    notes: normalizeText(candidate.notes),
    raw_description: candidate.raw_description,
    currency: candidate.currency,
    confidence: status === "new" ? 0.95 : status === "warning" ? 0.7 : status === "duplicate" ? 0.9 : 0.2,
    warnings,
    raw_payload: candidate.raw_payload,
  };
};

const summarize = (records: ImportRecord[]) => ({
  total: records.length,
  new: records.filter((record) => record.status === "new").length,
  duplicate: records.filter((record) => record.status === "duplicate").length,
  warning: records.filter((record) => record.status === "warning").length,
  invalid: records.filter((record) => record.status === "invalid").length,
});

export const previewImportBatch = ({
  source,
  payload,
  options,
  existing,
}: PreviewImportArgs): ImportBatch => {
  let candidates: ParsedRecordCandidate[] = [];
  const warnings: string[] = [];

  try {
    if (source === "csv" && !Array.isArray(payload)) {
      candidates = parseCsvCandidates(String(payload || ""), options);
    } else if (source === "android_notifications") {
      candidates = parseAndroidCandidates(String(payload || ""), options);
    } else if (source === "manual_backup") {
      candidates = parseManualBackupCandidates(payload as string | Record<string, unknown>);
    } else if (Array.isArray(payload)) {
      candidates = parseRowsCandidates(payload, options);
    } else {
      warnings.push(`${source} imports are not implemented yet.`);
    }
  } catch (error) {
    warnings.push(error instanceof Error ? error.message : "Failed to parse import payload.");
  }

  const merchantCatMap = buildMerchantCategoryMap(existing.transactions, existing.income);
  const knownExpenseCategories = new Set(existing.expenseCategories.map((item) => normalizeKeyText(item.name)));
  // A backup brings its own categories, so its entries keep them on a new account.
  if (source === "manual_backup") {
    for (const item of candidates) if (item.kind === "expenseCategory") knownExpenseCategories.add(normalizeKeyText(item.merchant));
  }
  const { sourceIds, matches, repeats, unmatched } = matchExistingRows(candidates, source, existing);
  const records = candidates.map((candidate, index) =>
    classifyCandidate(candidate, sourceIds[index], matches[index], repeats[index], source, knownExpenseCategories, merchantCatMap));

  return {
    id: makeBatchId(source, payload),
    source,
    createdAt: new Date().toISOString(),
    records,
    ignoredRows: Math.max(0, Array.isArray(payload) ? payload.length - candidates.length : 0),
    warnings,
    unmatchedExistingIds: unmatched,
    summary: summarize(records),
  };
};
