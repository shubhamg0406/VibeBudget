/** Imports sheets through the real data layer and the real database schema. Google is replaced by canned answers. */
import React from "react";
import { act, render, waitFor } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FirebaseContextType } from "../../src/contexts/SupabaseContext";
import { readWorkbook } from "../../src/sheets/detect";
import { ALL_SWITCHES, getConnection, nextConnection, planImport, sheetTag, type PlanInput } from "../../src/sheets/plan";
import type { SheetConnection, SheetWorkbook } from "../../src/sheets/types";
import { makeSession, startLocalSupabase, type LocalSupabase, type LocalUser } from "../support/localSupabase";
import { toGoogleAnswer } from "../utils/googleAnswer";
import { book, day, ownersLayout, tab } from "../utils/sheetFixtures";

const user: LocalUser = { id: "22222222-2222-4222-8222-222222222222", email: "sam@example.com", name: "Sam" };
const SHEET = "sheet-one";
const realFetch = globalThis.fetch;
let local: LocalSupabase;
let context: typeof import("../../src/contexts/SupabaseContext");
let app: FirebaseContextType;
let sheet: SheetWorkbook;
/** Lets a test break one kind of request to the database. */
let fail: ((method: string, path: string, body: string) => boolean) | null = null;

const live = async (table: string) => (await local.db.query<any>(`select * from public.${table} where not deleted order by date, id`)).rows;
const count = async (table: string, where = "true") => Number((await local.db.query<any>(`select count(*) as n from public.${table} where ${where}`)).rows[0].n);
const summary = async () => (await live("transactions")).map((row) => `${row.date} ${row.vendor} ${Number(row.amount)} ${row.category_name}`).sort();
const config = async () => (await local.db.query<any>("select google_sheets_config as c from public.users")).rows[0].c;
const run = async <T,>(action: () => Promise<T>): Promise<T> => { let result!: T; await act(async () => { result = await action(); }); return result; };

const Probe = () => { app = context.useFirebase(); return null; };
const open = async () => {
  const view = render(<context.SupabaseProvider><Probe /></context.SupabaseProvider>);
  await waitFor(() => { expect(app.user?.uid).toBe(user.id); expect(app.loading).toBe(false); }, { timeout: 5000 });
  return view;
};
const newConnection = (): SheetConnection => ({ ...getConnection({ spreadsheetId: SHEET })! });
const plan = async (options: Partial<PlanInput> = {}) => {
  const connection = app.sheetConnection || newConnection();
  const reading = readWorkbook(await app.readSheet(SHEET, "google"), connection.corrections);
  const { budget, deletedIds } = await app.prepareSheetImport(SHEET);
  const made = planImport({ reading, budget, deletedIds, connection, switches: ALL_SWITCHES, addLookalikes: false, source: "google_sheet", ...options });
  return { plan: made, next: nextConnection({ ...connection, addLookalikes: options.addLookalikes || false }, reading, made) };
};
const importNow = (options?: Partial<PlanInput>) => run(async () => { const made = await plan(options); await app.importSheet(made.plan, made.next); return made.plan; });

const E = (date: string, shop: string, amount: number, category = "Groceries", notes = "") => [null, day(date), shop, amount, category, notes];
const BASE = [E("2025-01-02", "Corner Shop", 20), E("2025-01-02", "Bean Bar", 4, "Coffee"), E("2025-01-02", "Bean Bar", 4, "Coffee"), E("2025-01-05", "Corner Shop", -5)];

beforeAll(async () => {
  local = await startLocalSupabase();
  vi.stubEnv("VITE_SUPABASE_URL", local.url);
  vi.resetModules();
  context = await import("../../src/contexts/SupabaseContext");
}, 30_000);
afterAll(async () => { vi.unstubAllEnvs(); await local.close(); });
beforeEach(async () => {
  await local.db.exec("delete from public.users; delete from auth.users;");
  await local.addUser(user);
  localStorage.clear(); sessionStorage.clear();
  localStorage.setItem("sb-127-auth-token", JSON.stringify(makeSession(user)));
  localStorage.setItem("vibebudgetGoogleAccessToken", "sheet-token");
  localStorage.setItem("vibebudgetGoogleAccessTokenExpiresAt", String(Date.now() + 3_600_000));
  sheet = ownersLayout({ expenses: BASE }); fail = null;
  vi.stubGlobal("fetch", vi.fn(async (input: any, init?: RequestInit) => {
    const url = String(input?.url || input);
    if (url.startsWith("https://sheets.googleapis.com/")) { expect(init?.method || "GET").toBe("GET"); return new Response(JSON.stringify(toGoogleAnswer(sheet, url))); }
    if (!url.startsWith(local.url)) throw new Error(`Unexpected request to ${url}`);
    if (fail?.(init?.method || "GET", url, String(init?.body || ""))) return new Response(JSON.stringify({ message: "connection lost" }), { status: 500 });
    return realFetch(input, init);
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("importing a sheet", () => {
  it("saves entries, categories and targets once, and refreshing twice changes nothing", async () => {
    await open();
    const first = await importNow();
    expect(first).toMatchObject({ isFirstImport: true, added: 6, removed: 0 });
    expect(await summary()).toEqual(["2025-01-02 Bean Bar 4 Coffee", "2025-01-02 Bean Bar 4 Coffee", "2025-01-02 Corner Shop 20 Groceries", "2025-01-05 Corner Shop -5 Groceries"]);
    expect(await live("income")).toHaveLength(2);
    expect(app.expenseCategories.find((item) => item.name === "Groceries")!.target_amount).toBe(400);
    expect(app.incomeCategories.find((item) => item.name === "Salary")!.target_amount).toBe(2100);
    const before = await count("transactions"); const undo = (await config()).undo;
    for (let time = 0; time < 2; time += 1) expect(await run(() => app.refreshSheet())).toEqual({ status: "done", added: 0, changed: 0 });
    expect(await count("transactions")).toBe(before);
    expect((await config()).undo).toEqual(undo);
  });

  it("carries over new and edited rows, sorted or not", async () => {
    await open(); await importNow();
    sheet = ownersLayout({ expenses: [E("2025-01-07", "City Bus", 3, "Travel"), BASE[3], BASE[1], E("2025-01-02", "Corner Shop", 25), BASE[2]] });
    expect(await run(() => app.refreshSheet())).toEqual({ status: "done", added: 1, changed: 1 });
    expect(await summary()).toEqual(["2025-01-02 Bean Bar 4 Coffee", "2025-01-02 Bean Bar 4 Coffee", "2025-01-02 Corner Shop 25 Groceries", "2025-01-05 Corner Shop -5 Groceries", "2025-01-07 City Bus 3 Travel"]);
  });

  it("asks before removing, then removes one of two identical purchases and nothing else", async () => {
    await open(); await run(() => app.addTransaction({ date: "2025-01-02", vendor: "Bean Bar", amount: 4.5, category_id: "", category_name: "Coffee", notes: "by hand" }));
    await importNow();
    sheet = ownersLayout({ expenses: BASE.slice(0, 2).concat([BASE[3]]) });
    expect(await run(() => app.refreshSheet())).toEqual({ status: "review" });
    expect(await count("transactions", "not deleted")).toBe(5);
    expect(await importNow()).toMatchObject({ added: 0, changed: 0, removed: 1 });
    expect((await summary()).filter((row) => row.includes("Bean Bar"))).toEqual(["2025-01-02 Bean Bar 4 Coffee", "2025-01-02 Bean Bar 4.5 Coffee"]);
  });

  it("warns when a tab is gone, and can leave that group alone", async () => {
    await open(); await importNow();
    sheet = { ...sheet, tabs: sheet.tabs.filter((item) => item.title !== "Income") };
    const { plan: made } = await run(() => plan());
    expect(made.removed).toBe(2);
    expect(made.warnings.join(" ")).toMatch(/No income entries were found.*The Income tab was there at the last import/);
    expect((await run(() => plan({ switches: { ...ALL_SWITCHES, income: false } }))).plan.removed).toBe(0);
  });

  it("keeps edits, renames and deletions made in the app", async () => {
    await open(); await importNow();
    const [bus] = app.transactions.filter((item) => item.vendor === "Corner Shop" && item.amount === 20); const coffee = app.transactions.find((item) => item.vendor === "Bean Bar")!;
    await run(() => app.updateTransaction(bus.id, { notes: "changed here" })); await run(() => app.deleteTransaction(coffee.id));
    const travel = app.expenseCategories.find((item) => item.name === "Travel")!; const groceries = app.expenseCategories.find((item) => item.name === "Groceries")!;
    await run(() => app.updateExpenseCategoryName(travel.id, "Trips")); await run(() => app.updateExpenseCategoryTarget(groceries.id, 555));
    expect(await run(() => app.refreshSheet())).toEqual({ status: "done", added: 0, changed: 0 });
    expect(await count("transactions", "not deleted")).toBe(3);
    expect(app.transactions.find((item) => item.id === bus.id)!.notes).toBe("changed here");
    expect(app.expenseCategories.map((item) => item.name)).toContain("Trips"); expect(app.expenseCategories.map((item) => item.name)).not.toContain("Travel");
    expect(app.expenseCategories.find((item) => item.id === groceries.id)!.target_amount).toBe(555);
  });
});

describe("entries from other places", () => {
  it("counts look-alikes and leaves them alone unless asked to add them", async () => {
    await open(); await run(() => app.addTransaction({ date: "2025-01-02", vendor: "corner shop", amount: 20, category_id: "", category_name: "Groceries", notes: "" }));
    const kept = await importNow();
    expect(kept).toMatchObject({ lookalikes: 1, added: 5 });
    expect((await summary()).filter((row) => /corner shop 20/i.test(row))).toHaveLength(1);
    expect(await run(() => app.refreshSheet())).toEqual({ status: "done", added: 0, changed: 0 });
    expect(await importNow({ addLookalikes: true })).toMatchObject({ added: 1 });
    expect((await summary()).filter((row) => /corner shop 20/i.test(row))).toHaveLength(2);
    expect(await run(() => app.refreshSheet())).toEqual({ status: "done", added: 0, changed: 0 });
  });

  it("links rows of the older version instead of adding them again", async () => {
    await open();
    const old = (id: string, vendor: string, amount: number, category: string) => ({ id, user_id: user.id, date: "2025-01-02", vendor, amount, category_id: "", category_name: category, notes: "", import_source: "google_sheet", source_id: `google_sheet-row-${id}` });
    for (const row of [old("a", "Corner Shop", 20, "Eating out"), old("b", "Bean Bar", 4, "Coffee"), old("c", "Gone Shop", 7, "Coffee")])
      await local.db.query(`insert into public.transactions (${Object.keys(row).join(",")}) values (${Object.keys(row).map((_, index) => `$${index + 1}`).join(",")})`, Object.values(row));
    expect(await importNow()).toMatchObject({ linked: 2, olderUnmatched: 1, added: 4, removed: 0, lookalikes: 0 });
    expect(await count("transactions", "not deleted")).toBe(5);
    expect(await run(() => app.refreshSheet())).toMatchObject({ added: 0 });
  });

  it("never touches entries of another sheet", async () => {
    await open(); await importNow();
    const other = readWorkbook({ ...book([tab("Expenses", [["Date", "Shop", "Amount"], ["2025-02-13", "Other Shop", 9]])]), id: "sheet-two" });
    await run(async () => { const { budget } = await app.prepareSheetImport("sheet-two"); await app.importSheet(planImport({ reading: other, budget, switches: ALL_SWITCHES, addLookalikes: false, source: "google_sheet" })); });
    expect(await count("transactions", "not deleted")).toBe(5);
  });
});

describe("the deleted history", () => {
  it("does not grow when entries are cleared and imported again, five times over", async () => {
    await open(); await importNow();
    const total = await count("transactions");
    for (let round = 0; round < 5; round += 1) { await run(() => app.wipeData("expenses")); expect(await importNow()).toMatchObject({ added: 4, deletedInApp: 0 }); }
    expect(await count("transactions")).toBe(total);
    expect(await count("transactions", "not deleted")).toBe(4);
  });

  it("neither blocks a new connection nor comes back by itself", async () => {
    await open(); await importNow();
    await run(() => app.deleteTransaction(app.transactions.find((item) => item.amount === 20)!.id));
    expect(await run(() => app.refreshSheet())).toEqual({ status: "done", added: 0, changed: 0 });
    expect((await run(() => plan())).plan.deletedInApp).toBe(1);
    await run(() => app.disconnectSheet());
    expect(app.sheetConnection).toBeNull(); expect(await count("transactions", "not deleted")).toBe(3);
    expect(await importNow()).toMatchObject({ isFirstImport: true, added: 1 });
  });

  it("is ignored when it holds thousands of copies from the older version", async () => {
    await open();
    await local.db.query(`insert into public.transactions (id, user_id, date, vendor, amount, category_name, import_source, source_id, deleted)
      select 'old-' || n, $1, '2025-01-02', 'Corner Shop', 20, 'Groceries', 'google_sheet', 'google_sheet-row-' || n, true from generate_series(1, 3000) n`, [user.id]);
    expect(await importNow()).toMatchObject({ added: 6, linked: 0, lookalikes: 0, deletedInApp: 0 });
    expect(await count("transactions", "not deleted")).toBe(4);
  });
});

describe("undo and failures", () => {
  it("undoes the last import, including edits, removals, categories and targets", async () => {
    await open(); await importNow(); const before = await summary(); const beforeCategories = app.expenseCategories;
    sheet = ownersLayout({ expenses: [E("2025-01-02", "Corner Shop", 21), E("2025-03-01", "New Shop", 1, "Brand new")] });
    sheet.tabs.find((item) => item.title === "Budget")!.rows[4][3] = { value: 450, text: "450" };
    await importNow();
    expect(app.expenseCategories.find((item) => item.name === "Groceries")!.target_amount).toBe(450);
    await run(() => app.undoLastImport());
    expect(await summary()).toEqual(before);
    const plain = (items: typeof beforeCategories) => items.map(({ id, name, target_amount }) => ({ id, name, target_amount }));
    expect(plain(app.expenseCategories)).toEqual(plain(beforeCategories));
    expect(app.lastImport).toBeNull();
    // The sheet still differs, so the next look finds the same changes again.
    expect((await run(() => plan())).plan).toMatchObject({ added: 1, changed: 1, removed: 3, isFirstImport: false });
  });

  it("undoing the first import leaves nothing behind, and it can be done again", async () => {
    await open(); const categories = app.expenseCategories.length; await importNow(); await run(() => app.undoLastImport());
    expect(await count("transactions", "not deleted")).toBe(0); expect(await count("income", "not deleted")).toBe(0);
    expect(app.expenseCategories).toHaveLength(categories);
    expect(await importNow()).toMatchObject({ isFirstImport: true, added: 6, deletedInApp: 0 });
  });

  it.each([
    ["the income rows", (method: string, path: string) => method === "POST" && path.includes("/income?")],
    ["showing the new rows", (method: string, path: string, body: string) => method === "PATCH" && path.includes("/transactions?") && body.includes('"deleted":false') && path.includes("import_batch_id")],
    ["hiding the removed rows", (method: string, path: string, body: string) => method === "PATCH" && path.includes("/transactions?") && body.includes('"deleted":true') && path.includes("id=in")],
    ["the final note", (method: string, path: string, body: string) => method === "PATCH" && path.includes("/users?") && /"undo":\{/.test(body) && body.includes('"pending":null')],
  ])("changes nothing when %s cannot be saved", async (_, breaks) => {
    await open(); await importNow(); const before = await summary(); const income = await live("income"); const state = await config();
    sheet = ownersLayout({ expenses: [E("2025-01-02", "Corner Shop", 21), E("2025-03-01", "New Shop", 1, "Brand new")], income: [[null, day("2025-04-01"), "Acme Co", 9, "Salary", ""]] });
    let broken = 0; fail = (method, path, body) => broken === 0 && breaks(method, path, body) && (broken += 1) > 0;
    await expect(importNow()).rejects.toThrow("Nothing was imported");
    expect(broken).toBe(1); fail = null;
    expect(await summary()).toEqual(before); expect((await live("income")).map((row) => row.id)).toEqual(income.map((row) => row.id));
    expect(await config()).toEqual({ ...state, pending: null });
    await importNow(); expect(await count("transactions", "not deleted")).toBe(2);
  });

  it("takes back an import that was cut off, the next time the app opens", async () => {
    const view = await open(); await importNow(); const before = await summary();
    sheet = ownersLayout({ expenses: [E("2025-03-01", "New Shop", 1)] });
    let dead = false; fail = (method, path, body) => dead ||= method === "PATCH" && path.includes("/transactions?") && path.includes("id=in") && body.includes('"deleted":true');
    await expect(importNow()).rejects.toThrow("taken back the next time");
    fail = null; view.unmount();
    expect(await summary()).not.toEqual(before);
    await local.db.query("update public.users set google_sheets_config = jsonb_set(google_sheets_config, '{pending,at}', '\"2025-01-01T00:00:00Z\"')");
    await open();
    await waitFor(async () => expect(await summary()).toEqual(before), { timeout: 5000 });
    expect((await config()).pending).toBeNull();
  });
});

describe("backups", () => {
  it.each([["expenses", "income"], []])("restoring a backup does not double what the sheet brings in (cleared first: %s)", async (...cleared) => {
    await open(); await importNow(); const before = await summary();
    const backup = JSON.stringify({ transactions: app.transactions, income: app.income, expenseCategories: app.expenseCategories, incomeCategories: app.incomeCategories });
    for (const type of cleared.filter(Boolean)) await run(() => app.wipeData(type as string));
    await run(() => app.commitImport(app.previewImport("manual_backup", backup, {}), { includeDuplicates: false }));
    // Restoring a file with two identical purchases keeps both.
    expect(await summary()).toEqual(before);
    const { plan: made } = await run(() => plan());
    expect(made.removed).toBe(0);
    await run(() => app.importSheet(made)); expect(await summary()).toEqual(before);
  });
});

describe("older settings", () => {
  it("knows a sheet that was connected in the older version, and asks for one review", async () => {
    (await open()).unmount();
    await local.db.query("update public.users set google_sheets_config = $1", [JSON.stringify({ spreadsheetId: SHEET, spreadsheetUrl: "https://docs.google.com/x", spreadsheetTitle: "Old one", expenseMapping: { date: "B7" } })]);
    await open();
    expect(app.sheetConnection).toMatchObject({ spreadsheetId: SHEET, title: "Old one", lastRefreshAt: null });
    expect(await run(() => app.refreshSheet())).toEqual({ status: "review" });
    await importNow();
    expect((await config()).expenseMapping).toEqual({ date: "B7" });
    expect(sheetTag(SHEET)).toMatch(/^gs-/);
  });
});
