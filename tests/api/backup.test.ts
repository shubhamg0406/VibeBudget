import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SERVICE_ROLE_KEY, startLocalSupabase, type LocalSupabase } from "../support/localSupabase";

const exec = promisify(execFile);
const alice = "11111111-1111-4111-8111-111111111111";
const bob = "22222222-2222-4222-8222-222222222222";
const TABLES = ["users", "categories", "income_categories", "recurring_rules", "transactions", "income"];
const passphrase = "correct horse battery staple";

let source: LocalSupabase;
let directory: string;

const run = async (script: string, args: string[], local: LocalSupabase, env: Record<string, string> = {}) => {
  const result = await exec(process.execPath, [path.resolve("ops/backup", script), ...args], {
    env: {
      PATH: process.env.PATH, BACKUP_DIR: path.join(directory, "backups"), BACKUP_PASSPHRASE: passphrase, RETRY_DELAY_MS: "1",
      SUPABASE_URL: local.url, SUPABASE_SERVICE_ROLE_KEY: SERVICE_ROLE_KEY, ...env,
    },
  }).catch((error) => { throw new Error(`${error.stdout}${error.stderr}`); });
  return result.stdout;
};
const backupFiles = () => fs.readdirSync(path.join(directory, "backups")).filter((name) => name.endsWith(".vbbackup")).map((name) => path.join(directory, "backups", name));
const contents = async (local: LocalSupabase) => Object.fromEntries(await Promise.all(TABLES.map(async (table) =>
  [table, (await local.db.query(`select to_jsonb(t) as row from public.${table} t order by to_jsonb(t)::text`)).rows])));

beforeEach(async () => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "vb-backup-"));
  source = await startLocalSupabase();
  for (const [id, email] of [[alice, "alice@example.com"], [bob, "bob@example.com"]]) {
    await source.addUser({ id, email });
    await source.db.query("insert into public.users (id, budget_id, email, preferences) values ($1::uuid, $1::text, $2, '{\"baseCurrency\":\"CAD\",\"note\":\"é ✓\"}')", [id, email]);
    await source.db.query("insert into public.categories (id, user_id, name, target_amount) values ('food', $1, 'Food', 12.34)", [id]);
    await source.db.query("insert into public.income_categories (id, user_id, name) values ('job', $1, 'Job')", [id]);
    await source.db.query("insert into public.recurring_rules (id, user_id, type, amount, day_of_month, start_date, is_active) values ('rent', $1, 'expense', 900, 1, '2026-01-01', true)", [id]);
    await source.db.query("insert into public.income (id, user_id, date, source, amount, category) values ('pay', $1, '2026-12-01', 'Work', 1000.01, 'Job')", [id]);
    await source.db.query(`insert into public.transactions (id, user_id, date, vendor, amount, category_id, category_name, deleted)
      select 't' || n, $1, '2026-01-01', 'Secret shop ' || n, n + 0.05, 'food', 'Food', n % 50 = 0 from generate_series(1, 1300) n`, [id]);
  }
});
afterEach(async () => { await source.close(); fs.rmSync(directory, { recursive: true, force: true }); });

describe("encrypted backup", () => {
  it("restores everything into an empty project", async () => {
    const log = await run("backup.mjs", [], source);
    expect(log).toContain("transactions: 2600");
    const [file] = backupFiles();
    // Nothing readable in the file, the index or the log.
    for (const text of [log, fs.readFileSync(file, "latin1"), fs.readFileSync(path.join(directory, "backups/index.json"), "utf8")]) {
      expect(text).not.toMatch(/Secret shop|alice@example|correct horse/);
    }
    const target = await startLocalSupabase();
    try {
      await run("restore.mjs", [file, "--apply", new URL(target.url).host], target);
      expect(await contents(target)).toEqual(await contents(source));
      expect((await target.db.query("select id, email from auth.users order by id")).rows).toEqual((await source.db.query("select id, email from auth.users order by id")).rows);
    } finally { await target.close(); }
  }, 60_000);

  it("puts back deleted and changed rows, and keeps newer ones", async () => {
    await run("backup.mjs", [], source);
    const before = await contents(source);
    await source.db.query("delete from public.transactions where id = 't1'; ");
    await source.db.query("update public.transactions set amount = 0 where id = 't2'");
    await source.db.query("delete from auth.users where id = $1", [bob]);
    await source.db.query("insert into public.income (id, user_id, date, source, amount, category) values ('newer', $1, '2026-12-02', 'Work', 1, 'Job')", [alice]);
    await run("restore.mjs", [backupFiles()[0], "--apply", new URL(source.url).host], source);
    const after = await contents(source);
    expect(after.income).toHaveLength(before.income.length + 1);
    const amounts = async () => (await source.db.query("select user_id, id, amount from public.transactions where id in ('t1','t2') order by 1, 2")).rows;
    expect(await amounts()).toEqual([[alice, "t1", 1.05], [alice, "t2", 2.05], [bob, "t1", 1.05], [bob, "t2", 2.05]].map(([user_id, id, amount]) => ({ user_id, id, amount })));
    expect(after.transactions).toHaveLength(2600);
  }, 60_000);

  it("changes nothing without the exact project name, the passphrase, or an intact file", async () => {
    await run("backup.mjs", [], source);
    const [file] = backupFiles();
    const writes = () => source.requests.filter((request) => !request.startsWith("GET")).length;
    expect(await run("restore.mjs", [file], source)).toContain("transactions: 2600");
    await expect(run("restore.mjs", [file, "--apply"], source)).rejects.toThrow(/To confirm/);
    await expect(run("restore.mjs", [file, "--apply", new URL(source.url).host], source, { BACKUP_PASSPHRASE: "wrong wrong wrong wrong" })).rejects.toThrow(/passphrase is wrong/);
    const damaged = fs.readFileSync(file); damaged[damaged.length - 5] ^= 1;
    fs.writeFileSync(file, damaged);
    await expect(run("restore.mjs", [file, "--apply", new URL(source.url).host], source)).rejects.toThrow(/damaged/);
    expect(writes()).toBe(0);
  }, 60_000);

  it("fails loudly on outages, weak passphrases and missing data", async () => {
    await expect(run("backup.mjs", [], source, { BACKUP_PASSPHRASE: "short" })).rejects.toThrow(/at least 20/);
    source.failNext(/transactions/, 3);
    await expect(run("backup.mjs", [], source)).rejects.toThrow(/transactions failed \(500/);
    expect(fs.existsSync(path.join(directory, "backups"))).toBe(false);

    await run("backup.mjs", [], source);
    const warning = path.join(directory, "backup-warning.txt");
    expect(fs.existsSync(warning)).toBe(false);
    await source.db.exec("delete from public.transactions where user_id = '11111111-1111-4111-8111-111111111111' or id <> 't1'");
    await run("backup.mjs", [], source);
    expect(fs.readFileSync(warning, "utf8")).toContain("transactions fell from 2600 to 1 rows");
  }, 60_000);
});
