import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { ANON_KEY, makeAccessToken, startLocalSupabase, type LocalSupabase, type LocalUser } from "../support/localSupabase";

const alice: LocalUser = { id: "11111111-1111-4111-8111-111111111111", email: "alice@example.com" };
const bob: LocalUser = { id: "22222222-2222-4222-8222-222222222222", email: "bob@example.com" };
const USER_TABLES = ["users", "categories", "income_categories", "transactions", "income", "recurring_rules"];

let local: LocalSupabase;
const as = (user?: LocalUser) => createClient(local.url, ANON_KEY, {
  auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${user ? makeAccessToken(user) : ANON_KEY}` } },
});

beforeAll(async () => {
  local = await startLocalSupabase();
  for (const user of [alice, bob]) {
    await local.addUser(user);
    const client = as(user);
    const results = [
      await client.from("users").insert({ id: user.id, budget_id: user.id, email: user.email }),
      await client.from("categories").insert({ id: "c", user_id: user.id, name: "Food" }),
      await client.from("income_categories").insert({ id: "ic", user_id: user.id, name: "Job" }),
      await client.from("transactions").insert({ id: "t", user_id: user.id, date: "2026-12-01", vendor: "Shop", amount: 5, category_id: "c", category_name: "Food" }),
      await client.from("income").insert({ id: "i", user_id: user.id, date: "2026-12-01", source: "Work", amount: 5, category: "Job" }),
      await client.from("recurring_rules").insert({ id: "r", user_id: user.id, type: "expense", amount: 5, day_of_month: 1, start_date: "2026-12-01", is_active: true }),
    ];
    expect(results.map((result) => result.error)).toEqual(USER_TABLES.map(() => null));
  }
});
afterAll(async () => { await local.close(); });

describe("database rules", () => {
  it("enable row level security on every table", async () => {
    const { rows } = await local.db.query<{ relname: string; relrowsecurity: boolean }>(
      "select relname, relrowsecurity from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' order by relname");
    expect(rows.map((row) => row.relname)).toEqual([...USER_TABLES, "api_usage"].sort());
    expect(rows.filter((row) => !row.relrowsecurity)).toEqual([]);
  });

  it.each(USER_TABLES)("%s shows people only their own rows", async (table) => {
    const owner = table === "users" ? "id" : "user_id";
    const mine = await as(alice).from(table).select("*");
    expect(mine.data?.map((row) => row[owner])).toEqual([alice.id]);
    expect((await as(alice).from(table).select("*").eq(owner, bob.id)).data).toEqual([]);
    expect((await as().from(table).select("*")).error?.code).toBe("42501");
  });

  it.each(USER_TABLES)("%s cannot be changed for someone else", async (table) => {
    const owner = table === "users" ? "id" : "user_id";
    const count = async () => (await local.db.query(`select * from public.${table} where ${owner} = $1`, [bob.id])).rows;
    const before = await count();
    await as(alice).from(table).delete().eq(owner, bob.id);
    await as(alice).from(table).update(table === "users" ? { email: "taken@example.com" } : { deleted: true }).eq(owner, bob.id);
    expect(await count()).toEqual(before);
    // Handing one of my rows to somebody else is refused too.
    expect((await as(alice).from(table).update({ [owner]: bob.id }).eq(owner, alice.id)).error).not.toBeNull();
  });

  it("keep the usage counters out of reach, so nobody can reset their own limit", async () => {
    expect((await as(alice).from("api_usage").select("*")).error?.code).toBe("42501");
    const rpc = await as(alice).rpc("consume_api_quota", { p_subject: "x", p_bucket: "y", p_window_seconds: 60, p_limit: 1, p_cost: 1 });
    expect(rpc.error).not.toBeNull();
  });

  it("can apply migration 005 twice", async () => {
    const fs = await import("node:fs");
    await expect(local.db.exec(fs.readFileSync("supabase/migrations/005_api_usage_and_grants.sql", "utf8"))).resolves.toBeDefined();
  });
});
