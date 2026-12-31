import React, { useState } from "react";
import { RefreshCw } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useFirebase } from "../../contexts/FirebaseContext";
import { SheetAccessError } from "../../sheets/load";
import { isGoingToGoogle, rememberAfterGoogle } from "../../utils/afterGoogle";
import { timeAgo } from "../settings/timeAgo";
import { describeImport } from "../settings/useImport";

/** Brings in new rows of the connected Google Sheet. Not there without a sheet. */
export const SheetRefresh: React.FC = () => {
  const { sheetConnection, googleSheetsConnected, connectGoogleSheets, refreshSheet } = useFirebase();
  const navigate = useNavigate(); const [busy, setBusy] = useState(false); const [message, setMessage] = useState<{ text: string; isProblem?: boolean } | null>(null);
  if (!sheetConnection) return null;

  const refresh = async () => {
    if (busy) return;
    // Before the first check, the person first sees which sheet it is.
    if (!sheetConnection.lastRefreshAt) { navigate("/settings/google-sheet"); return; }
    setMessage(null); setBusy(true);
    try {
      if (sheetConnection.access !== "link" && !googleSheetsConnected) {
        rememberAfterGoogle({ screen: "google-sheet", action: "refresh" });
        await connectGoogleSheets(); return;
      }
      const result = await refreshSheet();
      if (result.status === "done") { setMessage({ text: describeImport({ ...result, removed: 0 }) }); return; }
      // Something needs a look first: removed rows or a missing tab.
      navigate("/settings/google-sheet?review");
    } catch (error) {
      if (error instanceof SheetAccessError) { navigate("/settings/google-sheet?review"); return; }
      setMessage(isGoingToGoogle(error) ? { text: "Opening Google…" } : { text: error instanceof Error ? error.message : "The sheet could not be refreshed. Please try again.", isProblem: true });
    } finally { setBusy(false); }
  };

  return (
    <div data-keep-open={busy || undefined} className="flex flex-wrap items-center gap-x-3 text-sm text-fintech-muted">
      <span>{sheetConnection.lastRefreshAt ? `Google Sheet refreshed ${timeAgo(sheetConnection.lastRefreshAt)}` : "Google Sheet connected"}</span>
      <button type="button" onClick={() => void refresh()} disabled={busy} aria-label="Refresh from Google Sheet" className="inline-flex min-h-11 items-center gap-1.5 text-[15px] font-semibold text-fintech-accent disabled:opacity-60"><RefreshCw aria-hidden size={15} className={busy ? "animate-spin" : ""} />{busy ? "Refreshing…" : "Refresh"}</button>
      <span role="status" className={`w-full ${message ? "pb-1" : ""} ${message?.isProblem ? "font-semibold text-fintech-danger" : ""}`}>{message?.text}</span>
    </div>
  );
};
