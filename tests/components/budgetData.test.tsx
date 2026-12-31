/**
 * Runs the app's real data layer against the real database schema (see tests/support/localSupabase).
 * Google Sheets, Plaid and Teller are replaced by canned answers.
 */
import React from "react";
import { act, render, waitFor } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { makeSession, startLocalSupabase, type LocalSupabase, type LocalUser } from "../support/localSupabase";
import type { FirebaseContextType } from "../../src/contexts/SupabaseContext";
import type { PlaidTransaction } from "../../src/types";
import { insurance, trip } from "../utils/costs";

const user: LocalUser = { id: "11111111-1111-4111-8111-111111111111", email: "alice@example.com", name: "Alice" };
const realFetch = globalThis.fetch;

let local: LocalSupabase;
let context: typeof import("../../src/contexts/SupabaseContext");
let budget: FirebaseContextType;
let api: Record<string, (body: any) => unknown> = {};

const all = async (table: string, where = "true") =>
  (await local.db.query<any>(`select * from public.${table} where ${where} order by id`)).rows;
const live = (table: string) => all(table, "not deleted");

const fakeFetch = async (input: any, init?: RequestInit): Promise<Response> => {
  const url = String(input?.url || input);
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  if (url.startsWith(local.url)) return realFetch(input, init);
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
}, 120_000); // Starting the database is slow on a busy machine.
afterAll(async () => { vi.unstubAllEnvs(); await local.close(); });

beforeEach(async () => {
  await local.db.exec("delete from public.users; delete from auth.users;");
  await local.addUser(user);
  localStorage.clear(); sessionStorage.clear();
  localStorage.setItem("sb-127-auth-token", JSON.stringify(makeSession(user)));
  localStorage.setItem("vibebudgetGoogleAccessToken", "sheet-token");
  localStorage.setItem("vibebudgetGoogleAccessTokenExpiresAt", String(Date.now() + 3_600_000));
  api = {};
  vi.stubGlobal("fetch", vi.fn(fakeFetch));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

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

  it("changes, deletes and restores many entries at once, as the same rows", async () => {
    const view = await open();
    const food = budget.expenseCategories.find((item) => item.name === "Groceries")!;
    for (const vendor of ["A", "B", "C"]) await run(() => budget.addTransaction({ date: "2026-12-01", vendor, amount: 10, category_id: food.id, category_name: food.name, notes: "" }));
    await run(() => budget.addIncome({ date: "2026-12-01", source: "Work", amount: 100, category: "Job", notes: "" }));
    const [a, b] = budget.transactions; const [work] = budget.income; const before = [await all("transactions"), await all("income")];
    const refs = [{ type: "expense" as const, id: a.id }, { type: "expense" as const, id: b.id }, { type: "income" as const, id: work.id }];

    local.failNext(/PATCH \/rest\/v1\/income/);
    // Caught inside, because React's act drops the screen updates of an action that throws.
    const problem = await run(() => budget.deleteEntries(refs).then(() => null, (error: Error) => error.message));
    expect(problem).toMatch("simulated outage");
    expect(budget.transactions.map((item) => item.vendor)).toEqual(["C"]); expect(budget.income).toHaveLength(1);
    await run(() => budget.deleteEntries(refs));
    expect(budget.income).toEqual([]); expect(await live("transactions")).toHaveLength(1);

    await run(() => budget.restoreEntries({ expenses: [a, b], income: [work] }));
    const untimed = (rows: any[]) => rows.map(({ updated_at, ...row }) => row);
    expect([untimed(await all("transactions")), untimed(await all("income"))]).toEqual(before.map(untimed));
    expect(budget.transactions).toHaveLength(3); expect(budget.income).toHaveLength(1);

    const travel = budget.expenseCategories.find((item) => item.name !== "Groceries")!;
    await run(() => budget.setEntriesCategory(refs.slice(0, 2), { id: travel.id, name: travel.name }));
    await reopen(view);
    expect(budget.transactions.filter((item) => item.category_id === travel.id && item.category_name === travel.name)).toHaveLength(2);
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

  it("keeps settings and costs that another device saved in the meantime", async () => {
    await open();
    const saved = async () => (await local.db.query<any>("select preferences from public.users limit 1")).rows[0].preferences;
    const other = async (change: object) => local.db.query("update public.users set preferences = $1", [JSON.stringify({ ...(await saved()), ...change })]);
    await run(() => budget.updatePreferences({ setAside: [insurance()] }));
    // The other device adds a trip and hides a bill. This one does not know yet.
    await other({ setAside: [insurance(), trip()], notRegular: ["spent|gym"] });
    await run(() => budget.updatePreferences({ setAside: [insurance({ amount: 1200, updated: "2026-12-05T00:00:00Z" })] }));
    expect((await saved()).setAside.map((item: any) => [item.id, item.amount])).toEqual([["ins", 1200], ["trip", 2000]]); expect((await saved()).notRegular).toEqual(["spent|gym"]);
    expect(budget.preferences.setAside).toHaveLength(2);
    // An older change from here does not undo a newer one from there.
    await other({ setAside: [insurance({ amount: 1300, updated: "2026-12-09T00:00:00Z" }), trip()] });
    await run(() => budget.updatePreferences({ coreNoticeRead: true })); expect((await saved()).setAside[0].amount).toBe(1300);
    // Two changes at once are both saved.
    await run(() => Promise.all([budget.updatePreferences({ countAsBill: ["spent|farm"] }), budget.updateSingleExchangeRate("USD", { rateToBase: 1.4 }), budget.updateSingleExchangeRate("EUR", { rateToBase: 1.5 })]));
    expect(await saved()).toMatchObject({ countAsBill: ["spent|farm"], coreNoticeRead: true, exchangeRates: [{ currency: "USD", rateToBase: 1.4 }, { currency: "EUR", rateToBase: 1.5 }] });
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

  it.each([["expense", "deleteExpenseCategories", "expenseCategories", "categories"], ["income", "deleteIncomeCategories", "incomeCategories", "income_categories"]] as const)("deletes all %s categories for good, on every device", async (kind, type, list, table) => {
    let view = await open(); expect(budget[list].length).toBeGreaterThan(5);
    await run(() => budget.wipeData(type)); expect(budget[list]).toEqual([]);
    view = await reopen(view); expect(budget[list]).toEqual([]);
    // Another device: nothing is remembered in the browser.
    const session = localStorage.getItem("sb-127-auth-token")!; view.unmount(); localStorage.clear(); sessionStorage.clear(); localStorage.setItem("sb-127-auth-token", session);
    await open(); expect(budget[list]).toEqual([]); expect(await live(table)).toHaveLength(0);
    // Adding an entry without a category works, and creates only the one it needs.
    if (kind === "expense") await run(() => budget.addTransaction({ date: "2026-12-01", vendor: "Shop", amount: 1, category_id: "", category_name: "", notes: "" } as any));
    else await run(() => budget.addIncome({ date: "2026-12-01", source: "Work", amount: 1, category: "Other", notes: "" }));
    expect(budget[list].map((item) => item.name)).toEqual([kind === "expense" ? "Misc." : "Other"]);
    const [entry] = await live(kind === "expense" ? "transactions" : "income");
    expect(entry.category_id).toBe(budget[list][0].id);
  });

  it("moves entries to Misc. or Other when all categories are deleted, also ones from another device", async () => {
    const view = await open();
    const food = budget.expenseCategories.find((item) => item.name === "Groceries")!;
    await run(() => budget.addTransaction({ date: "2026-12-01", vendor: "Shop", amount: 1, category_id: food.id, category_name: food.name, notes: "" }));
    await run(() => budget.addIncome({ date: "2026-12-01", source: "Work", amount: 100, category: "Job", notes: "" }));
    await local.db.query("insert into public.transactions (id, user_id, date, vendor, amount, category_id, category_name) values ('elsewhere', $1, '2026-12-02', 'Far shop', 2, 'x', 'Holiday')", [user.id]);
    await local.db.query("insert into public.categories (id, user_id, name, target_amount) values ('x', $1, 'Holiday', 9)", [user.id]);
    await run(() => budget.wipeData("deleteExpenseCategories")); await run(() => budget.wipeData("deleteIncomeCategories"));
    const check = async () => {
      expect(budget.expenseCategories).toEqual([expect.objectContaining({ name: "Misc.", target_amount: 0 })]); expect(budget.incomeCategories).toEqual([expect.objectContaining({ name: "Other" })]);
      expect(budget.transactions.map((item) => [item.vendor, item.category_name, item.category_id === budget.expenseCategories[0].id]).sort()).toEqual([["Far shop", "Misc.", true], ["Shop", "Misc.", true]]);
      expect(budget.income[0]).toMatchObject({ category: "Other", category_id: budget.incomeCategories[0].id });
    };
    await check(); forgetCache(); await reopen(view); await check();
  });

  it("goes back to the starting categories and keeps the ones that entries use", async () => {
    await open();
    await run(() => budget.addExpenseCategory("Pets", 60)); await run(() => budget.addExpenseCategory("Unused", 5)); await run(() => budget.addExpenseCategory("Groceries", 400));
    const [pets, food] = ["Pets", "Groceries"].map((name) => budget.expenseCategories.find((item) => item.name === name)!);
    for (const item of [pets, food]) await run(() => budget.addTransaction({ date: "2026-12-01", vendor: "Shop", amount: 1, category_id: item.id, category_name: item.name, notes: "" }));
    await run(() => budget.wipeData("expenseCategories"));
    expect(budget.expenseCategories).toHaveLength(24); expect(budget.expenseCategories.every((item) => item.target_amount === 0)).toBe(true);
    expect(budget.expenseCategories.map((item) => item.id)).toEqual(expect.arrayContaining([pets.id, food.id])); expect(await live("categories")).toHaveLength(24);
  });

  it("shows the starting list to an account that never stored categories", async () => {
    const view = await open(); await local.db.exec("delete from public.categories; delete from public.income_categories"); await reopen(view);
    expect(budget.expenseCategories).toHaveLength(23); expect(budget.incomeCategories).toHaveLength(6);
  });

  it("gives a recurring entry its category back when that was deleted", async () => {
    let view = await open(); const rent = budget.expenseCategories.find((item) => item.name === "Rent")!;
    await run(() => budget.createRecurringRule({ type: "expense", amount: 900, vendor: "Landlord", category_name: "Rent", category_id: rent.id, day_of_month: 1, start_date: "2026-11-01", last_generated_month: "", is_active: true } as any));
    await run(() => budget.wipeData("deleteExpenseCategories")); sessionStorage.clear(); view = await reopen(view);
    await waitFor(() => expect(budget.transactions.length).toBeGreaterThan(0));
    expect(budget.expenseCategories.map((item) => item.name)).toEqual(["Rent"]); expect(budget.transactions.every((item) => item.category_id === budget.expenseCategories[0].id)).toBe(true);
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
