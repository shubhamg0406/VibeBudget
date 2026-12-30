/** Imports sheets through the real data layer and the real database schema. Google is replaced by canned answers. */
import React from "react";
import { act, cleanup, render, waitFor } from "@testing-library/react";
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
  const made = planImport({ reading, budget, deletedIds, connection, switches: ALL_SWITCHES, addLookalikes: false, source: "google_sheet", kinds: app.preferences.categoryKinds, ...options });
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
}, 120_000); // Starting the database is slow on a busy machine.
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
    for (let time = 0; time < 2; time += 1) expect(await run(() => app.refreshSheet())).toMatchObject({ status: "done", added: 0, changed: 0 });
    expect(await count("transactions")).toBe(before);
    expect((await config()).undo).toEqual(undo);
  });

  it("carries over new and edited rows, sorted or not", async () => {
    await open(); await importNow();
    sheet = ownersLayout({ expenses: [E("2025-01-07", "City Bus", 3, "Travel"), BASE[3], BASE[1], E("2025-01-02", "Corner Shop", 25), BASE[2]] });
    expect(await run(() => app.refreshSheet())).toMatchObject({ status: "done", added: 1, changed: 1 });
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
    expect(await run(() => app.refreshSheet())).toMatchObject({ status: "done", added: 0, changed: 0 });
    expect(await count("transactions", "not deleted")).toBe(3);
    expect(app.transactions.find((item) => item.id === bus.id)!.notes).toBe("changed here");
    expect(app.expenseCategories.map((item) => item.name)).toContain("Trips"); expect(app.expenseCategories.map((item) => item.name)).not.toContain("Travel");
    expect(app.expenseCategories.find((item) => item.id === groceries.id)!.target_amount).toBe(555);
  });
});

describe("undo of a delete", () => {
  it("keeps the link with the sheet, so a refresh neither hides nor repeats the entry", async () => {
    await open(); await importNow(); const before = await summary();
    const expenses = app.transactions.slice(0, 2); const income = app.income.slice(0, 1);
    await run(() => app.deleteEntries([...expenses.map((item) => ({ type: "expense" as const, id: item.id })), { type: "income", id: income[0].id }]));
    expect((await run(() => plan())).plan).toMatchObject({ deletedInApp: 3, added: 0 });
    await run(() => app.restoreEntries({ expenses, income }));
    expect((await run(() => plan())).plan).toMatchObject({ deletedInApp: 0, added: 0, removed: 0 });
    expect(await run(() => app.refreshSheet())).toMatchObject({ status: "done", added: 0, changed: 0 });
    expect(await summary()).toEqual(before); expect(await live("income")).toHaveLength(2);
  });
});

describe("entries from other places", () => {
  it("counts look-alikes and leaves them alone unless asked to add them", async () => {
    await open(); await run(() => app.addTransaction({ date: "2025-01-02", vendor: "corner shop", amount: 20, category_id: "", category_name: "Groceries", notes: "" }));
    const kept = await importNow();
    expect(kept).toMatchObject({ lookalikes: 1, added: 5 });
    expect((await summary()).filter((row) => /corner shop 20/i.test(row))).toHaveLength(1);
    expect(await run(() => app.refreshSheet())).toMatchObject({ status: "done", added: 0, changed: 0 });
    expect(await importNow({ addLookalikes: true })).toMatchObject({ added: 1 });
    expect((await summary()).filter((row) => /corner shop 20/i.test(row))).toHaveLength(2);
    expect(await run(() => app.refreshSheet())).toMatchObject({ status: "done", added: 0, changed: 0 });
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

describe("the first import over the older version", () => {
  /** The ids and source ids that the older versions of the app wrote. */
  const legacy = (kind: "expense" | "income", date: string, name: string, amount: number, category: string, notes = "") => {
    let hash = 2166136261;
    for (const letter of [date, name.toLowerCase(), amount.toFixed(2), category.toLowerCase(), notes.toLowerCase()].join("|")) { hash ^= letter.charCodeAt(0); hash = Math.imul(hash, 16777619); }
    return `sheet-${kind}-${(hash >>> 0).toString(36)}`;
  };
  type Old = { date: string; name: string; amount: number; category: string; notes?: string; sourceId?: string; deleted?: boolean };
  const seed = async (kind: "expense" | "income", rows: Old[]) => {
    const [table, name, category] = kind === "expense" ? ["transactions", "vendor", "category_name"] : ["income", "source", "category"];
    const data = rows.map((row, index) => { const sourceId = row.sourceId || legacy(kind, row.date, row.name, row.amount, row.category, row.notes); return { ...row, notes: row.notes || "", source_id: sourceId, id: `google_sheet-${kind}-${sourceId}-${index}`, deleted: row.deleted || false }; });
    await local.db.query(`insert into public.${table} (id, user_id, date, ${name}, amount, ${category}, notes, import_source, source_id, deleted)
      select id, $1, date, name, amount, category, notes, 'google_sheet', source_id, deleted from jsonb_to_recordset($2::jsonb) as r(id text, date text, name text, amount numeric, category text, notes text, source_id text, deleted boolean)`, [user.id, JSON.stringify(data)]);
  };
  const text = (row: any) => `${row.date} ${row.vendor} ${Number(row.amount)} ${row.category_name}`;

  it("adopts every kind of old row without a second copy, and undo puts them back", async () => {
    await open();
    await seed("expense", [
      { date: "2025-01-02", name: "Corner Shop", amount: 20, category: "Groceries" },
      // Edited in the app: the source id still names the row as it is in the sheet.
      { date: "2025-01-09", name: "Bean Bar downtown", amount: 6, category: "Treats", notes: "mine", sourceId: legacy("expense", "2025-01-02", "Bean Bar", 4, "Coffee") },
      // Edited in the sheet since: same day and shop, another amount.
      { date: "2025-01-05", name: "Corner Shop", amount: -7, category: "Groceries" },
      // A much older id, made from the row number.
      { date: "2025-01-02", name: "Bean Bar", amount: 4, category: "Coffee", sourceId: "google_sheet-row-12" },
    ]);
    await seed("income", [{ date: "2024-04-15", name: "Acme Co", amount: 2100, category: "Salary" }]);
    const stored = async () => (await local.db.query<any>("select id, source_id, vendor, amount from public.transactions where not deleted order by id")).rows;
    const before = await stored();
    const made = await importNow();
    expect(made).toMatchObject({ linked: 5, added: 1, changed: 1, removed: 0, lookalikes: 0, olderUnmatched: 0 });
    expect(made.changes.changed).toEqual([{ kind: "expense", before: expect.objectContaining({ name: "Corner Shop", amount: -7 }), after: expect.objectContaining({ name: "Corner Shop", amount: -5 }) }]);
    expect((await live("transactions")).map(text).sort()).toEqual(["2025-01-02 Bean Bar 4 Coffee", "2025-01-02 Corner Shop 20 Groceries", "2025-01-05 Corner Shop -5 Groceries", "2025-01-09 Bean Bar downtown 6 Treats"]);
    expect(await run(() => app.refreshSheet())).toMatchObject({ status: "done", added: 0, changed: 0 });
    await run(() => app.undoLastImport());
    expect(await stored()).toEqual(before);
    expect(await importNow()).toMatchObject({ linked: made.linked, added: made.added, changed: 1 });
  });

  describe.each(["the older version", "this version"])("moving to a newer copy of a retired sheet that %s imported", (version) => {
    const RETIRED = "sheet-retired";
    type Row = [date: string, shop: string, amount: number, category: string];
    const dated = (index: number) => `2026-0${1 + (index % 3)}-${String(1 + (index % 28)).padStart(2, "0")}`;
    const shared: Row[] = Array.from({ length: 40 }, (_, index) => [dated(index), `Shop ${index % 7}`, 5 + index, index % 2 ? "Groceries" : "Coffee"]);
    const pair: Row[] = [["2026-01-15", "Bean Bar", 4, "Coffee"], ["2026-01-15", "Bean Bar", 4, "Coffee"]];
    const retired: Row[] = [...shared, ...pair, ["2026-03-01", "Landlord", 900, "Home"], ["2026-02-20", "Corner Shop", 30, "Groceries"], ["2026-02-21", "Bus", 3, "Travel"]];
    const newer: Row[] = [...shared, ...pair,
      ["2026-04-01", "Landlord", 900, "Home"], // Only the next month's rent is here: another entry, not the same one.
      ["2026-02-20", "Corner Shop", 33, "Groceries"], // Corrected in the newer sheet.
      ["2026-04-02", "New Shop", 8, "Coffee"]];
    const layout = (rows: Row[], extra = {}) => ownersLayout({ expenses: rows.map((row) => E(...row)), ...extra });
    const connect = (id: string) => run(async () => {
      const connection = { ...getConnection({ spreadsheetId: id })! };
      const reading = readWorkbook({ ...await app.readSheet(id, "google"), id });
      const { budget, deletedIds } = await app.prepareSheetImport(id);
      const made = planImport({ reading, budget, deletedIds, connection, isNewSheet: true, switches: ALL_SWITCHES, addLookalikes: false, source: "google_sheet" });
      await app.importSheet(made, nextConnection(connection, reading, made));
      return made;
    });
    const start = async () => {
      sheet = layout(retired); await open();
      if (version === "this version") { await connect(RETIRED); return; }
      await seed("expense", retired.map(([date, name, amount, category]) => ({ date, name, amount, category })));
      await seed("income", [{ date: "2024-04-15", name: "Acme Co", amount: 2100, category: "Salary" }, { date: "2024-04-20", name: "Neighbour", amount: 60, category: "Garden jobs", notes: "hedge" }]);
      await run(() => app.prepareSheetImport());
    };

    it("matches the shared rows, adds only new ones, and follows the newer sheet from then on", async () => {
      await start();
      const edited = app.transactions.find((item) => item.date === shared[3][0] && item.vendor === shared[3][1])!;
      await run(() => app.updateTransaction(edited.id, { ...edited, category_name: "Treats", notes: "mine" }));
      const before = await summary(); expect(before).toHaveLength(45);
      sheet = layout(newer);
      const made = await connect(SHEET);
      expect(made).toMatchObject({ isFirstImport: true, linked: 45, added: 2, changed: 1, removed: 0, lookalikes: 0 });
      expect(made.changes.changed).toEqual([expect.objectContaining({ before: expect.objectContaining({ amount: 30 }), after: expect.objectContaining({ amount: 33 }) })]);
      // The two that only the retired sheet had stay: 45 + 2 new.
      const after = await summary();
      expect(after).toEqual([...before.filter((row) => !row.includes("Corner Shop 30")), "2026-02-20 Corner Shop 33 Groceries", "2026-04-01 Landlord 900 Home", "2026-04-02 New Shop 8 Coffee"].sort());
      expect(after).toContain(`${shared[3][0]} ${shared[3][1]} ${shared[3][2]} Treats`);
      expect(await count("income", "not deleted")).toBe(2);
      expect(await run(() => app.refreshSheet())).toMatchObject({ status: "done", added: 0, changed: 0 });
      // A later correction changes the entry instead of adding a second one.
      sheet = layout(newer.map((row, index) => (index === 10 ? [row[0], row[1], 99, row[3]] : row)));
      expect(await run(() => app.refreshSheet())).toMatchObject({ status: "done", added: 0, changed: 1 });
      expect(await summary()).toHaveLength(after.length);
    });

    it("brings in every row once after everything was cleared, while still connected to the retired sheet", async () => {
      await start();
      await run(() => app.deleteTransaction(app.transactions.find((item) => item.vendor === shared[0][1])!.id));
      await run(() => app.wipeData("expenses")); await run(() => app.wipeData("income"));
      const state = await config();
      await local.db.query("update public.users set google_sheets_config = $1", [JSON.stringify({ ...state, spreadsheetId: RETIRED, spreadsheetTitle: "[RETIRED] Budget", ...(version === "this version" ? {} : { connection: undefined }) })]);
      cleanup(); sessionStorage.clear(); await open();
      expect(app.sheetConnection).toMatchObject({ spreadsheetId: RETIRED }); expect(app.transactions).toHaveLength(0); expect(app.expenseCategories.length).toBeGreaterThan(10);
      sheet = layout(newer);
      expect(await connect(SHEET)).toMatchObject({ isFirstImport: true, added: newer.length + 2, linked: 0, changed: 0, removed: 0, lookalikes: 0, deletedInApp: 0, olderUnmatched: 0 });
      expect(await summary()).toEqual(newer.map(([date, shop, amount, category]) => `${date} ${shop} ${amount} ${category}`).sort());
      expect(await count("income", "not deleted")).toBe(2); expect(app.sheetConnection).toMatchObject({ spreadsheetId: SHEET });
      expect(await run(() => app.refreshSheet())).toMatchObject({ status: "done", added: 0, changed: 0 });
      cleanup(); await open(); expect(await run(() => app.refreshSheet())).toMatchObject({ status: "done", added: 0, changed: 0 });
      expect(await summary()).toHaveLength(newer.length);
    });

    it("can be undone", async () => {
      await start(); const before = await live("transactions"); sheet = layout(newer);
      await connect(SHEET); await run(() => app.undoLastImport());
      expect((await live("transactions")).map(({ id, source_id }) => [id, source_id])).toEqual(before.map(({ id, source_id }) => [id, source_id]));
      expect(await connect(SHEET)).toMatchObject({ linked: 45, added: 2, changed: 1 });
    });
  });

  it("creates only the sheet's categories after all were deleted, and refreshing keeps it so", async () => {
    await open(); await run(() => app.wipeData("deleteExpenseCategories")); await run(() => app.wipeData("deleteIncomeCategories"));
    const made = await importNow(); expect(made.unusedCategories).toEqual({ expense: [], income: [] });
    expect(app.expenseCategories.map((item) => item.name)).toEqual(["Coffee", "Groceries", "Index fund", "Travel"]); expect(app.incomeCategories.map((item) => item.name)).toEqual(["Garden jobs", "Interest", "Salary"]);
    cleanup(); await open(); expect(await run(() => app.refreshSheet())).toMatchObject({ status: "done", added: 0, changed: 0 }); expect(app.expenseCategories).toHaveLength(4);
  });

  it("removes unused starting categories only when asked, and undo brings them back", async () => {
    await open();
    await run(() => app.addTransaction({ date: "2025-03-01", vendor: "Taxi", amount: 9, category_id: "", category_name: "Shopping", notes: "" }));
    await run(() => app.addExpenseCategory("Rent", 1000)); await run(() => app.addExpenseCategory("Pets", 0));
    const { plan: offered } = await run(() => plan());
    const names = offered.unusedCategories.expense.map((item) => item.name);
    expect(names).toContain("Alcohol"); expect(offered.deleteCategories.expense).toEqual([]);
    // Used by an entry, in the sheet, with a target, or the person's own.
    for (const name of ["Shopping", "Groceries", "Travel", "Rent", "Pets"]) expect(names).not.toContain(name);
    const before = app.expenseCategories.length;
    await importNow({ removeUnused: true });
    const left = app.expenseCategories.map((item) => item.name);
    expect(left).toEqual(["Coffee", "Groceries", "Index fund", "Pets", "Rent", "Shopping", "Travel"]); expect(app.incomeCategories.map((item) => item.name)).toEqual(["Garden jobs", "Interest", "Salary"]);
    await run(() => app.undoLastImport()); expect(app.expenseCategories).toHaveLength(before); expect(app.incomeCategories).toHaveLength(6);
  });

  it("does not take a row of an unrelated sheet for a changed one", async () => {
    sheet = ownersLayout({ expenses: [E("2025-01-02", "Bakery", 4), E("2025-01-02", "Kiosk", 7), E("2025-01-05", "Florist", 12)] });
    await open(); await importNow();
    const other = { ...ownersLayout({ expenses: [E("2025-01-02", "Garage", 7), E("2025-01-05", "Cinema", 30)] }), id: "sheet-other" };
    const { budget } = await run(() => app.prepareSheetImport("sheet-other"));
    expect(planImport({ reading: readWorkbook(other), budget, isNewSheet: true, switches: { ...ALL_SWITCHES, income: false }, addLookalikes: false, source: "google_sheet" })).toMatchObject({ added: 2, changed: 0, linked: 0 });
  });

  it("asks what to do with old entries that match no row", async () => {
    await open(); await seed("expense", [{ date: "2024-06-01", name: "Gone Shop", amount: 7, category: "Coffee" }]);
    const { plan: kept } = await run(() => plan());
    expect(kept).toMatchObject({ olderUnmatched: 1, removed: 0, linked: 0 });
    const removed = await importNow({ removeOlder: true });
    expect(removed).toMatchObject({ olderUnmatched: 1, removed: 1 }); expect(removed.changes.removed[0].before).toMatchObject({ name: "Gone Shop" });
    expect(await summary()).not.toContain("2024-06-01 Gone Shop 7 Coffee"); expect(await summary()).toHaveLength(4);
  });

  it("adopts more than 1,000 old rows, some edited, beside 3,810 hidden ones", async () => {
    const date = (index: number) => new Date(Date.UTC(2026, 0, 1 + (index % 300))).toISOString().slice(0, 10);
    const rows = Array.from({ length: 1300 }, (_, index) => ({ date: date(index), name: `Shop ${index % 40}`, amount: 1 + index / 100, category: index % 2 ? "Groceries" : "Coffee" }));
    sheet = ownersLayout({ expenses: rows.map((row) => E(row.date, row.name, row.amount, row.category)) });
    await open();
    await seed("expense", rows.map((row, index) => (index % 100 === 0 ? { ...row, amount: row.amount + 500, sourceId: legacy("expense", row.date, row.name, row.amount, row.category) } : row)));
    await seed("expense", Array.from({ length: 3810 }, (_, index) => ({ ...rows[index % rows.length], deleted: true, sourceId: `sheet-expense-old${index}` })));
    const made = await importNow();
    expect(made).toMatchObject({ linked: 1300, changed: 0, removed: 0, lookalikes: 0, olderUnmatched: 0, deletedInApp: 0 });
    expect(made.changes.added.filter((change) => change.kind === "expense")).toEqual([]);
    expect(await count("transactions", "not deleted")).toBe(1300);
    expect(await count("transactions", "not deleted and amount > 500")).toBe(13);
    expect(await run(() => app.refreshSheet())).toMatchObject({ status: "done", added: 0, changed: 0 });
  }, 30_000);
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
    expect(await run(() => app.refreshSheet())).toMatchObject({ status: "done", added: 0, changed: 0 });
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

describe("rows hidden by the older version", () => {
  it("suppress nothing, now or later; only a deletion made after a new import does", async () => {
    await open();
    // 3,810 hidden copies: of rows in the sheet now, and of a row that is added to it later.
    await local.db.query(`insert into public.transactions (id, user_id, date, vendor, amount, category_name, import_source, source_id, deleted)
      select 'google_sheet-expense-' || n, $1, case when n % 2 = 0 then '2025-01-02' else '2025-02-01' end, case when n % 2 = 0 then 'Corner Shop' else 'Later Shop' end, 20, 'Groceries', 'google_sheet', 'sheet-expense-' || n, true from generate_series(1, 3810) n`, [user.id]);
    expect(await importNow()).toMatchObject({ added: 6, linked: 0, deletedInApp: 0, lookalikes: 0, olderUnmatched: 0 });
    sheet = ownersLayout({ expenses: [...BASE, E("2025-02-01", "Later Shop", 20)] });
    expect((await run(() => plan())).plan).toMatchObject({ added: 1, deletedInApp: 0 });
    expect(await run(() => app.refreshSheet())).toMatchObject({ status: "done", added: 1 });
    await run(() => app.deleteTransaction(app.transactions.find((item) => item.vendor === "Later Shop")!.id));
    expect((await run(() => plan())).plan).toMatchObject({ added: 0, deletedInApp: 1 });
    expect(await count("transactions", "not deleted")).toBe(4);
    expect(await count("transactions", "deleted and source_id like 'sheet-expense-%'")).toBe(3810);
  });
});

describe("currency", () => {
  it("saves the sheet's own currency when it is not the main one, and keeps it on refresh", async () => {
    await open(); const made = await run(async () => { const result = await plan({ currency: "EUR" }); await app.importSheet(result.plan, { ...result.next, currency: "EUR" }); return result.plan; });
    expect(made.added).toBe(6); expect((await live("transactions")).every((row) => row.currency === "EUR")).toBe(true);
    sheet = ownersLayout({ expenses: [...BASE, E("2025-02-01", "Later Shop", 20)] });
    expect(await run(() => app.refreshSheet())).toMatchObject({ status: "done", added: 1, changed: 0 });
    expect(await count("transactions", "not deleted and currency = 'EUR'")).toBe(5);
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
    // Undoing is a new write: the restored row gets a later time, so other devices pick it up. The rest is not touched.
    const time = (items: typeof beforeCategories, name: string) => new Date((items.find((item) => item.name === name) as any).updated_at).getTime();
    expect(time(app.expenseCategories, "Groceries")).toBeGreaterThan(time(beforeCategories, "Groceries"));
    expect(time(app.expenseCategories, "Coffee")).toBe(time(beforeCategories, "Coffee"));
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
    // Clearing the journal is the last step, so everything has to be back by then.
    await waitFor(async () => expect((await config()).pending).toBeNull(), { timeout: 5000 });
    expect(await summary()).toEqual(before);
  });
});

/** Lets a request through, but holds its answer until `release`. */
const holdAnswer = (matches: (method: string, url: string) => boolean) => {
  const inner = globalThis.fetch; let release!: () => void; let arrive!: () => void; let used = false;
  const released = new Promise<void>((resolve) => { release = resolve; }); const arrived = new Promise<void>((resolve) => { arrive = resolve; });
  vi.stubGlobal("fetch", async (input: any, init?: RequestInit) => {
    const answer = await inner(input, init);
    if (!used && matches(init?.method || "GET", String(input?.url || input))) { used = true; arrive(); await released; }
    return answer;
  });
  return { arrived, release };
};

describe("what is really stored", () => {
  const cacheKey = `vb_transactions_cache:${user.id}`; const syncKey = `vb_tx_sync_v2:${user.id}`;

  it("an answer that arrives after the saved copy was cleared does not bring it back", async () => {
    const view = await open(); await importNow();
    const late = holdAnswer((method, url) => method === "GET" && url.includes("/transactions?"));
    const reload = app.refreshTransactionsNow(); await late.arrived; view.unmount();
    await local.db.exec("delete from public.transactions; delete from public.income; update public.users set google_sheets_config = null;");
    localStorage.removeItem(cacheKey); localStorage.removeItem(syncKey);
    late.release(); await reload;
    expect(localStorage.getItem(cacheKey)).toBeNull();
    await open(); expect((await importNow()).added).toBe(6); expect(await summary()).toHaveLength(4);
  });

  it("imports what was cleared on another device, even when this browser still has a copy", async () => {
    await open(); await importNow();
    // That device's clock is an hour behind, so its change does not look recent.
    await local.db.query("update public.transactions set deleted = true, source_id = null, updated_at = now() - interval '1 hour'");
    await app.refreshTransactionsNow(); expect(app.transactions).toHaveLength(4);
    expect((await importNow()).added).toBe(4); expect(await summary()).toHaveLength(4);
  });

  it("an edit here never puts older entries under another window's newer state", async () => {
    await open(); await importNow();
    localStorage.setItem(cacheKey, "[]"); localStorage.setItem(syncKey, JSON.stringify({ cursor: "2099-01-01T00:00:00.000Z", fullSyncAt: Date.now() }));
    await run(() => app.addTransaction({ date: "2025-01-02", vendor: "Kiosk", amount: 2, category_id: "", category_name: "Coffee", notes: "" }));
    expect(localStorage.getItem(cacheKey)).toBe("[]");
  });

  it("takes an import back and says so when the database holds less than planned", async () => {
    await open(); const { plan: made, next } = await run(() => plan());
    const lost = made.transactions[0].id;
    await local.db.exec(`create or replace function public.lose_row() returns trigger language plpgsql as $$ begin if new.id = '${lost}' then new.deleted := true; end if; return new; end $$; create trigger lose_row before update on public.transactions for each row execute function public.lose_row();`);
    try { await expect(run(() => app.importSheet(made, next))).rejects.toThrow(/Nothing was imported: 3 of 4 expenses were stored/); }
    finally { await local.db.exec("drop trigger lose_row on public.transactions; drop function public.lose_row();"); }
    expect(await summary()).toEqual([]); expect((await config()).pending).toBeNull(); expect(app.lastImport).toBeFalsy();
    await importNow(); expect(await summary()).toHaveLength(4);
  });

  it("does not say everything is up to date when stored rows went missing since the review", async () => {
    await open(); await importNow(); const { plan: made, next } = await run(() => plan());
    await local.db.query("update public.transactions set deleted = true, source_id = null");
    await expect(run(() => app.importSheet(made, next))).rejects.toThrow(/0 of 4 expenses were stored/);
  });
});

describe("two windows", () => {
  const minutes = (count: number) => new Date(Date.now() - count * 60_000).toISOString();

  it("a long import keeps renewing its time, so another window leaves it alone", async () => {
    await open(); let now = Date.now(); const clock = vi.spyOn(Date, "now").mockImplementation(() => now); const times: string[] = [];
    const inner = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: any, init?: RequestInit) => {
      const url = String(input?.url || input);
      // Every write of entries takes 50 seconds, so the whole import takes longer than two minutes.
      if (init?.method !== "GET" && /\/(transactions|income)\?/.test(url)) now += 50_000;
      if (url.includes("/users?") && init?.method === "PATCH") { const at = JSON.parse(String(init.body)).google_sheets_config?.pending?.at; if (at) times.push(at); }
      return inner(input, init);
    });
    const start = now; await importNow(); clock.mockRestore();
    expect(now - start).toBeGreaterThan(120_000); expect(times.length).toBeGreaterThan(2);
    times.slice(1).forEach((at, index) => expect(Date.parse(at) - Date.parse(times[index])).toBeLessThan(120_000));
    expect(await summary()).toHaveLength(4);
  });

  it("reads the time from the database before taking an import back", async () => {
    await open(); await importNow(); const before = await summary(); const { undo } = await config();
    // This window has not heard that the other one is still importing.
    await local.db.query("update public.users set google_sheets_config = jsonb_set(google_sheets_config, '{pending}', $1)", [JSON.stringify({ ...undo, at: minutes(0) })]);
    sheet = ownersLayout({ expenses: [...BASE, E("2025-01-09", "New Shop", 1)] });
    await expect(importNow()).rejects.toThrow("Another import is still running");
    expect(await summary()).toEqual(before);
  });

  it("stops without a trace when another window took the import back while this one slept", async () => {
    await open(); const { plan: made, next } = await run(() => plan());
    const slow = holdAnswer((method, url) => method === "POST" && url.includes("/income?")); const importing = run(() => app.importSheet(made, next)).then(() => "done", (error: Error) => error.message);
    await slow.arrived;
    await local.db.query("update public.users set google_sheets_config = jsonb_set(google_sheets_config, '{pending}', 'null')");
    slow.release();
    expect(await importing).toMatch(/another window took this import back/);
    expect(await summary()).toEqual([]); expect(await count("transactions", "source_id is not null")).toBe(0);
    await importNow(); expect(await summary()).toHaveLength(4);
  });
});

describe("spending or invested", () => {
  const kinds = async () => ((await local.db.query("select preferences from public.users limit 1")).rows[0] as any).preferences.categoryKinds;

  it("asks once, saves the sheet's answer, and a refresh never overwrites a choice made in the app", async () => {
    await open();
    const first = await importNow();
    expect(first.kindReview.map((item) => item.name)).toContain("Index fund");
    expect(app.preferences.categoryKinds).toMatchObject({ "index fund": { kind: "invested", by: "sheet" }, groceries: { kind: "spending", by: "sheet" } });
    expect((await plan()).plan.kindReview).toEqual([]);

    await run(() => app.updatePreferences({ categoryKinds: { ...app.preferences.categoryKinds, "index fund": { kind: "spending", by: "app" } } }));
    await run(() => app.refreshSheet());
    expect((await kinds())["index fund"]).toEqual({ kind: "spending", by: "app" });
    // Changing another setting leaves the choice alone.
    await run(() => app.updatePreferences({ baseCurrency: "USD" }));
    expect((await kinds())["index fund"]).toEqual({ kind: "spending", by: "app" });
  });

  it("saves a choice made on the review, and keeps it when the category is renamed", async () => {
    await open(); await importNow({ kindChoices: { travel: "invested" } });
    expect((await kinds()).travel).toEqual({ kind: "invested", by: "app" });
    await run(() => app.updateExpenseCategoryName(app.expenseCategories.find((item) => item.name === "Travel")!.id, "Trips"));
    expect((await kinds()).trips).toEqual({ kind: "invested", by: "app" });
    expect((await kinds()).travel).toBeUndefined();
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
