import fs from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { callRoute } from "../support/callRoute";
import { SERVICE_ROLE_KEY, startLocalSupabase, type LocalSupabase, type LocalUser } from "../support/localSupabase";
import { resetMemoryCounters } from "../../src/server/rateLimit";
import chat from "../../api/chat";
import deleteAccount from "../../api/account/delete";
import extract from "../../api/import/extract-transactions";
import commitOcr from "../../api/import/commit-ocr";
import keepAlive from "../../api/cron/keep-alive";
import fx from "../../api/fx";
import plaid from "../../api/plaid";
import plaidLinkToken from "../../api/plaid/create_link_token";
import teller from "../../api/teller";
import deleteBatch from "../../api/transactions/delete-batch";
import detectDuplicates from "../../api/transactions/detect-duplicates";

const alice: LocalUser = { id: "11111111-1111-4111-8111-111111111111", email: "alice@example.com" };
const bob: LocalUser = { id: "22222222-2222-4222-8222-222222222222", email: "bob@example.com" };
const question = { messages: [{ role: "user", content: "How much did I spend?" }] };

let local: LocalSupabase;
const realFetch = globalThis.fetch;
const aiRequests: Array<{ url: string; body: any }> = [];
let aiReply = "All good.";

const rows = async <T = any>(sql: string, params: unknown[] = []) => (await local.db.query<T>(sql, params)).rows;
const seedUser = async (user: LocalUser) => {
  await local.addUser(user);
  await rows("insert into public.users (id, budget_id, email) values ($1::uuid, $1::text, $2)", [user.id, user.email]);
  await rows("insert into public.categories (id, user_id, name, target_amount) values ('food', $1, 'Groceries', 400)", [user.id]);
  await rows("insert into public.transactions (id, user_id, date, vendor, amount, category_id, category_name) values ('t1', $1, '2026-12-01', $2, 12.5, 'food', 'Groceries')", [user.id, `Shop of ${user.email}`]);
};

beforeAll(async () => { local = await startLocalSupabase(); });
afterAll(async () => { await local.close(); });

beforeEach(async () => {
  await local.db.exec("delete from auth.users; delete from public.users; delete from public.api_usage;");
  await seedUser(alice);
  await seedUser(bob);
  vi.stubEnv("VITE_SUPABASE_URL", local.url);
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", SERVICE_ROLE_KEY);
  vi.stubEnv("GEMINI_API_KEY", "server-key");
  vi.stubEnv("CRON_SECRET", "cron-secret");
  aiRequests.length = 0; aiReply = "All good.";
  resetMemoryCounters();
  // Only the local database is reachable. Everything else is a canned AI answer.
  vi.stubGlobal("fetch", vi.fn(async (input: any, init?: RequestInit) => {
    const url = String(input?.url || input);
    if (url.startsWith(local.url)) return realFetch(input, init);
    aiRequests.push({ url, body: JSON.parse(String(init?.body || "{}")) });
    return new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: aiReply }] } }], choices: [{ message: { content: aiReply } }],
    }), { status: 200 });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("every api route", () => {
  const routes: Record<string, { handler: (req: any, res: any) => unknown; method: string; body?: unknown }> = {
    "chat.ts": { handler: chat, method: "POST", body: question },
    "account/delete.ts": { handler: deleteAccount, method: "DELETE" },
    "import/extract-transactions.ts": { handler: extract, method: "POST", body: { files: [] } },
    "import/commit-ocr.ts": { handler: commitOcr, method: "POST", body: { rows: [] } },
    "fx.ts": { handler: fx, method: "GET" },
    "plaid.ts": { handler: plaid, method: "POST", body: { action: "accounts" } },
    "plaid/create_link_token.ts": { handler: plaidLinkToken, method: "POST", body: {} },
    "teller.ts": { handler: teller, method: "POST", body: { action: "accounts" } },
    "transactions/delete-batch.ts": { handler: deleteBatch, method: "POST", body: { ids: ["t1"] } },
    "transactions/detect-duplicates.ts": { handler: detectDuplicates, method: "POST", body: { transactions: [] } },
  };
  // Not user routes: the cron has its own secret, and setup status only reports yes/no flags.
  const exceptions = ["cron/keep-alive.ts", "setup/status.ts"];

  it("is covered by this list, so a new route cannot skip these checks", () => {
    const files = fs.readdirSync(path.resolve("api"), { recursive: true }).map(String).filter((file) => file.endsWith(".ts")).sort();
    expect(files).toEqual([...Object.keys(routes), ...exceptions].sort());
    expect(files.length, "Vercel Hobby allows 12 functions").toBeLessThanOrEqual(12);
  });

  it.each(Object.entries(routes))("%s rejects a missing or made-up token", async (_file, { handler, method, body }) => {
    expect((await callRoute(handler, { method, body })).status).toBe(401);
    expect((await callRoute(handler, { method, body, token: "made-up" })).status).toBe(401);
    expect((await callRoute(handler, { method, body, headers: { "x-user-id": alice.id } })).status).toBe(401);
    expect((await callRoute(handler, { method: "PUT", body, user: alice })).status).toBe(405);
    expect(aiRequests).toHaveLength(0);
  });

  it("answers the Android app's preflight, and no other site's", async () => {
    const native = await callRoute(chat, { method: "OPTIONS", headers: { origin: "https://localhost" } });
    expect(native.status).toBe(204);
    expect(native.headers["Access-Control-Allow-Origin"]).toBe("https://localhost");
    const other = await callRoute(chat, { method: "OPTIONS", headers: { origin: "https://evil.example" } });
    expect(other.headers["Access-Control-Allow-Origin"]).toBeUndefined();
  });
});

describe("AI routes", () => {
  it("answer from the signed-in user's own data", async () => {
    const result = await callRoute(chat, { user: alice, body: { ...question, uid: bob.id } });
    expect(result).toMatchObject({ status: 200, body: { reply: "All good." } });
    const prompt = JSON.stringify(aiRequests[0].body);
    expect(prompt).toContain("Shop of alice@example.com");
    expect(prompt).not.toContain("bob@example.com");
  });

  it("stop at the daily limit per user, and at the total for everyone", async () => {
    vi.stubEnv("AI_CHAT_DAILY_LIMIT_PER_USER", "2");
    vi.stubEnv("AI_CHAT_DAILY_LIMIT_TOTAL", "3");
    const ask = (user: LocalUser) => callRoute(chat, { user, body: question });
    expect([(await ask(alice)).status, (await ask(alice)).status]).toEqual([200, 200]);
    const overUser = await ask(alice);
    expect(overUser).toMatchObject({ status: 429, body: { error: expect.stringContaining("your own key") } });
    expect((await ask(bob)).status).toBe(200);
    expect((await ask(bob)).status).toBe(429);
    expect(aiRequests).toHaveLength(3);
  });

  it("do not count requests on the user's own key against the shared allowance", async () => {
    vi.stubEnv("AI_CHAT_DAILY_LIMIT_PER_USER", "0");
    const aiConfig = { provider: "gemini", model: "gemini-2.5-flash", apiKey: "my-own-key" };
    expect((await callRoute(chat, { user: alice, body: question })).status).toBe(429);
    expect((await callRoute(chat, { user: alice, body: { ...question, aiConfig } })).status).toBe(200);
  });

  it("hold the limit when requests arrive together", async () => {
    vi.stubEnv("AI_CHAT_DAILY_LIMIT_PER_USER", "3");
    const results = await Promise.all(Array.from({ length: 8 }, () => callRoute(chat, { user: alice, body: question })));
    expect(results.filter((result) => result.status === 200)).toHaveLength(3);
  });

  it("refuse to run when the usage counter is broken", async () => {
    local.failNext(/rpc\/consume_api_quota/);
    expect((await callRoute(chat, { user: alice, body: question })).status).toBe(503);
    expect(aiRequests).toHaveLength(0);
  });

  it("validate document uploads before calling the provider", async () => {
    const upload = (body: unknown) => callRoute(extract, { user: alice, body });
    expect((await upload({ files: [] })).body.error).toContain("non-empty array");
    aiReply = JSON.stringify([{ date: "2026-12-02", merchant: "Cafe", amount: 4.5, category: "Groceries", confidence: 0.9 }]);
    const result = await upload({ files: [{ name: "receipt.png", type: "image/png", content: "aGk=" }], targetType: "expenses", categories: ["Groceries"] });
    expect(result.status).toBe(200);
    expect(result.body.candidates[0]).toMatchObject({ merchant: "Cafe", amount: 4.5 });
  });
});

describe("a deployment that goes live before migration 005 is applied", () => {
  it("still limits AI, saves, keeps alive and deletes accounts", async () => {
    const old = await startLocalSupabase({ migrations: (file) => !file.startsWith("005") });
    try {
      vi.stubEnv("VITE_SUPABASE_URL", old.url);
      vi.stubEnv("AI_CHAT_DAILY_LIMIT_PER_USER", "1");
      const ai = vi.fn(async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "Hi" }] } }], choices: [{ message: { content: "Hi" } }] })));
      vi.stubGlobal("fetch", (input: any, init?: RequestInit) => String(input?.url || input).startsWith(old.url) ? realFetch(input, init) : ai());
      vi.spyOn(console, "warn").mockImplementation(() => undefined);
      await old.addUser(alice);
      await old.db.query("insert into public.users (id, budget_id, email) values ($1::uuid, $1::text, $2)", [alice.id, alice.email]);

      expect((await callRoute(chat, { user: alice, body: question })).status).toBe(200);
      expect((await callRoute(chat, { user: alice, body: question })).status).toBe(429);
      expect(ai).toHaveBeenCalledTimes(1);
      expect((await callRoute(commitOcr, { user: alice, body: { mode: "individual", rows: [{ date: "2026-12-03", merchant: "Market", category: "Food", amount: 20 }] } })).body).toMatchObject({ imported: 1 });
      expect((await callRoute(deleteBatch, { user: alice, body: { ids: ["none"] } })).status).toBe(200);
      expect((await callRoute(keepAlive, { method: "GET", token: "cron-secret" })).status).toBe(200);
      expect((await callRoute(deleteAccount, { method: "DELETE", user: alice })).status).toBe(200);
      expect((await old.db.query("select * from public.transactions")).rows).toEqual([]);
    } finally { await old.close(); }
  });
});

describe("keep-alive", () => {
  const call = (token?: string) => callRoute(keepAlive, { method: "GET", token });

  it("reads the database and returns no data", async () => {
    const before = local.requests.length;
    expect(await call("cron-secret")).toMatchObject({ status: 200, body: { ok: true } });
    expect(local.requests.slice(before)).toEqual([expect.stringMatching(/^GET \/rest\/v1\/users\?/)]);
  });

  it("rejects callers without the secret, and never runs open", async () => {
    expect((await call()).status).toBe(401);
    expect((await call("wrong")).status).toBe(401);
    vi.stubEnv("CRON_SECRET", "");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect((await call("")).status).toBe(503);
  });

  it("fails visibly when the database does not answer", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    local.failNext(/users/);
    expect(await call("cron-secret")).toMatchObject({ status: 500, body: { ok: false } });
  });

  it("is scheduled at most once a day, as Vercel Hobby requires", () => {
    const { crons } = JSON.parse(fs.readFileSync("vercel.json", "utf8"));
    expect(crons).toEqual([{ path: "/api/cron/keep-alive", schedule: expect.stringMatching(/^\d+ \d+ \* \* \*$/) }]);
  });
});

describe("deployments", () => {
  it("are off for every branch but main, including names with a slash", () => {
    // Vercel matches these like file paths, so "*" alone lets "claude/anything" deploy.
    const { git } = JSON.parse(fs.readFileSync("vercel.json", "utf8"));
    expect(git.deploymentEnabled).toEqual({ "*": false, "**": false, main: true });
  });
});

describe("account deletion", () => {
  it("removes the login and every row of that user, and nobody else's", async () => {
    await callRoute(chat, { user: alice, body: question });
    expect((await callRoute(deleteAccount, { method: "DELETE", user: alice })).body).toEqual({ success: true });
    for (const table of ["categories", "transactions"]) {
      expect((await rows(`select user_id from public.${table}`)).map((row) => row.user_id)).toEqual([bob.id]);
    }
    expect((await rows("select id from auth.users")).map((row) => row.id)).toEqual([bob.id]);
    expect(await rows("select * from public.api_usage where subject = $1", [alice.id])).toEqual([]);
  });

  it("keeps the login when the data could not be deleted, so the user can retry", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    local.failNext(/DELETE \/rest\/v1\/users/);
    expect((await callRoute(deleteAccount, { method: "DELETE", user: alice })).status).toBe(500);
    expect(await rows("select id from auth.users where id = $1", [alice.id])).toHaveLength(1);
  });
});

describe("transaction routes", () => {
  it("delete only the signed-in user's rows", async () => {
    expect((await callRoute(deleteBatch, { user: alice, body: { ids: ["t1"] } })).status).toBe(200);
    expect(await rows("select user_id from public.transactions where deleted")).toEqual([{ user_id: alice.id }]);
  });

  it("save reviewed document rows without touching budget targets", async () => {
    const result = await callRoute(commitOcr, { user: alice, body: { mode: "individual", rows: [
      { date: "2026-12-03", merchant: "Market", category: "groceries", amount: 20 },
      { date: "2026-12-03", merchant: "Cinema", category: "Fun", amount: 15 },
      { date: "yesterday", merchant: "Bad date", category: "Fun", amount: 15 },
    ] } });
    expect(result.body).toMatchObject({ success: true, imported: 2 });
    expect(await rows("select name, target_amount::float from public.categories where user_id = $1 order by name", [alice.id]))
      .toEqual([{ name: "Fun", target_amount: 0 }, { name: "Groceries", target_amount: 400 }]);
  });
});
