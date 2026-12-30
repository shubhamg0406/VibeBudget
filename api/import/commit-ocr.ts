import crypto from "node:crypto";
import { authenticatedRoute, getSupabaseAdmin, HttpError } from "../../src/server/http.js";
import { fetchAllRows } from "../../src/utils/fetchAllRows.js";

type CommitMode = "individual" | "category";

interface CommitRow {
  date?: string;
  merchant?: string;
  category?: string;
  notes?: string;
  amount?: number;
  amount_formula?: string;
}

const normalizeRows = (rows: unknown[]): CommitRow[] => rows
  .map((row) => (row && typeof row === "object" ? row as CommitRow : null))
  .filter(Boolean)
  .map((row) => ({
    date: String(row?.date || "").trim(),
    merchant: String(row?.merchant || "").trim(),
    category: String(row?.category || "Misc.").trim() || "Misc.",
    notes: String(row?.notes || "").trim(),
    amount: Number(row?.amount || 0),
  }))
  .filter((row) => /^\d{4}-\d{2}-\d{2}$/.test(row.date) && row.merchant && Number.isFinite(row.amount) && row.amount > 0);

const toCategoryRows = (rows: CommitRow[]): CommitRow[] => {
  const grouped = new Map<string, CommitRow[]>();
  rows.forEach((row) => {
    const key = [row.date, row.merchant, row.category].join("|").toLowerCase();
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key)?.push(row);
  });

  const consolidated: CommitRow[] = [];
  grouped.forEach((items) => {
    const first = items[0];
    const amounts = items.map((item) => Number(item.amount || 0));
    const amount = amounts.reduce((sum, a) => sum + a, 0);
    const amountFormula = "=" + amounts.map((a) => a.toFixed(2)).join("+");
    const notes = items.map((item) => item.notes).filter(Boolean).join("; ");
    consolidated.push({
      date: first.date,
      merchant: first.merchant,
      category: first.category,
      notes,
      amount: Number(amount.toFixed(2)),
      amount_formula: amountFormula,
    });
  });
  return consolidated;
};

const MAX_ROWS = 500;
const nameKey = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

export default authenticatedRoute("POST", "Failed to save the imported rows.", async (req, res, user) => {
  const mode = (req.body?.mode || "individual") as CommitMode;
  if (mode !== "individual" && mode !== "category") throw new HttpError(400, "mode must be `individual` or `category`.");
  const rawRows = req.body?.rows;
  if (!Array.isArray(rawRows) || rawRows.length === 0) throw new HttpError(400, "rows must be a non-empty array.");
  if (rawRows.length > MAX_ROWS) throw new HttpError(400, `Maximum ${MAX_ROWS} rows per import.`);

  const normalized = normalizeRows(rawRows);
  if (normalized.length === 0) throw new HttpError(400, "No valid rows to commit.");
  const commitRows = mode === "category" ? toCategoryRows(normalized) : normalized;

  const admin = getSupabaseAdmin();
  const now = new Date().toISOString();
  const batchId = `ocr-${crypto.randomUUID()}`;

  // Reuse the user's categories so an import never resets a budget target or adds a twin.
  const existing = await fetchAllRows<{ id: string; name: string }>(() =>
    admin.from("categories").select("id, name").eq("user_id", user.id).eq("deleted", false));
  const categoryIds = new Map(existing.map((category) => [nameKey(category.name), category]));
  const created: Array<{ id: string; name: string }> = [];
  for (const row of commitRows) {
    const key = nameKey(row.category || "Misc.");
    if (categoryIds.has(key)) continue;
    const category = { id: crypto.randomUUID(), name: row.category || "Misc." };
    categoryIds.set(key, category);
    created.push(category);
  }
  if (created.length > 0) {
    const { error } = await admin.from("categories").insert(created.map((category) => ({
      ...category, user_id: user.id, target_amount: 0, deleted: false, updated_at: now,
    })));
    if (error) throw error;
  }

  const { error } = await admin.from("transactions").insert(commitRows.map((row, index) => {
    const category = categoryIds.get(nameKey(row.category || "Misc."))!;
    return {
      id: `document_ocr-expense-${batchId}-${index + 1}`,
      user_id: user.id,
      date: row.date,
      vendor: row.merchant,
      amount: Number(row.amount),
      amount_formula: row.amount_formula ?? null,
      category_id: category.id,
      category_name: category.name,
      notes: row.notes || "",
      import_source: "document_ocr",
      source_id: `${batchId}-${index + 1}`,
      import_batch_id: batchId,
      raw_description: row.notes || "",
      status: "posted",
      updated_at: now,
    };
  }));
  if (error) throw error;
  return res.json({ success: true, mode, imported: commitRows.length });
});
