import React, { useId, useMemo, useState } from "react";
import { ScanLine, Upload, X } from "lucide-react";
import { useFirebase } from "../contexts/FirebaseContext";
import { apiJson } from "../lib/api";
import type { ExpenseCategory, ExtractTransactionsResponse, ImportRecord, IncomeCategory } from "../types";
import { categoryKey } from "../utils/categoryKinds";
import { buildFilePayload, extractTransactionsFromFiles } from "../utils/documentExtraction";
import { formatMoney } from "../utils/money";
import { FALLBACK_CATEGORY } from "../utils/startingCategories";
import { evaluateAmount } from "./entries/amount";
import { dangerButton, Dialog, field, primaryButton, quietButton } from "./entries/Dialog";
import { plain } from "./entries/rows";
import { plural } from "./money/parts";

interface BulkAddModalProps { expenseCategories: ExpenseCategory[]; incomeCategories: IncomeCategory[]; onClose: () => void; onRefresh: () => void }
/** What the reader says about a line besides its amount. */
interface LineDetails { pre_tax_amount?: number; tax_amount?: number; receipt_tax_total?: number; receipt_subtotal?: number }
interface Line { id: string; isUsed: boolean; name: string; date: string; category: string; beforeTax: string; taxPercent: string; notes: string; isKnown: boolean; warnings: string[]; file: string; details: LineDetails }

const cents = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const label = "mb-1 block text-sm text-fintech-muted";
const MANY = 10;

const lineOf = (record: ImportRecord): Line => {
  const details = (record.raw_payload as { __meta?: LineDetails } | undefined)?.__meta || {}; const total = record.amount ?? 0;
  const beforeTax = cents(details.pre_tax_amount ?? total); const tax = details.tax_amount ?? Math.max(0, total - beforeTax);
  return {
    id: record.id, isUsed: record.status !== "duplicate" && record.status !== "invalid", isKnown: record.status === "duplicate",
    name: record.merchant || "", date: record.date || "", category: record.category || "", notes: record.notes || "", details,
    beforeTax: beforeTax ? String(beforeTax) : "", taxPercent: beforeTax > 0 && tax > 0 ? String(cents((tax / beforeTax) * 100)) : "",
    warnings: record.warnings, file: record.raw_description?.startsWith("source_file:") ? record.raw_description.split("|")[0].replace("source_file:", "").trim() : "",
  };
};
const amountOf = (line: Line) => {
  const before = evaluateAmount(line.beforeTax); const percent = line.taxPercent.trim() ? evaluateAmount(line.taxPercent) : 0;
  return before === null || percent === null ? null : cents(before + cents((before * Math.max(0, percent)) / 100));
};
const missingIn = (line: Line) => [!line.name.trim() && "a name", !/^\d{4}-\d{2}-\d{2}$/.test(line.date) && "a date", !((amountOf(line) ?? 0) > 0) && "an amount"].filter(Boolean).join(" and ");

/** The list of earlier imports under Settings, on this device. */
const remember = (files: number, imported: number, scope: string) => {
  try {
    const earlier = JSON.parse(localStorage.getItem("impex_history_v1") || "[]");
    const entry = { id: crypto.randomUUID(), at: new Date().toISOString(), actionType: "import_document_ocr", label: `Receipt scan, ${plural(files, "file")}`, status: "Completed", message: `${plural(imported, "line")} added.`, scope, imported, skipped: 0, invalid: 0 };
    localStorage.setItem("impex_history_v1", JSON.stringify([entry, ...earlier].slice(0, 25)));
  } catch { /* The entries are saved; only the note about it is missing. */ }
};

/** Reads receipts and bills, shows what was found, and adds it only after a look. */
export const BulkAddModal: React.FC<BulkAddModalProps> = ({ expenseCategories, incomeCategories, onClose, onRefresh }) => {
  const { previewImport, aiConfig, refreshTransactionsNow, addIncome, preferences } = useFirebase();
  const [files, setFiles] = useState<File[]>([]); const [type, setType] = useState<"expenses" | "income">("expenses");
  const [result, setResult] = useState<ExtractTransactionsResponse | null>(null); const [lines, setLines] = useState<Line[]>([]);
  const [busy, setBusy] = useState<"reading" | "saving" | null>(null); const [problem, setProblem] = useState(""); const [isLeaving, setIsLeaving] = useState(false);
  const [search, setSearch] = useState(""); const [only, setOnly] = useState<"all" | "used" | "check" | "known">("all");
  const id = useId(); const currency = preferences?.baseCurrency || "CAD";

  const known = type === "income" ? incomeCategories : expenseCategories;
  const names = useMemo(() => [...new Set(known.map((item) => item.name.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [known]);
  const used = lines.filter((line) => line.isUsed); const ready = used.filter((line) => !missingIn(line));
  const total = cents(ready.reduce((sum, line) => sum + (amountOf(line) || 0), 0));
  // Every line of a receipt repeats the receipt's own totals, so each receipt counts once.
  const receipts = new Map(lines.map((line) => [`${line.file}|${line.details.receipt_subtotal}|${line.details.receipt_tax_total}`, line.details]));
  const printed = cents([...receipts.values()].reduce((sum, item) => sum + (item.receipt_subtotal || 0) + (item.receipt_tax_total || 0), 0));
  const visible = lines.filter((line) => (!search.trim() || plain(`${line.name} ${line.category} ${line.notes} ${line.file}`).includes(plain(search.trim())))
    && (only === "all" || (only === "used" && line.isUsed) || (only === "check" && (line.warnings.length > 0 || missingIn(line))) || (only === "known" && line.isKnown)));

  const change = (lineId: string, part: Partial<Line>) => setLines((current) => current.map((line) => (line.id === lineId ? { ...line, ...part } : line)));
  const startOver = () => { setResult(null); setLines([]); setProblem(""); setSearch(""); setOnly("all"); };
  const close = () => { if (busy === "saving") return; if (lines.length > 0) setIsLeaving(true); else onClose(); };

  const read = async () => {
    setBusy("reading"); startOver();
    try {
      const next = await extractTransactionsFromFiles(files, type, aiConfig, known.map((item) => item.name));
      setResult(next);
      if (next.candidates.length > 0) setLines(previewImport("document_ocr", buildFilePayload(next.candidates), { type }).records.map(lineOf));
      else setProblem("No amounts were found. Try a sharper photo, or add the entry by hand.");
    } catch (error) { setProblem(error instanceof Error ? error.message : "The file could not be read. Try again."); } finally { setBusy(null); }
  };

  const save = async (mode: "individual" | "category") => {
    setBusy("saving"); setProblem(""); const added = new Set<string>();
    try {
      if (type === "income") for (const line of ready) {
        await addIncome({ date: line.date, source: line.name.trim(), amount: amountOf(line)!, currency, category_id: incomeCategories.find((item) => categoryKey(item.name) === categoryKey(line.category))?.id || "", category: line.category || FALLBACK_CATEGORY.income, notes: line.notes, import_source: "document_ocr" });
        added.add(line.id);
      } else {
        await apiJson("/api/import/commit-ocr", { body: { mode, rows: ready.map((line) => ({ date: line.date, merchant: line.name.trim(), category: line.category || FALLBACK_CATEGORY.expense, notes: line.notes, amount: amountOf(line) })) } });
        await refreshTransactionsNow().catch((error) => console.error("Saved, but the list could not be refreshed", error));
      }
      remember(files.length, ready.length, type);
      onRefresh();
    } catch (error) {
      // What is already saved must not be added again by the next try.
      setLines((current) => current.filter((line) => !added.has(line.id)));
      setProblem(`${added.size > 0 ? `${plural(added.size, "entry", "entries")} added, the rest not. ` : "Not saved. "}${error instanceof Error ? error.message : "Try again."}`); setBusy(null);
    }
  };

  return (
    <Dialog title="Scan a receipt" onClose={close} size={lines.length > 0 ? "large" : "small"}>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 pb-5">
        {lines.length === 0 && (
          <>
            <p className="text-[15px] text-fintech-muted">Take a photo or choose pictures and PDFs. You check everything before it is added.</p>
            <div><label htmlFor={`${id}-type`} className={label}>Add as</label>
              <select id={`${id}-type`} value={type} disabled={busy !== null} onChange={(event) => setType(event.target.value as "expenses" | "income")} className={field}><option value="expenses">Expenses</option><option value="income">Income</option></select></div>
            <label className={`${quietButton} flex cursor-pointer items-center justify-center gap-2 focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-fintech-accent`}>
              <Upload aria-hidden size={17} />{files.length > 0 ? "Add more files" : "Take a photo or choose files"}
              <input type="file" multiple accept="image/*,.pdf" className="sr-only" disabled={busy !== null} onChange={(event) => { setFiles((current) => [...current, ...Array.from(event.target.files || [])]); setProblem(""); event.target.value = ""; }} />
            </label>
            {files.length > 0 && (
              <ul className="overflow-hidden rounded-xl border border-[var(--app-border)]">
                {files.map((file, index) => (
                  <li key={`${file.name}-${index}`} className="flex min-h-12 items-center justify-between gap-2 border-t border-[var(--app-border)] pl-3.5 text-[15px] first:border-t-0">
                    <span className="min-w-0 truncate">{file.name}</span>
                    <button type="button" disabled={busy !== null} aria-label={`Remove ${file.name}`} onClick={() => setFiles((current) => current.filter((_, position) => position !== index))} className="flex h-11 w-11 shrink-0 items-center justify-center text-fintech-muted"><X size={17} /></button>
                  </li>
                ))}
              </ul>
            )}
            {files.length > 0 && <button type="button" disabled={busy !== null} onClick={() => void read()} className={`${primaryButton} flex w-full items-center justify-center gap-2`}><ScanLine aria-hidden size={18} />{busy === "reading" ? "Reading…" : `Read ${plural(files.length, "file")}`}</button>}
          </>
        )}
        <p role="status" className="sr-only">{busy === "reading" ? "Reading the files" : lines.length > 0 ? `${plural(lines.length, "line")} found` : ""}</p>
        {problem && <p role="alert" className="text-sm font-semibold text-fintech-danger">{problem}</p>}
        {result && result.errors.length > 0 && <ul className="space-y-1 text-sm text-fintech-danger">{result.errors.map((item, index) => <li key={index}><b>{item.file}</b>: {item.error}</li>)}</ul>}

        {lines.length > MANY && (
          <div className="grid gap-3 sm:grid-cols-2">
            <input type="search" aria-label="Search these lines" placeholder="Search these lines" value={search} onChange={(event) => setSearch(event.target.value)} className={field} />
            <select aria-label="Show" value={only} onChange={(event) => setOnly(event.target.value as typeof only)} className={field}><option value="all">All lines</option><option value="used">Ticked</option><option value="check">Need a look</option><option value="known">Already in your entries</option></select>
          </div>
        )}
        {lines.length > 0 && (
          <ul className="overflow-hidden rounded-xl border border-[var(--app-border)]">
            {visible.map((line) => <LineRow key={line.id} line={line} names={names} currency={currency} showFile={files.length > 1} onChange={(part) => change(line.id, part)} />)}
            {visible.length === 0 && <li className="px-4 py-6 text-center text-[15px] text-fintech-muted">No line matches.</li>}
          </ul>
        )}
      </div>

      {lines.length > 0 && (
        <div className="shrink-0 border-t border-[var(--app-border)] px-5 pb-4 pt-3">
          {isLeaving ? (
            <div role="group" aria-label="Close without adding" className="flex flex-wrap items-center gap-3">
              <p className="w-full text-[15px]">Nothing is added yet. Close and lose these lines?</p>
              <button type="button" autoFocus onClick={() => setIsLeaving(false)} className={`${primaryButton} flex-1`}>Keep checking</button><button type="button" onClick={onClose} className={dangerButton}>Close</button>
            </div>
          ) : (
            <>
              <p className="mb-3 text-[15px] tabular-nums"><b>{formatMoney(total, currency)}</b> from {plural(ready.length, "line")}{printed > 0 && `. The receipt says ${formatMoney(printed, currency)}${cents(total - printed) === 0 ? ", the same" : `, ${formatMoney(Math.abs(cents(total - printed)), currency)} ${total > printed ? "less" : "more"}`}`}.{used.length > ready.length && ` ${plural(used.length - ready.length, "ticked line misses", "ticked lines miss")} something.`}</p>
              <div className="flex flex-col gap-2 sm:flex-row-reverse">
                <button type="button" disabled={busy !== null || ready.length === 0 || ready.length < used.length} onClick={() => void save("individual")} className={`${primaryButton} flex-1`}>{busy === "saving" ? "Adding…" : `Add ${plural(ready.length, "entry", "entries")}`}</button>
                {type === "expenses" && ready.length > 1 && <button type="button" disabled={busy !== null || ready.length < used.length} onClick={() => void save("category")} className={quietButton}>Add one per category</button>}
                <button type="button" disabled={busy !== null} onClick={startOver} className={quietButton}>Back</button>
              </div>
            </>
          )}
        </div>
      )}
    </Dialog>
  );
};

const LineRow: React.FC<{ line: Line; names: string[]; currency: string; showFile: boolean; onChange: (part: Partial<Line>) => void }> = ({ line, names, currency, showFile, onChange }) => {
  const id = useId(); const amount = amountOf(line); const missing = missingIn(line); const name = line.name || "Line without a name";
  const [startsOpen] = useState(Boolean(missing));
  const options = line.category && !names.includes(line.category) ? [line.category, ...names] : names;
  return (
    <li className="space-y-2 border-t border-[var(--app-border)] px-4 py-3 first:border-t-0">
      <div className="flex items-center gap-3">
        <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3">
          <input type="checkbox" checked={line.isUsed} onChange={(event) => onChange({ isUsed: event.target.checked })} className="h-5 !min-h-5 w-5 shrink-0 accent-[var(--color-fintech-accent)]" />
          <span className="min-w-0"><span className="block truncate text-base font-medium">{name}</span>{(line.notes || (showFile && line.file)) && <span className="block truncate text-sm text-fintech-muted">{[line.notes, showFile && line.file].filter(Boolean).join(" · ")}</span>}</span>
        </label>
        <span className="shrink-0 text-base font-semibold tabular-nums">{amount === null ? "?" : formatMoney(amount, currency)}</span>
      </div>
      {line.isKnown && <p className="text-sm text-fintech-muted">Already in your entries. Tick it to add it again.</p>}
      {line.isUsed && missing && <p className="text-sm font-semibold text-fintech-danger">Needs {missing}. Open the details.</p>}
      {line.warnings.length > 0 && <p className="text-sm text-fintech-warning">{line.warnings.join(" ")}</p>}
      <select aria-label={`Category of ${name}`} value={line.category} onChange={(event) => onChange({ category: event.target.value, warnings: line.warnings.filter((text) => !/category/i.test(text)) })} className={field}><option value="">No category</option>{options.map((item) => <option key={item} value={item}>{item}</option>)}</select>
      <details open={startsOpen || undefined}>
        <summary className="flex min-h-11 cursor-pointer items-center text-[15px] font-semibold text-fintech-accent">Details</summary>
        <div className="grid grid-cols-2 gap-3 pb-1 sm:grid-cols-4">
          <div className="col-span-2"><label htmlFor={`${id}-name`} className={label}>Name</label><input id={`${id}-name`} value={line.name} onChange={(event) => onChange({ name: event.target.value })} className={field} /></div>
          <div className="col-span-2 min-w-0"><label htmlFor={`${id}-date`} className={label}>Date</label><input id={`${id}-date`} type="date" value={line.date} onChange={(event) => onChange({ date: event.target.value })} className={`${field} min-w-0 appearance-none`} /></div>
          <div><label htmlFor={`${id}-before`} className={label}>Before tax</label><input id={`${id}-before`} inputMode="decimal" value={line.beforeTax} onChange={(event) => onChange({ beforeTax: event.target.value })} className={field} /></div>
          <div><label htmlFor={`${id}-tax`} className={label}>Tax %</label><input id={`${id}-tax`} inputMode="decimal" value={line.taxPercent} placeholder="0" onChange={(event) => onChange({ taxPercent: event.target.value })} className={field} /></div>
          <div className="col-span-2"><label htmlFor={`${id}-notes`} className={label}>Notes</label><input id={`${id}-notes`} value={line.notes} onChange={(event) => onChange({ notes: event.target.value })} className={field} /></div>
        </div>
      </details>
    </li>
  );
};
