import { useCallback, useMemo, useState } from "react";
import { useFirebase } from "../../contexts/FirebaseContext";
import { readWorkbook } from "../../sheets/detect";
import { decideCurrency } from "../../sheets/currency";
import { ALL_SWITCHES, hasOlderEntries, nextConnection, planImport, type Budget, type SheetPlan } from "../../sheets/plan";
import type { SheetConnection, SheetWorkbook } from "../../sheets/types";
import { normalizeCategoryName } from "../../utils/categoryNames";

interface Loaded { workbook: SheetWorkbook; draft: SheetConnection; saved: SheetConnection; source: "google_sheet" | "csv"; budget: Budget; deletedIds: Set<string>; isNewSheet: boolean }

export const newConnection = (workbook: SheetWorkbook, access: SheetConnection["access"]): SheetConnection => ({
  spreadsheetId: workbook.id, url: `https://docs.google.com/spreadsheets/d/${workbook.id}`, title: workbook.title, access,
  corrections: {}, switches: ALL_SWITCHES, addLookalikes: false, lastRefreshAt: null, tabs: [], categoryMap: {}, lookalikes: 0,
});

/** Everything behind the review screen. It is the same for a Google Sheet and for a file. */
export const useImport = () => {
  const { prepareSheetImport, importSheet, preferences, sheetConnection } = useFirebase();
  const base = preferences.baseCurrency;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const open = useCallback(async (workbook: SheetWorkbook, draft: SheetConnection, source: Loaded["source"]) => {
    const { budget, deletedIds } = await prepareSheetImport(source === "google_sheet" ? workbook.id : undefined);
    setError(""); setLoaded({ workbook, draft, saved: draft, source, budget, deletedIds, isNewSheet: sheetConnection?.spreadsheetId !== workbook.id });
  }, [prepareSheetImport, sheetConnection]);

  const reading = useMemo(() => (loaded ? readWorkbook(loaded.workbook, loaded.draft.corrections) : null), [loaded?.workbook, loaded?.draft.corrections]);
  /** A file is read once, so its currency is shown and can be changed, but is not asked for. */
  const currency = useMemo(() => {
    if (!loaded || !reading) return { code: base, base, sure: true };
    if (loaded.draft.currency) return { code: loaded.draft.currency, base, sure: true };
    const { code, sure } = decideCurrency(reading.currency, base, loaded.source === "google_sheet" && (Boolean(loaded.draft.lastRefreshAt) || hasOlderEntries(loaded.budget)));
    return { code, base, sure: sure || loaded.source === "csv" || reading.entries.length === 0 };
  }, [loaded, reading, base]);
  const plan = useMemo(() => (loaded && reading ? planImport({
    reading, budget: loaded.budget, deletedIds: loaded.deletedIds, source: loaded.source, normalizeName: normalizeCategoryName,
    connection: loaded.source === "google_sheet" ? loaded.draft : null, switches: loaded.draft.switches, addLookalikes: loaded.draft.addLookalikes,
    currency: currency.code === base ? undefined : currency.code, removeOlder: loaded.draft.removeOlder, removeUnused: loaded.draft.removeUnused, kinds: preferences.categoryKinds, kindChoices: loaded.draft.kindChoices, isNewSheet: loaded.isNewSheet,
  }) : null), [loaded, reading, currency, base, preferences.categoryKinds]);
  const choicesChanged = Boolean(loaded?.source === "google_sheet" && (["switches", "corrections", "addLookalikes"] as const).some((part) => JSON.stringify(loaded.draft[part]) !== JSON.stringify(loaded.saved[part])));

  const change = (patch: Partial<SheetConnection>) => setLoaded((current) => current && { ...current, draft: { ...current.draft, ...patch } });
  /** Returns what was imported, or null when it failed and the review stays open. */
  const save = async (): Promise<SheetPlan | null> => {
    if (!loaded || !reading || !plan || busy) return null;
    setBusy(true); setError("");
    try {
      await importSheet(plan, loaded.source === "google_sheet" ? nextConnection({ ...loaded.draft, currency: currency.code }, reading, plan) : undefined);
      setLoaded(null);
      return plan;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The import did not work. Nothing was saved.");
      // Compare again with what is stored, in case another device changed it.
      await prepareSheetImport(loaded.source === "google_sheet" ? loaded.workbook.id : undefined)
        .then((fresh) => setLoaded((current) => current && { ...current, ...fresh })).catch(() => undefined);
      return null;
    } finally { setBusy(false); }
  };
  return { loaded, reading, plan, currency, choicesChanged, busy, error, open, change, save, close: () => { setLoaded(null); setError(""); } };
};

export type ImportFlow = ReturnType<typeof useImport>;

const count = (value: number, one: string, many: string) => `${value.toLocaleString("en")} ${value === 1 ? one : many}`;
export const describeImport = (plan: Pick<SheetPlan, "added" | "changed" | "removed">) => {
  const parts = [
    plan.added > 0 && `${count(plan.added, "entry", "entries")} added`, plan.changed > 0 && `${count(plan.changed, "entry", "entries")} updated`,
    plan.removed > 0 && `${count(plan.removed, "entry", "entries")} removed`,
  ].filter(Boolean);
  return parts.length ? `${parts.join(", ")}.` : "Everything was already up to date.";
};
