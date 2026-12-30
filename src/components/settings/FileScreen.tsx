import React, { useRef, useState } from "react";
import { FileUp, Loader2, Undo2 } from "lucide-react";
import { useFirebase } from "../../contexts/FirebaseContext";
import { loadFile } from "../../sheets/load";
import { buildSampleCsv, buildSampleExcel, download, EXPORT_LISTS } from "../../utils/exportData";
import { ReviewStep } from "./ReviewStep";
import { timeAgo } from "./timeAgo";
import { card, ConfirmDialog, Notice, primaryButton, Screen, secondaryButton } from "./ui";
import { describeImport, newConnection, useImport } from "./useImport";

const HISTORY_KEY = "impex_history_v1";
interface HistoryEntry { id: string; at: string; label: string; message: string }
const readHistory = (): HistoryEntry[] => { try { const saved = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]"); return Array.isArray(saved) ? saved : []; } catch { return []; } };

export const FileScreen: React.FC<{ onBack: () => void; backLabel?: string; onImported?: () => void }> = ({ onBack, backLabel, onImported }) => {
  const { lastImport, undoLastImport } = useFirebase();
  const flow = useImport();
  const input = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [history, setHistory] = useState(readHistory);
  const [confirmUndo, setConfirmUndo] = useState(false);

  const choose = async (file?: File) => {
    if (!file) return;
    setReading(true); setMessage(null);
    try { const workbook = await loadFile(file); await flow.open(workbook, newConnection(workbook, "link"), "csv"); }
    catch (error) { setMessage({ tone: "danger", text: error instanceof Error ? error.message : "This file could not be read." }); }
    finally { setReading(false); if (input.current) input.current.value = ""; }
  };

  if (flow.loaded) {
    const title = flow.loaded.workbook.title;
    return (
      <Screen title="Check before importing" onBack={flow.close} backLabel="Import a file">
        <ReviewStep flow={flow} onChangeSheet={flow.close} onDone={(plan) => {
          const text = describeImport(plan);
          const next = [{ id: crypto.randomUUID(), at: new Date().toISOString(), label: title, message: text }, ...history].slice(0, 25);
          setHistory(next); try { localStorage.setItem(HISTORY_KEY, JSON.stringify(next)); } catch { /* the list is only a reminder */ }
          setMessage({ tone: "success", text: `Done. ${text}` }); onImported?.();
        }} />
      </Screen>
    );
  }

  return (
    <Screen title="Import a file" intro="Excel or CSV, from a bank, another app or your own spreadsheet. You see what was found before anything is saved." onBack={onBack} backLabel={backLabel}>
      <section className={`${card} p-4`}>
        <input ref={input} id="import-file" type="file" accept=".xlsx,.xls,.csv,.tsv" className="sr-only" aria-label="Choose a file" onChange={(event) => void choose(event.target.files?.[0])} />
        <button onClick={() => input.current?.click()} disabled={reading} className={`${primaryButton} w-full text-base`}>{reading ? <Loader2 size={18} className="animate-spin" /> : <FileUp size={18} />} {reading ? "Reading the file…" : "Choose a file"}</button>
      </section>
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      {lastImport && (
        <section className={`${card} flex items-center justify-between gap-3 p-4`}>
          <div className="min-w-0"><p className="truncate text-[15px] font-semibold">Last import, {timeAgo(lastImport.at)}</p><p className="truncate text-[13px] text-fintech-muted">{lastImport.title}</p><p className="text-[13px] text-fintech-muted">{describeImport(lastImport)}</p></div>
          <button onClick={() => setConfirmUndo(true)} className={secondaryButton}><Undo2 size={16} /> Undo</button>
        </section>
      )}
      <details className={`${card} px-4`}>
        <summary className="flex min-h-[52px] cursor-pointer items-center text-[15px] font-semibold">Start from a sample file</summary>
        <div className="space-y-3 pb-4">
          <p className="text-[13px] text-fintech-muted">Fill in a sample and import it here. The Excel file holds all four lists.</p>
          <button onClick={() => void buildSampleExcel().then((blob) => download("vibebudget-sample.xlsx", blob))} className={`${secondaryButton} w-full`}>Excel sample</button>
          <div className="grid gap-2 sm:grid-cols-2">{EXPORT_LISTS.map((list) => <button key={list.id} onClick={() => download(list.file, buildSampleCsv(list.id))} className={secondaryButton}>{list.label} (CSV)</button>)}</div>
        </div>
      </details>
      {history.length > 0 && (
        <details className={`${card} px-4`}>
          <summary className="flex min-h-[52px] cursor-pointer items-center text-[15px] font-semibold">Earlier imports on this device</summary>
          <ul className="space-y-3 pb-4 text-[13px]">{history.map((entry) => <li key={entry.id}><p className="truncate font-medium">{entry.label}, {timeAgo(entry.at)}</p><p className="text-fintech-muted">{entry.message}</p></li>)}</ul>
        </details>
      )}
      {confirmUndo && lastImport && (
        <ConfirmDialog title="Undo the last import?" confirmLabel="Undo import" onCancel={() => setConfirmUndo(false)} onConfirm={async () => { await undoLastImport(); setConfirmUndo(false); setMessage({ tone: "success", text: "The last import was undone." }); }}>
          <p>This takes back the import of “{lastImport.title}”: {describeImport(lastImport)}</p><p>Changes you made since then to those entries are lost. Everything else stays.</p>
        </ConfirmDialog>
      )}
    </Screen>
  );
};
