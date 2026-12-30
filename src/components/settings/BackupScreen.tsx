import React, { useEffect, useRef, useState } from "react";
import { Download, Upload } from "lucide-react";
import { useFirebase } from "../../contexts/FirebaseContext";
import type { SheetState } from "../../sheets/types";
import type { ImportBatch, Preferences } from "../../types";
import { portableState } from "../../sheets/plan";
import { forgetAfterGoogle, isGoingToGoogle, readAfterGoogle, rememberAfterGoogle } from "../../utils/afterGoogle";
import { datedName, download, lastBackupAt, rememberBackup } from "../../utils/exportData";
import { timeAgo } from "./timeAgo";
import { card, ConfirmDialog, Notice, primaryButton, Screen, secondaryButton } from "./ui";

interface BackupFile { preferences?: Preferences; baseCurrency?: string; expenseCategories?: unknown[]; incomeCategories?: unknown[]; transactions?: unknown[]; income?: unknown[]; googleSheetsConfig?: SheetState | null }
interface Opened { name: string; raw: string; content: BackupFile; counts: string; batch: ImportBatch }

const size = (list?: unknown[]) => (Array.isArray(list) ? list.length : 0);
const summary = (data: BackupFile) => `${size(data.transactions).toLocaleString("en")} expenses, ${size(data.income).toLocaleString("en")} income entries and ${size(data.expenseCategories) + size(data.incomeCategories)} categories`;

/** Downloads everything the app holds. Bank keys and Google sign-ins are never part of it. */
export const useFullBackup = () => {
  const { preferences, expenseCategories, incomeCategories, transactions, income, googleSheetsConfig, driveConnection, plaidConnection, tellerConnection } = useFirebase();
  return () => {
    const content = { exportedAt: new Date().toISOString(), baseCurrency: preferences.baseCurrency, preferences, expenseCategories, incomeCategories, transactions, income, googleSheetsConfig: portableState(googleSheetsConfig), driveConnection, plaidConnection, tellerConnection };
    download(datedName("backup", "json"), new Blob([JSON.stringify(content, null, 2)], { type: "application/json" }));
    rememberBackup();
  };
};

export const BackupScreen: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const app = useFirebase();
  const { transactions, income, expenseCategories, incomeCategories, driveConnection, driveConnected, driveSyncError, backingUp, isSyncing, lastSynced, googleSheetsConnected } = app;
  const saveBackup = useFullBackup();
  const input = useRef<HTMLInputElement>(null);
  const [savedAt, setSavedAt] = useState(lastBackupAt);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [mode, setMode] = useState<"add" | "replace">("add");
  const [dialog, setDialog] = useState<"file" | "drive" | "disconnect" | null>(null);
  const [drivePreview, setDrivePreview] = useState("");
  const [folder, setFolder] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "info" | "danger"; text: string } | null>(null);
  const now = summary({ transactions, income, expenseCategories, incomeCategories });

  const attempt = async (action: () => Promise<string | void>) => {
    setBusy(true); setMessage(null);
    try { const text = await action(); if (text) setMessage({ tone: "success", text }); }
    catch (error) { setMessage(isGoingToGoogle(error) ? { tone: "info", text: "Opening Google…" } : { tone: "danger", text: error instanceof Error ? error.message : "That did not work. Please try again." }); }
    finally { setBusy(false); }
  };

  useEffect(() => {
    if (readAfterGoogle()?.screen !== "backup" || !googleSheetsConnected) return;
    forgetAfterGoogle(); setMessage({ tone: "success", text: driveConnected ? "Google is connected again." : "Google is connected. Tap “Turn on Drive backup” to finish." });
  }, [googleSheetsConnected]);

  const openFile = (file?: File) => attempt(async () => {
    setOpened(null); if (!file) return;
    const raw = await file.text(); let content: BackupFile;
    try { content = JSON.parse(raw) as BackupFile; } catch { throw new Error("This is not a VibeBudget backup. For Excel or CSV, use “Import a file”."); }
    if (!content || typeof content !== "object" || size(content.transactions) + size(content.income) + size(content.expenseCategories) + size(content.incomeCategories) === 0) throw new Error("This file holds no entries or categories.");
    setOpened({ name: file.name, raw, content, counts: summary(content), batch: app.previewImport("manual_backup", raw, {}) }); setMode("add");
    if (input.current) input.current.value = "";
  });

  const restore = async () => {
    const { content, raw } = opened!;
    if (mode === "replace") for (const type of ["expenses", "income", "deleteExpenseCategories", "deleteIncomeCategories"]) await app.wipeData(type);
    const result = await app.commitImport(app.previewImport("manual_backup", raw, {}), { includeDuplicates: false });
    if (content.preferences || content.baseCurrency) await app.updatePreferences({ ...content.preferences, ...(content.baseCurrency ? { baseCurrency: content.baseCurrency } : {}) });
    // Keep the sheet that is connected now; only an empty place is filled from the backup.
    if (content.googleSheetsConfig && !app.sheetConnection) await app.restoreSheetConnection(content.googleSheetsConfig);
    setOpened(null); setDialog(null);
    setMessage({ tone: "success", text: `Restored ${result.imported.toLocaleString("en")} entries.${result.skipped - result.invalid > 0 ? ` ${(result.skipped - result.invalid).toLocaleString("en")} were already here.` : ""}${result.invalid ? ` ${result.invalid} could not be read.` : ""}` });
  };

  return (
    <Screen title="Backup and restore" intro="A backup holds everything: entries, categories, targets and settings." onBack={onBack}>
      <section className={`${card} space-y-3 p-4`}>
        <div><h3 className="text-[15px] font-bold">Backup file</h3><p className="text-[13px] text-fintech-muted">{savedAt ? `Last saved on this device ${timeAgo(savedAt)}` : "Not saved on this device yet"}</p></div>
        <button onClick={() => { saveBackup(); setSavedAt(lastBackupAt()); setMessage({ tone: "success", text: "Backup saved. Look in your downloads and keep the file private." }); }} disabled={busy} className={`${primaryButton} w-full text-base`}><Download size={18} /> Save a backup</button>
        <input ref={input} type="file" accept=".json,application/json" aria-label="Choose a backup file" className="sr-only" onChange={(event) => void openFile(event.target.files?.[0])} />
        <button onClick={() => input.current?.click()} disabled={busy} className={`${secondaryButton} w-full`}><Upload size={18} /> Restore from a file</button>
      </section>
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      {opened && (
        <section className={`${card} space-y-3 p-4`}>
          <div><p className="truncate text-[15px] font-bold">{opened.name}</p><p className="text-[13px] text-fintech-muted">{opened.counts}</p></div>
          {opened.batch.summary.invalid > 0 && <Notice tone="warning">{opened.batch.summary.invalid} rows cannot be read and will be left out.</Notice>}
          <fieldset><legend className="sr-only">How to restore</legend>
            {([["add", "Add what is missing (recommended)", "Nothing in the app is removed."], ["replace", "Replace everything", "Removes what is in the app now, then loads the backup."]] as const).map(([value, title, text]) => (
              <label key={value} className="flex min-h-14 cursor-pointer items-center gap-3 text-sm">
                <input type="radio" name="restore-mode" checked={mode === value} onChange={() => setMode(value)} className="h-5 min-h-0 w-5 accent-[var(--color-fintech-accent)]" />
                <span><span className="block font-semibold">{title}</span><span className="text-[13px] text-fintech-muted">{text}</span></span>
              </label>
            ))}
          </fieldset>
          <button onClick={() => (mode === "replace" ? setDialog("file") : void attempt(restore))} disabled={busy} className={`${primaryButton} w-full`}>{busy ? "Restoring…" : "Restore"}</button>
        </section>
      )}

      <section className={`${card} space-y-3 p-4`}>
        <div><h3 className="text-[15px] font-bold">Google Drive backup</h3>
          <p className="text-[13px] text-fintech-muted">{driveConnected ? `On. Saved to “${driveConnection?.folderName || "VibeBudget"}” ${driveConnection?.lastMirrorAt ? timeAgo(driveConnection.lastMirrorAt) : "soon"}.` : "Off. When on, a copy is saved to a VibeBudget folder in your Drive after each change."}</p>
          {driveConnected && driveConnection?.lastRestoreAt && <p className="text-[13px] text-fintech-muted">Restored {timeAgo(driveConnection.lastRestoreAt)}.</p>}
          {driveConnected && lastSynced && !driveConnection?.lastMirrorAt && <p className="text-[13px] text-fintech-muted">Last synced {timeAgo(lastSynced.toISOString())}.</p>}
        </div>
        {(driveSyncError || driveConnection?.lastError) && <Notice tone="warning">The last Drive backup did not work: {driveSyncError || driveConnection?.lastError}</Notice>}
        {driveConnected && !googleSheetsConnected && <Notice tone="warning">Backups are paused because your Google connection has expired. “Back up now” connects it again.</Notice>}
        {driveConnected ? <>
          <button onClick={() => { rememberAfterGoogle({ screen: "backup" }); void attempt(async () => { await app.backupToDrive(); forgetAfterGoogle(); return "Saved to Google Drive."; }); }} disabled={busy || backingUp || isSyncing} className={`${secondaryButton} w-full`}>{backingUp ? "Saving…" : "Back up now"}</button>
          <button onClick={() => void attempt(async () => {
            const batch = await app.previewBudgetFromDrive(); const kind = (name: string) => batch.records.filter((record) => record.kind === name).length.toLocaleString("en");
            setDrivePreview(`${kind("expense")} expenses and ${kind("income")} income entries`); setDialog("drive");
          })} disabled={busy || isSyncing || !googleSheetsConnected} className={`${secondaryButton} w-full`}>{isSyncing ? "Restoring…" : "Restore from Drive"}</button>
          <button onClick={() => setDialog("disconnect")} disabled={busy} className="min-h-11 w-full text-sm font-semibold text-fintech-danger">Turn off Drive backup</button>
        </> : <>
          <button onClick={() => { rememberAfterGoogle({ screen: "backup" }); void attempt(async () => { await app.connectDriveFolder(folder.trim() || undefined); forgetAfterGoogle(); return "Drive backup is on."; }); }} disabled={busy || isSyncing} className={`${secondaryButton} w-full`}>Turn on Drive backup</button>
          <details><summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">Use a folder you already have</summary>
            <label className="block text-[13px] text-fintech-muted">Link to a folder this app made earlier<input value={folder} onChange={(event) => setFolder(event.target.value)} className="mt-1 w-full text-base" /></label></details>
        </>}
      </section>

      {dialog === "file" && opened && (
        <ConfirmDialog title="Replace everything?" confirmLabel="Replace everything" busyLabel="Restoring…" typeToConfirm="REPLACE" onCancel={() => setDialog(null)} onConfirm={restore}>
          <p><strong>You lose what is in the app now:</strong> {now}.</p><p><strong>You get what is in the backup:</strong> {opened.counts}.</p><p>Save a backup of the current data first if you might need it.</p>
        </ConfirmDialog>
      )}
      {dialog === "drive" && (
        <ConfirmDialog title="Restore from Google Drive?" confirmLabel="Replace with the Drive copy" busyLabel="Restoring…" typeToConfirm="REPLACE" onCancel={() => setDialog(null)} onConfirm={async () => { await app.loadBudgetFromDrive(); setDialog(null); setMessage({ tone: "success", text: "Restored from Google Drive." }); }}>
          <p><strong>You lose what is in the app now:</strong> {now}. Entries that are not in the Drive copy are removed.</p><p><strong>You get the Drive copy:</strong> {drivePreview}.</p>
        </ConfirmDialog>
      )}
      {dialog === "disconnect" && (
        <ConfirmDialog title="Turn off Drive backup?" confirmLabel="Turn off" onCancel={() => setDialog(null)} onConfirm={() => { app.disconnectDriveFolder(); setDialog(null); setMessage({ tone: "success", text: "Drive backup is off." }); }}>
          <p>New changes are no longer copied to Google Drive. The copy that is already there stays.</p>
        </ConfirmDialog>
      )}
    </Screen>
  );
};
