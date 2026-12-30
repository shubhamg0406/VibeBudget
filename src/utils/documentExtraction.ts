import { apiJson } from "../lib/api";
import type { AiProviderConfig, ExtractTransactionsResponse } from "../types";

const readFileAsBase64 = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      const base64 = result.split(",")[1] || result;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error(`Failed to read file: ${file.name}`));
    reader.readAsDataURL(file);
  });
};

// Vercel refuses request bodies over 4.5 MB, and base64 makes a file a third larger.
const MAX_FILE_BYTES = 3.2 * 1024 * 1024;
const MAX_IMAGE_SIDE = 2000;

/** Phone photos are often larger than the limit. Text stays readable at 2,000 pixels. */
const shrinkImage = async (file: File): Promise<File> => {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
  if (!blob) throw new Error(`Could not read ${file.name}.`);
  return new File([blob], file.name, { type: "image/jpeg" });
};

const prepareFile = async (file: File): Promise<File> => {
  const ready = file.size > MAX_FILE_BYTES && file.type.startsWith("image/") ? await shrinkImage(file) : file;
  if (ready.size > MAX_FILE_BYTES) throw new Error(`${file.name} is larger than 3 MB. Split it or save it at a smaller size.`);
  return ready;
};

/** Sends one file at a time, so that several files together never exceed the request limit. */
export const extractTransactionsFromFiles = async (
  files: File[],
  targetType: "expenses" | "income",
  aiConfig?: AiProviderConfig | null,
  categories: string[] = [],
): Promise<ExtractTransactionsResponse> => {
  const results: ExtractTransactionsResponse[] = [];
  for (const original of files) {
    const file = await prepareFile(original);
    results.push(await apiJson<ExtractTransactionsResponse>("/api/import/extract-transactions", {
      body: {
        files: [{ name: file.name, type: file.type || "application/octet-stream", content: await readFileAsBase64(file) }],
        targetType, aiConfig, categories,
      },
    }));
  }
  const errors = results.flatMap((result) => result.errors);
  const candidates = results.flatMap((result) => result.candidates);
  return { candidates, errors, summary: { filesProcessed: files.length, filesFailed: errors.length, totalCandidates: candidates.length } };
};

export const fileToImportRow = (
  candidate: ExtractTransactionsResponse["candidates"][number]
): unknown[] => [
  candidate.date,
  candidate.merchant,
  candidate.amount,
  candidate.category,
  candidate.notes,
];

export const buildFilePayload = (
  candidates: ExtractTransactionsResponse["candidates"]
): unknown[] =>
  candidates.map((c, index) => ({
    __row: fileToImportRow(c),
    // Include index/category/page/notes to avoid source-id collisions for multi-line receipts.
    __sourceId: `ocr-${c.source_file.replace(/[^a-zA-Z0-9_-]/g, "-")}-${c.date}-${c.merchant}-${c.amount}-${c.category}-${c.page || 0}-${index + 1}`.replace(/[^a-zA-Z0-9_-]/g, "-"),
    __rawDescription: `source_file:${c.source_file} | ${c.notes || ""}`,
    __meta: {
      pre_tax_amount: c.pre_tax_amount,
      tax_amount: c.tax_amount,
      taxable: c.taxable,
      receipt_tax_total: c.receipt_tax_total,
      receipt_subtotal: c.receipt_subtotal,
      source_file: c.source_file,
      page: c.page,
    },
  }));
