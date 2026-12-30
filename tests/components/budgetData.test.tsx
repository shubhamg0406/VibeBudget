/**
 * Runs the app's real data layer against the real database schema (see tests/support/localSupabase).
 * Google Sheets, Plaid and Teller are replaced by canned answers.
 */
import React from "react";
import { act, render, waitFor } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { makeSession, startLocalSupabase, type LocalSupabase, type LocalUser } from "../support/localSupabase";
import type { FirebaseContextType } from "../../src/contexts/SupabaseContext";
import type { GoogleSheetsSyncConfig, PlaidTransaction } from "../../src/types";

const user: LocalUser = { id: "11111111-1111-4111-8111-111111111111", email: "alice@example.com", name: "Alice" };
const realFetch = globalThis.fetch;

let local: LocalSupabase;
let context: typeof import("../../src/contexts/SupabaseContext");
let budget: FirebaseContextType;
/** Tab name to grid of cells; the first row is the heading. */
let sheet: Record<string, string[][]> = {};
let api: Record<string, (body: any) => unknown> = {};

const all = async (table: string, where = "true") =>
  (await local.db.query<any>(`select * from public.${table} where ${where} order by id`)).rows;
const live = (table: string) => all(table, "not deleted");

const fakeFetch = async (input: any, init?: RequestInit): Promise<Response> => {
  const url = String(input?.url || input);
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  if (url.startsWith(local.url)) return realFetch(input, init);
  if (url.startsWith("https://sheets.googleapis.com/")) {
    const range = decodeURIComponent(url.split("/values/")[1] || "");
    const [, tab, column, from, to] = range.match(/^'(.+)'!([A-Z])(\d+):[A-Z](\d*)$/) || [];
    if (!sheet[tab]) return json({ error: { message: `Unable to parse range: ${range}` } }, 400);
    const cells = sheet[tab].slice(Number(from) - 1, to ? Number(to) : undefined).map((row) => row[column.charCodeAt(0) - 65] || "");
    while (cells.length > 0 && !cells[cells.length - 1]) cells.pop(); // Google leaves out trailing blanks.
    return json({ values: cells.map((cell) => (cell ? [cell] : [])) });
  }
  if (api[url]) return json(await api[url](JSON.parse(String(init?.body || "{}"))));
  throw new Error(`Unexpected request to ${url}`);
};

const Probe = () => { budget = context.useFirebase(); return null; };
const open = async () => {
  const view = render(<context.SupabaseProvider><Probe /></context.SupabaseProvider>);
  await waitFor(() => { expect(budget.user?.uid).toBe(user.id); expect(budget.loading).toBe(false); }, { timeout: 5000 });
  return view;
};
const run = async <T,>(action: () => Promise<T>): Promise<T> => {
  let result!: T;
  await act(async () => { result = await action(); });
  return result;
};
const reopen = async (view: ReturnType<typeof render>) => { view.unmount(); return open(); };
const forgetCache = () => Object.keys(localStorage).filter((key) => key.startsWith("vb_")).forEach((key) => localStorage.removeItem(key));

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
  sheet = {}; api = {};
  vi.stubGlobal("fetch", vi.fn(fakeFetch));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const expenseHeader = ["Date", "Vendor", "Amount", "Category", "Notes"];
const incomeHeader = ["Date", "Source", "Amount", "Category", "Notes"];
const drafts = (names: string[]) => Object.fromEntries(names.map((name, index) => [name, { startCell: `${"ABCDE"[index]}1`, endCell: "", noEnd: true }]));
const sheetConfig = {
  spreadsheetId: "sheet-1", spreadsheetUrl: "https://docs.google.com/spreadsheets/d/sheet-1/edit", spreadsheetTitle: "Budget",
  expensesSheetName: "Expenses", incomeSheetName: "Income",
  expenseMapping: { date: "Date", vendor: "Vendor", amount: "Amount", category: "Category", notes: "Notes" },
  incomeMapping: { date: "Date", source: "Source", amount: "Amount", category: "Category", notes: "Notes" },
  expenseRangeDrafts: drafts(["date", "vendor", "amount", "category", "notes"]), incomeRangeDrafts: drafts(["date", "source", "amount", "category", "notes"]),
  autoSync: false, syncIntervalSeconds: 30,
} as unknown as GoogleSheetsSyncConfig;

describe("accounts and entries", () => {
  it("creates a profile and default categories on first sign-in", async () => {
    await open();
    expect(budget.expenseCategories).toHaveLength(23);
    expect(await live("categories")).toHaveLength(23);
    expect(await all("users")).toHaveLength(1);
  });

  it("stores, edits and deletes entries, and still has them after a reload", async () => {
    let view = await open();
    const food = budget.expenseCategories.find((item) => item.name === "Groceries")!;
    await run(() => budget.addTransaction({ date: "2026-12-01", vendor: "Shop", amount: 10, category_id: food.id, category_name: food.name, notes: "first" }));
    await run(() => budget.addTransaction({ date: "2026-12-02", vendor: "Other", amount: 5, category_id: food.id, category_name: food.name, notes: "" }));
    await run(() => budget.addIncome({ date: "2026-12-01", source: "Work", amount: 100, category: "Job", notes: "" }));
    await run(() => budget.updateTransaction(budget.transactions[0].id, { amount: 12 }));
    await run(() => budget.deleteTransaction(budget.transactions[1].id));
    view = await reopen(view);
    expect(budget.transactions.map((item) => [item.vendor, item.amount, item.notes])).toEqual([["Shop", 12, "first"]]);
    expect(budget.income).toHaveLength(1);
    forgetCache();
    await reopen(view);
    expect(budget.transactions).toHaveLength(1);
  });

  it("reports a failed save and does not show the entry", async () => {
    await open();
    local.failNext(/POST \/rest\/v1\/transactions/);
    await expect(run(() => budget.addTransaction({ date: "2026-12-01", vendor: "Shop", amount: 10, category_id: "x", category_name: "Misc.", notes: "" }))).rejects.toThrow("simulated outage");
    expect(budget.transactions).toEqual([]);
  });

  it("loads more than the 1,000 rows that one request can return", async () => {
    const view = await open();
    await local.db.query(`insert into public.transactions (id, user_id, date, vendor, amount, category_id, category_name)
      select 'bulk-' || n, $1, '2026-01-01', 'Shop ' || n, 1, 'c', 'Misc.' from generate_series(1, 2345) n`, [user.id]);
    forgetCache();
    await reopen(view);
    expect(budget.transactions).toHaveLength(2345);
  });

  it("picks up changes and deletions made on another device", async () => {
    const view = await open();
    await run(() => budget.addTransaction({ date: "2026-12-01", vendor: "Keep", amount: 1, category_id: "c", category_name: "Misc.", notes: "" }));
    await run(() => budget.addTransaction({ date: "2026-12-01", vendor: "Remove", amount: 1, category_id: "c", category_name: "Misc.", notes: "" }));
    await reopen(view);
    await local.db.exec("update public.transactions set deleted = true, updated_at = now() where vendor = 'Remove'; update public.transactions set amount = 9, updated_at = now() where vendor = 'Keep'");
    await run(() => budget.refreshTransactionsNow());
    expect(budget.transactions.map((item) => [item.vendor, item.amount])).toEqual([["Keep", 9]]);
  });

  it("renames a category on its entries, and updates a target when the name exists", async () => {
    await open();
    const food = budget.expenseCategories.find((item) => item.name === "Groceries")!;
    await run(() => budget.addTransaction({ date: "2026-12-01", vendor: "Shop", amount: 1, category_id: food.id, category_name: food.name, notes: "" }));
    await run(() => budget.updateExpenseCategoryName(food.id, "Food"));
    expect((await all("transactions"))[0].category_name).toBe("Food");
    await run(() => budget.addExpenseCategory("Food", 300));
    expect(budget.expenseCategories.filter((item) => item.name === "Food")).toEqual([expect.objectContaining({ id: food.id, target_amount: 300 })]);
  });

  it("adds due recurring entries once", async () => {
    let view = await open();
    await run(() => budget.createRecurringRule({ type: "expense", amount: 900, vendor: "Landlord", category_name: "Rent", category_id: "rent", day_of_month: 1, start_date: "2026-11-01", last_generated_month: "", is_active: true } as any));
    sessionStorage.clear();
    view = await reopen(view);
    await waitFor(() => expect(budget.transactions.length).toBeGreaterThan(0));
    const count = budget.transactions.length;
    sessionStorage.clear();
    await reopen(view);
    await run(() => budget.generateRecurringTransactions());
    expect(budget.transactions).toHaveLength(count);
    expect(await live("transactions")).toHaveLength(count);
  });

  it("imports the same CSV again after a wipe", async () => {
    const view = await open();
    const csv = "Date,Vendor,Amount,Category,Notes\n2026-12-01,Shop,10,Groceries,\n2026-12-01,Shop,10,Groceries,\n2026-12-02,\"Quoted, name\",5,Groceries,\"two\nlines\"";
    const load = () => run(() => budget.commitImport(budget.previewImport("csv", csv, { type: "expenses", hasHeader: true })));
    expect(await load()).toMatchObject({ imported: 3 });
    expect(await load()).toMatchObject({ imported: 0 });
    await run(() => budget.wipeData("expenses"));
    expect(await load()).toMatchObject({ imported: 3 });
    forgetCache();
    await reopen(view);
    expect(budget.transactions.map((item) => item.vendor).sort()).toEqual(["Quoted, name", "Shop", "Shop"]);
  });

  it("imports category targets", async () => {
    await open();
    await run(() => budget.importData("expenseCategories", [["Groceries", 450], ["Pets", 60]], true));
    const targets = Object.fromEntries((await live("categories")).map((row) => [row.name, Number(row.target_amount)]));
    expect(targets).toMatchObject({ Groceries: 450, Pets: 60 });
  });

  it("leaves nothing behind for the next person after sign-out", async () => {
    await open();
    await run(() => budget.addTransaction({ date: "2026-12-01", vendor: "Private shop", amount: 1, category_id: "c", category_name: "Misc.", notes: "" }));
    sessionStorage.setItem(`vibebudget-ai-chat:${user.id}`, "Private shop question");
    await run(() => budget.logout());
    await waitFor(() => expect(budget.user).toBeNull());
    expect(budget.transactions).toEqual([]);
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain("Private shop");
  });
});

describe("deleting the account", () => {
  it("clears saved sheets, history and chat from the browser", async () => {
    api["/api/account/delete"] = () => ({ success: true });
    await open();
    localStorage.setItem("settings_google_sheets_draft_url_v1", "x");
    localStorage.setItem("googleSheetImport_shared", "{}");
    sessionStorage.setItem(`vibebudget-ai-chat:${user.id}`, "x");
    await run(() => budget.deleteAccount());
    await waitFor(() => expect(budget.user).toBeNull());
    expect(Object.keys({ ...localStorage, ...sessionStorage }).filter((key) => /sheet|chat|vb_tr/i.test(key))).toEqual([]);
  });
});

describe("Google Sheets", () => {
  const start = async () => {
    sheet = {
      Expenses: [expenseHeader,
        ["12/01/2026", "Shop", "$1,010.50", "Groceries", ""],
        ["12/02/2026", "Cafe", "4.50", "Coffee", "x"],
        ["12/02/2026", "Cafe", "4.50", "Coffee", "x"],
        [], [], [], [],
        ["12/03/2026", "Late row", "7", "Groceries", ""],
        ["soon", "Bad date", "7", "Groceries", ""]],
      Income: [incomeHeader, ["12/01/2026", "Work", "2000", "Job", ""]],
    };
    const view = await open();
    await run(() => budget.saveGoogleSheetsConfig(sheetConfig));
    return view;
  };

  it("imports every row once, past blank rows, keeping repeats and new categories", async () => {
    await start();
    expect(await run(() => budget.syncGoogleSheets("pull"))).toMatchObject({ fetched: 6, imported: 5, duplicateSkipped: 0, invalidSkipped: 1 });
    expect(budget.transactions.map((item) => [item.date, item.vendor, item.amount, item.category_name]).sort()).toEqual([
      ["2026-12-01", "Shop", 1010.5, "Groceries"], ["2026-12-02", "Cafe", 4.5, "Coffee"], ["2026-12-02", "Cafe", 4.5, "Coffee"], ["2026-12-03", "Late row", 7, "Groceries"],
    ]);
    expect(budget.income).toHaveLength(1);
    expect(budget.expenseCategories.some((item) => item.name === "Coffee")).toBe(true);
    expect(await run(() => budget.syncGoogleSheets("pull"))).toMatchObject({ imported: 0, duplicateSkipped: 5 });
  });

  it("adds only what is new after the sheet is sorted and extended, keeping edits made in the app", async () => {
    const view = await start();
    await run(() => budget.syncGoogleSheets("pull"));
    const shop = budget.transactions.find((item) => item.vendor === "Shop")!;
    await run(() => budget.updateTransaction(shop.id, { notes: "edited in the app", amount: 1000 }));
    await run(() => budget.deleteTransaction(budget.transactions.find((item) => item.vendor === "Late row")!.id));
    sheet.Expenses = [expenseHeader, ["11/01/2026", "Backdated", "3", "Groceries", ""], ...sheet.Expenses.slice(1).reverse()];
    await reopen(view);
    expect(await run(() => budget.syncGoogleSheets("pull"))).toMatchObject({ imported: 1 });
    expect(budget.transactions.map((item) => item.vendor).sort()).toEqual(["Backdated", "Cafe", "Cafe", "Shop"]);
    expect(budget.transactions.find((item) => item.id === shop.id)).toMatchObject({ notes: "edited in the app", amount: 1000 });
  });

  it("recognises rows pulled by an older version under another id", async () => {
    const view = await start();
    await local.db.query(`insert into public.transactions (id, user_id, date, vendor, amount, category_id, category_name, notes, import_source, source_id)
      values ('old', $1, '2026-12-01', 'Shop', 1010.5, 'c', 'Groceries', '', 'google_sheet', 'google_sheet-row-2')`, [user.id]);
    forgetCache();
    await reopen(view);
    await run(() => budget.syncGoogleSheets("pull"));
    expect(budget.transactions.filter((item) => item.vendor === "Shop")).toHaveLength(1);
  });

  it("reconciles: offers to remove rows that changed in the sheet, and only when asked", async () => {
    await start();
    await run(() => budget.syncGoogleSheets("pull"));
    await run(() => budget.addTransaction({ date: "2026-12-05", vendor: "By hand", amount: 1, category_id: "c", category_name: "Misc.", notes: "" }));
    sheet.Expenses[1][2] = "999";
    const preview = await run(() => budget.previewGoogleSheetsPull("full_reconcile"));
    expect(preview.missingFromSheet?.transactions.map((item) => [item.vendor, item.amount])).toEqual([["Shop", 1010.5]]);
    const picked = preview.batch.records.filter((record) => record.status === "new").map((record) => record.id);
    await run(() => budget.commitGoogleSheetsPullPreview(preview, picked, true));
    expect(budget.transactions.map((item) => [item.vendor, item.amount]).sort()).toEqual([["By hand", 1], ["Cafe", 4.5], ["Cafe", 4.5], ["Late row", 7], ["Shop", 999]]);
  });

  it("does not offer to delete everything when a tab is empty", async () => {
    await start();
    await run(() => budget.syncGoogleSheets("pull"));
    sheet.Expenses = [expenseHeader];
    expect((await run(() => budget.previewGoogleSheetsPull("full_reconcile"))).missingFromSheet?.transactions).toEqual([]);
  });

  it("keeps the saved sheet after a reload, and records failures", async () => {
    const view = await start();
    delete sheet.Income;
    await expect(run(() => budget.syncGoogleSheets("pull"))).rejects.toThrow(/Income/);
    expect(budget.transactions).toEqual([]);
    await reopen(view);
    expect(budget.googleSheetsConfig).toMatchObject({ spreadsheetId: "sheet-1", expensesSheetName: "Expenses", lastError: expect.stringContaining("Income") });
  });

  it("refreshes a saved one-time import without duplicating a pull of the same sheet", async () => {
    await start();
    await run(() => budget.syncGoogleSheets("pull"));
    expect(await run(() => budget.upsertGoogleSheetRows("expenses", [["12/01/2026", "Shop", "1010.50", "Groceries", ""], ["12/09/2026", "New", "2", "Groceries", ""]])))
      .toEqual({ imported: 1, updated: 1, skipped: 0 });
  });
});

describe("bank feeds", () => {
  const plaidTx = (transactionId: string, amount: number, direction: "in" | "out", category: string[]): PlaidTransaction => ({
    transactionId, accountId: "a", accountName: "Chequing", date: "2026-12-29", name: transactionId, merchantName: transactionId, amount, direction, currency: "CAD", category, pending: false,
  });

  it("connects Plaid, syncs both directions, applies corrections and never re-adds deleted rows", async () => {
    let page: any;
    const sent: any[] = [];
    api["/api/plaid"] = (body) => {
      sent.push(body);
      if (body.action === "exchange") return { itemId: "item", institutionName: "Bank", encryptedAccessToken: "sealed" };
      if (body.action === "accounts") return { accounts: [] };
      return page;
    };
    const view = await open();
    act(() => budget.setPlaidCredentials({ clientId: "id", secret: "very-secret", environment: "sandbox" }));
    await run(() => budget.connectPlaid("public"));
    page = { added: [plaidTx("store", 20, "out", ["FOOD_AND_DRINK", "FOOD_AND_DRINK_GROCERIES"]), plaidTx("store-2", 20, "out", ["OTHER"]), plaidTx("salary", 3000, "in", ["INCOME", "INCOME_WAGES"])], modified: [], removed: [], nextCursor: "c1" };
    expect(await run(() => budget.syncPlaidTransactions())).toMatchObject({ imported: 3 });
    expect(budget.transactions.map((item) => [item.vendor, item.category_name, item.currency])).toEqual([["store", "Groceries", "CAD"], ["store-2", "Misc.", "CAD"]]);
    expect(budget.income).toEqual([expect.objectContaining({ source: "salary", category: "Job" })]);

    await run(() => budget.deleteTransaction(budget.transactions[1].id));
    page = { added: page.added, modified: [plaidTx("store", 25, "out", [])], removed: ["salary"], nextCursor: "c2" };
    page.added = page.added.slice(0, 2);
    expect(await run(() => budget.syncPlaidTransactions())).toMatchObject({ imported: 0 });
    expect(sent.at(-1).cursor).toBe("c1");
    expect(budget.transactions.map((item) => [item.vendor, item.amount])).toEqual([["store", 25]]);
    expect(budget.income).toEqual([]);

    view.unmount();
    sessionStorage.clear(); // Closing the tab.
    await open();
    expect(budget.plaidConnection?.syncCursor).toBe("c2");
    expect(JSON.stringify(await all("users"))).not.toContain("very-secret");
    await expect(run(() => budget.syncPlaidTransactions())).rejects.toThrow(/Enter your Plaid/);
  });

  it("does not move the Plaid cursor when saving fails", async () => {
    api["/api/plaid"] = (body) => body.action === "exchange" ? { itemId: "i", encryptedAccessToken: "sealed" }
      : body.action === "accounts" ? { accounts: [] } : { added: [plaidTx("store", 20, "out", [])], modified: [], removed: [], nextCursor: "c1" };
    await open();
    act(() => budget.setPlaidCredentials({ clientId: "id", secret: "s", environment: "sandbox" }));
    await run(() => budget.connectPlaid("public"));
    local.failNext(/POST \/rest\/v1\/transactions/);
    await expect(run(() => budget.syncPlaidTransactions())).rejects.toThrow();
    expect(budget.plaidConnection?.syncCursor).toBeUndefined();
    expect(await run(() => budget.syncPlaidTransactions())).toMatchObject({ imported: 1 });
  });

  it("connects Teller and keeps the old sync date when one account fails", async () => {
    const tx = { transactionId: "t1", accountId: "a", accountName: "Card", date: "2026-12-29", description: "SQ *CAFE", amount: 4, direction: "out", currency: "USD", type: "card_payment", status: "posted", details: { category: "dining", counterparty: "Cafe" } };
    let errors = [{ account: "Savings", error: "login needed" }];
    api["/api/teller"] = (body) => body.action === "connect" ? { accounts: [], encryptedAccessToken: "sealed" } : { transactions: [tx], errors };
    await open();
    act(() => budget.setTellerCredentials({ applicationId: "app", certificate: "", privateKey: "", environment: "sandbox" }));
    await run(() => budget.connectTeller({ accessToken: "raw-teller-token", user: { id: "u" }, enrollment: { id: "e", institution: { name: "Bank" } } } as any));
    expect(JSON.stringify(await all("users"))).not.toContain("raw-teller-token");
    expect(await run(() => budget.syncTellerTransactions())).toMatchObject({ imported: 1 });
    expect(budget.transactions[0]).toMatchObject({ vendor: "Cafe", category_name: "Going out food" });
    expect(budget.tellerError).toContain("Savings");
    expect(budget.tellerConnection?.lastSyncAt).toBeUndefined();
    errors = [];
    expect(await run(() => budget.syncTellerTransactions())).toMatchObject({ imported: 0 });
    expect(budget.tellerConnection?.lastSyncAt).toBeDefined();
  });
});
