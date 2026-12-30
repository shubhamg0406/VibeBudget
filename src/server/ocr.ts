import type { ExtractTransactionsResponse } from "../types";
import { AiClientError, callAiOcr } from "./aiClient.js";
import { resolveAiConfig, type ServerAiKey } from "./aiConfig.js";
import { HttpError, requireUser, sendError, type ApiRequest, type AuthenticatedUser } from "./http.js";
import { enforceAiQuota } from "./rateLimit.js";

const DEFAULT_CATEGORIES = [
  "Car fuel", "Clothing", "Electronics", "Entertainment", "Going out food", "Groceries", "Household Items",
  "Insurance", "Medical", "Misc.", "Public transportation", "Rent", "Shopping", "Telecom", "Travel", "Utilities",
];
const MAX_FILES = 20;
const MAX_ESTIMATED_PAGES = 50;
const ALLOWED_TYPES = /^(image\/(png|jpe?g|webp|heic|heif)|application\/pdf)$/;

interface UploadedFile { name: string; type?: string; content?: string }

export interface OcrDependencies {
  authenticate: (req: ApiRequest) => Promise<AuthenticatedUser>;
  enforceQuota: typeof enforceAiQuota;
  callOcr: typeof callAiOcr;
  serverKey?: () => ServerAiKey;
}

const readCategories = (raw: unknown): string[] => {
  const names = (Array.isArray(raw) ? raw : [])
    .filter((name): name is string => typeof name === "string" && Boolean(name.trim()))
    .map((name) => name.trim().replace(/["\r\n]/g, " ").slice(0, 60))
    .slice(0, 80);
  return names.length > 0 ? names : DEFAULT_CATEGORIES;
};

/** POST /api/import/extract-transactions, shared by the Vercel function and the Express server. */
export const createOcrHandler = (overrides: Partial<OcrDependencies> = {}) => {
  const deps: OcrDependencies = { authenticate: requireUser, enforceQuota: enforceAiQuota, callOcr: callAiOcr, ...overrides };
  return async (req: any, res: any) => {
    try {
      const user = await deps.authenticate(req);
      const { files, targetType, aiConfig: rawAiConfig, categories } = req.body || {};
      if (!Array.isArray(files) || files.length === 0) throw new HttpError(400, "`files` must be a non-empty array.");
      if (files.length > MAX_FILES) throw new HttpError(400, `Maximum ${MAX_FILES} files per request.`);
      const uploadedFiles = files as UploadedFile[];
      const totalPages = uploadedFiles.reduce((sum, file) => sum + (file?.type === "application/pdf" ? 10 : 1), 0);
      if (totalPages > MAX_ESTIMATED_PAGES) {
        throw new HttpError(400, `Estimated pages (${totalPages}) exceeds maximum of ${MAX_ESTIMATED_PAGES}. Please split into smaller batches.`);
      }
      const { config, usesOwnKey } = resolveAiConfig(rawAiConfig, deps.serverKey?.());
      await deps.enforceQuota("ocr", user.id, usesOwnKey, uploadedFiles.length);
      return res.json(await extract(uploadedFiles, targetType, readCategories(categories), config, deps.callOcr));
    } catch (error) {
      return sendError(res, error, "Failed to read the document.");
    }
  };
};

const extract = async (
  uploadedFiles: UploadedFile[],
  targetType: unknown,
  categoryNames: string[],
  aiConfig: ReturnType<typeof resolveAiConfig>["config"],
  callOcr: typeof callAiOcr,
): Promise<ExtractTransactionsResponse> => {
  const candidates: ExtractTransactionsResponse["candidates"] = [];
  const errors: ExtractTransactionsResponse["errors"] = [];
  const providerLabel = aiConfig.provider === "gemini" ? "Gemini" : "DeepSeek";
  const canonicalCategories = categoryNames.map((category) => `"${category}"`).join(", ");
  const typeHint = targetType === "income" ? "income" : "expense";
  const receiptModeHint = targetType === "income"
    ? "Each file typically represents one income document (pay stub, invoice). Aggregate line items into one row."
    : "Extract EVERY individual line item as its own separate row — do NOT pre-aggregate or merge any items. Each row gets its own date, merchant (store name, same for all items on same receipt), amount (that line item's price), category (closest match), and notes (item name/description). Distribute tax proportionally across items, or add a separate row labeled 'Tax'. The goal is maximum granularity at extraction time. If a row is a discount, coupon, instant savings, or member savings that applies to the immediately preceding line item (identified by negative amount, 'SAVINGS', 'COUPON', 'REBATE', article/SKU reference, or similar label), do NOT emit it as a separate row. Instead subtract its absolute value from the preceding item's amount (result must be >= 0, floor at 0 if discount exceeds price) and append to that item's notes: ' (disc: -X.XX)' where X.XX is the discount amount. Only emit a row as standalone if it is a general order-level discount not tied to any specific item.";

  for (const file of uploadedFiles) {
    try {
      const mimeType = file?.type || "image/png";
      if (!file?.name || !file.content) {
        errors.push({ file: file?.name || "unknown", error: "File name and content are required." });
        continue;
      }
      if (!ALLOWED_TYPES.test(mimeType)) {
        errors.push({ file: file.name, error: "Only images and PDF files can be read." });
        continue;
      }

      const prompt = [
        "You are a financial document OCR assistant. Extract all transactions from the provided document.",
        "Return ONLY valid JSON with NO markdown formatting, NO code fences, NO explanation.",
        "The JSON must be an array of objects with these fields:",
        "- date (string, YYYY-MM-DD format, empty string if not visible)",
        "- merchant (string, vendor/payee name)",
        "- amount (number, positive value)",
        `- category (string, MUST be one of: ${canonicalCategories}. Pick the closest match.)`,
        "- notes (string, additional context or line-item details)",
        "- pre_tax_amount (number, optional, amount before tax for this row)",
        "- tax_amount (number, optional, tax assigned to this row)",
        "- taxable (boolean, optional, true if this row is taxable)",
        "- receipt_tax_total (number, optional, total tax for entire receipt/document)",
        "- receipt_subtotal (number, optional, subtotal before tax for entire receipt/document)",
        "- confidence (number, 0.0 to 1.0 how confident you are in the extraction)",
        "- warnings (array of strings, any issues like blurry text, missing fields, uncertain values)",
        "",
        `This document is for ${typeHint} tracking.`,
        receiptModeHint,
        "",
        "If the document is a bank or credit card statement with multiple transactions, extract ALL of them.",
        "If the document is unreadable or contains no financial data, return an empty array [].",
        "Date format: YYYY-MM-DD. Amount: positive number. If amount is absolute value (ignore +/- signs).",
      ].join("\n");

      const responseText = await callOcr(aiConfig, file.content, mimeType, prompt);

      let parsed: Array<Record<string, unknown>>;
      try {
        parsed = JSON.parse(responseText.trim().replace(/^```(?:json)?\s*/, "").replace(/\s*```$/, ""));
        if (!Array.isArray(parsed)) throw new Error("Response is not an array");
      } catch {
        errors.push({ file: file.name, error: `Failed to parse ${providerLabel} response as JSON array.` });
        continue;
      }
      if (parsed.length === 0) {
        errors.push({ file: file.name, error: "No transactions found in document." });
        continue;
      }

      for (const item of parsed) {
        candidates.push({
          date: String(item.date || ""),
          merchant: String(item.merchant || ""),
          amount: typeof item.amount === "number" ? item.amount : Number(item.amount) || 0,
          category: String(item.category || ""),
          notes: String(item.notes || ""),
          pre_tax_amount: typeof item.pre_tax_amount === "number" ? item.pre_tax_amount : Number(item.pre_tax_amount) || undefined,
          tax_amount: typeof item.tax_amount === "number" ? item.tax_amount : Number(item.tax_amount) || undefined,
          taxable: typeof item.taxable === "boolean" ? item.taxable : undefined,
          receipt_tax_total: typeof item.receipt_tax_total === "number" ? item.receipt_tax_total : Number(item.receipt_tax_total) || undefined,
          receipt_subtotal: typeof item.receipt_subtotal === "number" ? item.receipt_subtotal : Number(item.receipt_subtotal) || undefined,
          confidence: typeof item.confidence === "number" ? item.confidence : 0.5,
          warnings: Array.isArray(item.warnings) ? item.warnings.map(String) : [],
          source_file: file.name,
        });
      }
    } catch (error) {
      if (!(error instanceof AiClientError)) console.error("OCR failed:", error instanceof Error ? error.message : error);
      errors.push({ file: file?.name || "unknown", error: error instanceof AiClientError ? error.message : "The document could not be read." });
    }
  }

  return {
    candidates,
    errors,
    summary: { filesProcessed: uploadedFiles.length, filesFailed: errors.length, totalCandidates: candidates.length },
  };
};
