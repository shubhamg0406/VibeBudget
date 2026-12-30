import React, { useCallback, useEffect, useRef, useState } from "react";
import { ExternalLink, FolderOpen, Loader2, RefreshCw, Undo2 } from "lucide-react";
import { useFirebase } from "../../contexts/FirebaseContext";
import { Capacitor } from "@capacitor/core";
import { HOSTED_API } from "../../lib/api";
import { isPickerReady } from "../../lib/auth";
import { parseSpreadsheetId, SheetAccessError } from "../../sheets/load";
import type { SheetPlan } from "../../sheets/plan";
import type { SheetConnection } from "../../sheets/types";
import { forgetAfterGoogle, isGoingToGoogle, readAfterGoogle, rememberAfterGoogle, type AfterGoogle } from "../../utils/afterGoogle";
import { openGoogleSheetPicker } from "../../utils/googlePicker";
import { ChangeList } from "./ChangeList";
import { ReviewStep } from "./ReviewStep";
import { timeAgo } from "./timeAgo";
import { card, ConfirmDialog, Notice, primaryButton, Screen, secondaryButton } from "./ui";
import { describeImport, newConnection, useImport } from "./useImport";

type Message = { tone: "success" | "info" | "danger"; text: string; plan?: SheetPlan } | null;

/** Google's file picker only works in a real browser. The Android app reads what was chosen on the website. */
const canPick = isPickerReady && !Capacitor.isNativePlatform();
const chooseOnWebsite = isPickerReady && Capacitor.isNativePlatform();
const websiteAddress = (import.meta.env.VITE_API_BASE_URL || HOSTED_API).replace(/^https?:\/\//, "").replace(/\/+$/, "");

/** The earlier version kept the link of a public sheet only in this browser. */
const olderLink = (): string => { try { return JSON.parse(localStorage.getItem("googleSheetImport_shared") || "{}").sheetUrl || ""; } catch { return ""; } };

export const SheetScreen: React.FC<{ onBack: () => void; backLabel?: string; reviewNow?: boolean; onImported?: () => void }> = ({ onBack, backLabel, reviewNow, onImported }) => {
  const { sheetConnection, lastImport, googleSheetsConnected, googleSheetsAccessToken, preferences, connectGoogleSheets, disconnectGoogleSheets, readSheet, refreshSheet, undoLastImport, disconnectSheet } = useFirebase();
  const flow = useImport();
  const [link, setLink] = useState(olderLink);
  const [working, setWorking] = useState("");
  const [message, setMessage] = useState<Message>(null);
  const [needsGoogle, setNeedsGoogle] = useState<AfterGoogle | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [dialog, setDialog] = useState<"undo" | "disconnect" | null>(null);

  const attempt = useCallback(async (label: string, action: () => Promise<void>, onNoAccess?: AfterGoogle) => {
    setWorking(label); setMessage(null); setNeedsGoogle(null);
    try { await action(); } catch (error) {
      if (isGoingToGoogle(error)) { setMessage({ tone: "info", text: "Opening Google…" }); return; }
      if (error instanceof SheetAccessError && onNoAccess) setNeedsGoogle(onNoAccess);
      setMessage({ tone: "danger", text: error instanceof Error ? error.message : "That did not work. Please try again." });
    } finally { setWorking(""); }
  }, []);

  const readWithGoogle = async (id: string, draft?: SheetConnection) => {
    const workbook = await readSheet(id, "google");
    await flow.open(workbook, draft ? { ...draft, access: "google" } : newConnection(workbook, "google"), "google_sheet");
  };
  /** The sheet that is already connected keeps its answers; any other one starts fresh. */
  const known = (id: string) => (sheetConnection?.spreadsheetId === id ? sheetConnection : undefined);

  const readLink = () => attempt("Reading your sheet…", async () => {
    const id = parseSpreadsheetId(link);
    if (!id) throw new Error("That is not a Google Sheets link. It should start with https://docs.google.com/spreadsheets/");
    let workbook;
    try { workbook = await readSheet(id, "link"); } catch (error) {
      if (!(error instanceof SheetAccessError) || !googleSheetsConnected) throw error;
      await readWithGoogle(id, known(id)); return;
    }
    const connection = known(id);
    await flow.open(workbook, connection ? { ...connection, access: "link" } : newConnection(workbook, "link"), "google_sheet");
  }, { screen: "google-sheet", action: "read", spreadsheetId: parseSpreadsheetId(link) });

  const connect = (next: AfterGoogle) => attempt("Opening Google…", async () => { rememberAfterGoogle(next); await connectGoogleSheets(); });

  const pick = () => attempt("Opening Google Drive…", async () => {
    if (!googleSheetsAccessToken) { rememberAfterGoogle({ screen: "google-sheet", action: "pick" }); await connectGoogleSheets(); return; }
    const picked = await openGoogleSheetPicker(googleSheetsAccessToken, import.meta.env.VITE_GOOGLE_PICKER_API_KEY);
    if (picked) { setWorking("Reading your sheet…"); await readWithGoogle(picked.id, known(picked.id)); }
  }, { screen: "google-sheet", action: "pick" });

  const review = () => attempt("Reading your sheet…", async () => {
    const connection = sheetConnection!;
    await flow.open(await readSheet(connection.spreadsheetId, connection.access), connection, "google_sheet");
  }, { screen: "google-sheet", action: "refresh" });

  const refresh = () => attempt("Refreshing…", async () => {
    const result = await refreshSheet();
    if (result.status === "review") { setWorking("Reading your sheet…"); await flow.open(await readSheet(sheetConnection!.spreadsheetId, sheetConnection!.access), sheetConnection!, "google_sheet"); return; }
    setMessage({ tone: "success", text: describeImport({ ...result, removed: 0 }), plan: result.plan });
  }, { screen: "google-sheet", action: "refresh" });

  // Back from Google, or sent here by the Refresh button under Transactions: carry on where it stopped.
  const resumed = useRef(false);
  useEffect(() => {
    if (resumed.current) return;
    const next = readAfterGoogle();
    if (next?.screen === "google-sheet" && googleSheetsConnected) {
      resumed.current = true; forgetAfterGoogle();
      // The browser may only open Google's picker after a tap, so that one waits for the button.
      if (next.action === "read" && next.spreadsheetId) void attempt("Reading your sheet…", () => readWithGoogle(next.spreadsheetId!, known(next.spreadsheetId!)), { screen: "google-sheet", action: "pick" });
      else if (next.action === "refresh" && sheetConnection) void (sheetConnection.lastRefreshAt ? refresh() : review());
      else setMessage({ tone: "success", text: "Google is connected. Now choose your sheet." });
    } else if (reviewNow && sheetConnection?.lastRefreshAt) { resumed.current = true; void review(); }
  }, [googleSheetsConnected, sheetConnection, reviewNow]);

  if (flow.loaded) {
    return (
      <Screen title={flow.plan?.isFirstImport ? "Check before importing" : "What changed"} onBack={flow.close} backLabel="Google Sheet">
        <ReviewStep flow={flow} onChangeSheet={() => { flow.close(); setChoosing(true); setMessage(null); }}
          onDone={(plan) => { setChoosing(false); setMessage({ tone: "success", text: `Done. ${describeImport(plan)}` }); onImported?.(); }} />
      </Screen>
    );
  }

  const busy = Boolean(working);
  const chooseAnother = () => { setChoosing(true); setMessage(null); };
  const status = <>
    {message && <Notice tone={message.tone}>{message.text}</Notice>}
    {message?.plan && <ChangeList plan={message.plan} base={preferences.baseCurrency} />}
    {needsGoogle && !(needsGoogle.action === "pick" && !canPick) && (
      googleSheetsConnected && canPick && needsGoogle.action !== "refresh"
        ? <button onClick={() => void pick()} disabled={busy} className={`${secondaryButton} w-full`}><FolderOpen size={18} /> Choose from Google Drive</button>
        : <button onClick={() => void connect(needsGoogle)} disabled={busy} className={`${secondaryButton} w-full`}>Connect Google</button>
    )}
    {working && <p role="status" className="flex items-center gap-2 px-1 text-sm text-fintech-muted"><Loader2 size={16} className="animate-spin" /> {working}</p>}
  </>;

  if (sheetConnection && !choosing) {
    return (
      <Screen title="Google Sheet" intro="The app reads your sheet and never changes it." onBack={onBack} backLabel={backLabel}>
        <section className={`${card} space-y-4 p-4`}>
          {sheetConnection.lastRefreshAt ? (
            <div>
              <p className="break-words text-base font-bold">{sheetConnection.title}</p>
              <p className="text-[13px] text-fintech-muted">Refreshed {timeAgo(sheetConnection.lastRefreshAt)}</p>
            </div>
          ) : <>
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0"><p className="text-[13px] text-fintech-muted">Connected sheet</p><p className="break-words text-base font-bold">{sheetConnection.title}</p></div>
              <button onClick={chooseAnother} disabled={busy} className={`${secondaryButton} shrink-0 px-3`}>Use a different sheet</button>
            </div>
            <Notice>Is this still the sheet you use? Then check once what the app finds in it. After that, one tap refreshes it.</Notice>
          </>}
          <button onClick={() => void (sheetConnection.lastRefreshAt ? refresh() : review())} disabled={busy} className={`${primaryButton} w-full text-base`}>
            <RefreshCw size={18} className={busy ? "animate-spin" : ""} /> {sheetConnection.lastRefreshAt ? "Refresh" : "Check my sheet"}
          </button>
          <a href={sheetConnection.url} target="_blank" rel="noreferrer" className="flex min-h-11 items-center justify-center gap-2 text-sm font-semibold text-fintech-accent">Open the sheet <ExternalLink size={15} /></a>
        </section>
        {status}
        {lastImport && (
          <section className={`${card} flex items-center justify-between gap-3 p-4`}>
            <div className="min-w-0"><p className="text-[15px] font-semibold">Last import, {timeAgo(lastImport.at)}</p><p className="text-[13px] text-fintech-muted">{describeImport(lastImport)}</p></div>
            <button onClick={() => setDialog("undo")} disabled={busy} className={secondaryButton}><Undo2 size={16} /> Undo</button>
          </section>
        )}
        <div className={`${card} divide-y divide-[var(--app-border)] overflow-hidden`}>
          {sheetConnection.lastRefreshAt && <button onClick={() => void review()} disabled={busy} className="min-h-[52px] w-full px-4 text-left text-[15px] font-semibold hover:bg-[var(--app-ghost)]">Change what is imported</button>}
          {sheetConnection.lastRefreshAt && <button onClick={chooseAnother} disabled={busy} className="min-h-[52px] w-full px-4 text-left text-[15px] font-semibold hover:bg-[var(--app-ghost)]">Use a different sheet</button>}
          <button onClick={() => setDialog("disconnect")} disabled={busy} className="min-h-[52px] w-full px-4 text-left text-[15px] font-semibold text-fintech-danger hover:bg-[var(--app-ghost)]">Disconnect this sheet</button>
        </div>
        {dialog === "undo" && lastImport && (
          <ConfirmDialog title="Undo the last import?" confirmLabel="Undo import" onCancel={() => setDialog(null)} onConfirm={async () => { await undoLastImport(); setDialog(null); setMessage({ tone: "success", text: "The last import was undone." }); }}>
            <p>This takes back the import of “{lastImport.title}”: {describeImport(lastImport)}</p>
            <p>Changes you made since then to those entries are lost. Everything else stays.</p>
          </ConfirmDialog>
        )}
        {dialog === "disconnect" && (
          <ConfirmDialog title="Disconnect this sheet?" confirmLabel="Disconnect" onCancel={() => setDialog(null)} onConfirm={async () => { await disconnectSheet(); setDialog(null); setMessage({ tone: "success", text: "The sheet is disconnected." }); }}>
            <p>The app stops reading “{sheetConnection.title}”. Entries that were imported stay in the app, and your sheet is not changed.</p>
            <p>The last import can no longer be undone after this.</p>
          </ConfirmDialog>
        )}
      </Screen>
    );
  }

  return (
    <Screen title="Google Sheet" intro="Bring in your expenses, income, categories and targets. Any layout works, and your sheet is never changed." onBack={choosing ? () => setChoosing(false) : onBack} backLabel={choosing ? "Google Sheet" : backLabel}>
      {canPick && (
        <section className={`${card} space-y-3 p-4`}>
          <h3 className="text-[15px] font-bold">Choose your sheet</h3>
          <p className="text-[13px] text-fintech-muted">Your sheet stays private. The app can only open the one you choose.</p>
          <button onClick={() => void pick()} disabled={busy} className={`${primaryButton} w-full text-base`}><FolderOpen size={18} /> Choose from Google Drive</button>
        </section>
      )}
      {chooseOnWebsite && (
        <section className={`${card} space-y-2 p-4`}>
          <h3 className="text-[15px] font-bold">Choose your sheet on the website once</h3>
          <p className="text-[13px] leading-relaxed text-fintech-muted">Google's file list does not open inside this app. Go to <strong className="text-[var(--app-text)]">{websiteAddress}</strong> in a browser, sign in with the same account and choose your sheet there. It stays private. After that you can refresh it here.</p>
        </section>
      )}
      {!isPickerReady && !googleSheetsConnected && !needsGoogle && (
        <section className={`${card} space-y-3 p-4`}>
          <h3 className="text-[15px] font-bold">Connect Google</h3>
          <p className="text-[13px] text-fintech-muted">Your sheet stays private, and the app only reads it. Then paste its link below.</p>
          <button onClick={() => void connect({ screen: "google-sheet" })} disabled={busy} className={`${primaryButton} w-full text-base`}>Connect Google</button>
        </section>
      )}
      {status}
      <form className={`${card} space-y-3 p-4`} onSubmit={(event) => { event.preventDefault(); void readLink(); }}>
        <label className="block space-y-1.5"><span className="text-[15px] font-bold">{!isPickerReady && googleSheetsConnected ? "Paste the link to your sheet" : "Or paste the link of a shared sheet"}</span>
          <input type="text" inputMode="url" autoComplete="off" value={link} onChange={(event) => setLink(event.target.value)} placeholder="https://docs.google.com/spreadsheets/…" className="w-full text-base" />
        </label>
        <p className="text-[13px] text-fintech-muted">{!isPickerReady && googleSheetsConnected ? "Google is connected, so your sheet can stay private." : "Only for a sheet that is already shared by link. Anyone who has that link can read the whole sheet, so keep a private budget private."}</p>
        <button type="submit" disabled={busy || !link.trim()} className={`${secondaryButton} w-full text-base`}>Read this sheet</button>
      </form>
      {googleSheetsConnected && <button onClick={() => { disconnectGoogleSheets(); setMessage({ tone: "info", text: "Google is disconnected on this device." }); }} disabled={busy} className="px-1 text-sm font-semibold text-fintech-accent">Disconnect Google on this device</button>}
    </Screen>
  );
};
