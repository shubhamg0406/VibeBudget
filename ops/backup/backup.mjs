// Saves every VibeBudget table to one encrypted file. Prints row counts only, never contents.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { connect, countRows, decrypt, encrypt, requirePassphrase, TABLES } from "./lib.mjs";

const directory = process.env.BACKUP_DIR || "backups";
const passphrase = requirePassphrase();
const { readTable, readAuthUsers } = connect(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

const createdAt = new Date().toISOString();
const backup = { version: 1, createdAt, authUsers: await readAuthUsers(), tables: {} };
for (const table of TABLES) backup.tables[table.name] = await readTable(table);

const file = encrypt(backup, passphrase);
if (JSON.stringify(decrypt(file, passphrase)) !== JSON.stringify(backup)) throw new Error("The new backup did not read back correctly.");

fs.mkdirSync(directory, { recursive: true });
const name = `vibebudget-${createdAt.slice(0, 16).replace(":", "")}Z.vbbackup`;
fs.writeFileSync(path.join(directory, name), file);

const indexPath = path.join(directory, "index.json");
const index = fs.existsSync(indexPath) ? JSON.parse(fs.readFileSync(indexPath, "utf8")) : [];
const counts = countRows(backup);
const previous = index.at(-1)?.counts;
index.push({ file: name, createdAt, bytes: file.length, sha256: createHash("sha256").update(file).digest("hex"), counts });
fs.writeFileSync(indexPath, `${JSON.stringify(index, null, 2)}\n`);
console.log(`Saved ${name} (${file.length} bytes)`, counts);

// The file is kept either way; a warning here fails the run so that somebody looks.
const problems = [];
if (counts.auth_users === 0 || counts.users === 0) problems.push("no users were found");
for (const [table, before] of Object.entries(previous || {})) {
  if (before >= 10 && counts[table] < before / 2) problems.push(`${table} fell from ${before} to ${counts[table]} rows`);
}
if (problems.length > 0) {
  fs.writeFileSync(process.env.WARNING_FILE || path.join(directory, "..", "backup-warning.txt"), `${problems.join("; ")}\n`);
  console.log(`WARNING: ${problems.join("; ")}`);
}
