/** Delete and undo through the real data layer and database schema, then refresh from a Google Sheet. Google is replaced by canned answers. */
import React from "react";
import { act, render, waitFor } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FirebaseContextType } from "../../src/contexts/SupabaseContext";
import type { Row } from "../../src/components/entries/rows";
import { readWorkbook } from "../../src/sheets/detect";
import { ALL_SWITCHES, getConnection, nextConnection, planImport } from "../../src/sheets/plan";
import type { Income, Transaction } from "../../src/types";
import { makeSession, startLocalSupabase, type LocalSupabase, type LocalUser } from "../support/localSupabase";
import { toGoogleAnswer } from "../utils/googleAnswer";
import { day, ownersLayout } from "../utils/sheetFixtures";

const user: LocalUser = { id: "33333333-3333-4333-8333-333333333333", email: "kim@example.com", name: "Kim" };
const realFetch = globalThis.fetch;
let local: LocalSupabase; let context: typeof import("../../src/contexts/SupabaseContext"); let hook: typeof import("../../src/components/entries/useEntryActions");
let app: FirebaseContextType; let actions: ReturnType<typeof hook.useEntryActions>; let isOffline = false;

const run = async <T,>(action: () => Promise<T>): Promise<T> => { let result!: T; await act(async () => { result = await action(); }); return result; };
const all = async (table: string) => (await local.db.query<any>(`select * from public.${table} where not deleted order by id`)).rows.map(({ updated_at: _at, ...row }) => row);
const Probe = () => { app = context.useFirebase(); actions = hook.useEntryActions(); return null; };
const open = async () => { const view = render(<context.SupabaseProvider><Probe /></context.SupabaseProvider>); await waitFor(() => { expect(app.user?.uid).toBe(user.id); expect(app.loading).toBe(false); }, { timeout: 5000 }); return view; };
const importSheet = () => run(async () => {
  const connection = app.sheetConnection || getConnection({ spreadsheetId: "sheet-one" })!; const reading = readWorkbook(await app.readSheet("sheet-one", "google"), connection.corrections);
  const plan = planImport({ reading, ...await app.prepareSheetImport("sheet-one"), connection, switches: ALL_SWITCHES, addLookalikes: false, source: "google_sheet", kinds: app.preferences.categoryKinds });
  await app.importSheet(plan, nextConnection({ ...connection, addLookalikes: false }, reading, plan));
});
const E = (date: string, shop: string, amount: number, category = "Groceries") => [null, day(date), shop, amount, category, ""];
const rowOf = (type: "expense" | "income", raw: Transaction | Income) => ({ type, raw, key: `${type}:${raw.id}` }) as Row;
const expenses = (name: string) => app.transactions.filter((item) => item.vendor === name).map((item) => rowOf("expense", item));
/** Changes nothing, adds nothing and does not ask. */
const refreshIsQuiet = async () => expect(await run(() => app.refreshSheet())).toMatchObject({ status: "done", added: 0, changed: 0 });

beforeAll(async () => {
  local = await startLocalSupabase(); vi.stubEnv("VITE_SUPABASE_URL", local.url); vi.resetModules();
  context = await import("../../src/contexts/SupabaseContext"); hook = await import("../../src/components/entries/useEntryActions");
}, 30_000);
afterAll(async () => { vi.unstubAllEnvs(); await local.close(); });
beforeEach(async () => {
  await local.db.exec("delete from public.users; delete from auth.users;"); await local.addUser(user);
  localStorage.clear(); sessionStorage.clear(); isOffline = false;
  localStorage.setItem("sb-127-auth-token", JSON.stringify(makeSession(user))); localStorage.setItem("vibebudgetGoogleAccessToken", "sheet-token"); localStorage.setItem("vibebudgetGoogleAccessTokenExpiresAt", String(Date.now() + 3_600_000));
  const sheet = ownersLayout({ expenses: [E("2025-01-02", "Corner Shop", 20), E("2025-01-02", "Bean Bar", 4, "Coffee"), E("2025-01-02", "Bean Bar", 4, "Coffee"), E("2025-01-05", "Corner Shop", -5)] });
  vi.stubGlobal("fetch", vi.fn(async (input: any, init?: RequestInit) => {
    const url = String(input?.url || input);
    if (url.startsWith("https://sheets.googleapis.com/")) return new Response(JSON.stringify(toGoogleAnswer(sheet, url)));
    if (!url.startsWith(local.url)) throw new Error(`Unexpected request to ${url}`);
    if (isOffline) throw new TypeError("Failed to fetch");
    return realFetch(input, init);
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("undo after a delete, with a Google Sheet", () => {
  it("brings back the very same entries, and the next refresh neither doubles nor drops them", async () => {
    await open(); await importSheet(); const spent = await all("transactions"); const earned = await all("income"); expect(spent).toHaveLength(4);
    // One of two identical purchases, a refund, and income.
    const undo = await run(() => actions.remove([expenses("Bean Bar")[0], ...expenses("Corner Shop").filter((row) => Number(row.raw.amount) < 0), rowOf("income", app.income[0])]));
    expect(await all("transactions")).toHaveLength(2); expect(await all("income")).toHaveLength(earned.length - 1);
    await run(undo); expect(await all("transactions")).toEqual(spent); expect(await all("income")).toEqual(earned); expect(app.transactions).toHaveLength(4); expect(app.income).toHaveLength(earned.length);
    for (let time = 0; time < 2; time += 1) await refreshIsQuiet();
    expect(await all("transactions")).toEqual(spent); expect(await all("income")).toEqual(earned);
  });
  it("does so too when the sheet was refreshed between the delete and the undo", async () => {
    await open(); await importSheet(); const spent = await all("transactions");
    const undo = await run(() => actions.remove(expenses("Bean Bar").slice(0, 1))); await refreshIsQuiet(); expect(await all("transactions")).toHaveLength(3);
    await run(undo); await refreshIsQuiet(); expect(await all("transactions")).toEqual(spent);
  });
  it("leaves a deleted entry out when nobody takes it back", async () => { await open(); await importSheet(); await run(() => actions.remove(expenses("Corner Shop"))); await refreshIsQuiet(); expect(await all("transactions")).toHaveLength(2); });
  it("says so when it fails offline, and works at the next try", async () => {
    await open(); await importSheet(); const spent = await all("transactions"); const undo = await run(() => actions.remove(expenses("Bean Bar")));
    isOffline = true; await expect(run(undo)).rejects.toThrow(); expect(app.transactions).toHaveLength(2);
    isOffline = false; await run(undo); expect(await all("transactions")).toEqual(spent); expect(app.transactions).toHaveLength(4);
  }, 20_000);
  it("changes a category and takes it back, and the refresh keeps both", async () => {
    await open(); await importSheet(); const spent = await all("transactions"); const undo = await run(() => actions.setCategory([...expenses("Bean Bar"), ...expenses("Corner Shop")], "Travel"));
    expect(new Set((await all("transactions")).map((row) => row.category_name))).toEqual(new Set(["Travel"])); await refreshIsQuiet(); await run(undo); expect(await all("transactions")).toEqual(spent); await refreshIsQuiet();
  });
});
