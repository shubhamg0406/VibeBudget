// Opens a backup. Without --apply it only checks the file and prints row counts.
//
//   node restore.mjs <file>                          check a backup
//   node restore.mjs <file> --json out.json          also write it out, unencrypted
//   node restore.mjs <file> --apply <project-host>   write it to the project in SUPABASE_URL
//
// Restoring adds missing rows and puts changed rows back. It never deletes rows.
import fs from "node:fs";
import { connect, countRows, decrypt, requirePassphrase, TABLES } from "./lib.mjs";

const [file, ...options] = process.argv.slice(2);
if (!file) throw new Error("Usage: node restore.mjs <file> [--json out.json] [--apply <project-host>]");
const option = (name) => (options.includes(name) ? options[options.indexOf(name) + 1] || "" : null);

const backup = decrypt(fs.readFileSync(file), requirePassphrase());
if (backup.version !== 1) throw new Error(`Backup version ${backup.version} is not supported by this script.`);
console.log(`Backup from ${backup.createdAt}`, countRows(backup));

const jsonPath = option("--json");
if (jsonPath) {
  fs.writeFileSync(jsonPath, JSON.stringify(backup, null, 2), { mode: 0o600 });
  console.log(`Wrote ${jsonPath}. It is NOT encrypted: delete it when you are done.`);
}

const target = option("--apply");
if (target !== null) {
  const url = process.env.SUPABASE_URL || "";
  if (!url || new URL(url).host !== target) {
    throw new Error(`To confirm, pass the host of SUPABASE_URL: --apply ${url ? new URL(url).host : "<project-host>"}`);
  }
  const { request, readTable, readAuthUsers } = connect(url, process.env.SUPABASE_SERVICE_ROLE_KEY);

  // Rows belong to login ids, so missing logins are recreated with their old id.
  // Google sign-in then links to them by the confirmed email address.
  const existing = await readAuthUsers();
  const byId = new Set(existing.map((user) => user.id));
  const byEmail = new Map(existing.map((user) => [user.email, user.id]));
  const missing = backup.authUsers.filter((user) => !byId.has(user.id));
  if (missing.some((user) => byEmail.has(user.email))) {
    throw new Error("Somebody in this backup already signed in to the new project and got a new id. Delete that login under Authentication > Users, then run this again. Nothing was changed.");
  }
  for (const { id, email, user_metadata } of missing) {
    await request("/auth/v1/admin/users", { method: "POST", body: JSON.stringify({ id, email, email_confirm: true, user_metadata }) });
  }
  console.log(`Logins: ${missing.length} recreated, ${existing.length} already there`);

  for (const table of TABLES) {
    const rows = backup.tables[table.name];
    for (let start = 0; start < rows.length; start += 500) {
      await request(`/rest/v1/${table.name}?on_conflict=${table.key.join(",")}`, {
        method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(rows.slice(start, start + 500)),
      });
    }
    const id = (row) => JSON.stringify(table.key.map((column) => row[column]));
    const present = new Set((await readTable(table)).map(id));
    const absent = rows.filter((row) => !present.has(id(row))).length;
    if (absent > 0) throw new Error(`${table.name}: ${absent} rows are missing after the restore.`);
    console.log(`${table.name}: ${rows.length} rows restored and checked`);
  }
}
