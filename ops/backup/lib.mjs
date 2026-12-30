// Shared by backup.mjs and restore.mjs. Uses only Node's standard library (Node 20 or newer).
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";

/** Parents first, so a restore never points at rows that do not exist yet. */
export const TABLES = [
  { name: "users", key: ["id"] },
  { name: "categories", key: ["user_id", "id"] },
  { name: "income_categories", key: ["user_id", "id"] },
  { name: "recurring_rules", key: ["user_id", "id"] },
  { name: "transactions", key: ["user_id", "id"] },
  { name: "income", key: ["user_id", "id"] },
];

// File layout: magic (8 bytes), salt (16), nonce (12), auth tag (16), encrypted gzipped JSON.
const MAGIC = Buffer.from("VBBACKUP");
const HEADER = MAGIC.length + 16 + 12 + 16;
const deriveKey = (passphrase, salt) => scryptSync(passphrase, salt, 32, { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 });

export const requirePassphrase = () => {
  const passphrase = process.env.BACKUP_PASSPHRASE || "";
  if (passphrase.length < 20) throw new Error("BACKUP_PASSPHRASE must be set and at least 20 characters long.");
  return passphrase;
};

export const encrypt = (data, passphrase) => {
  const salt = randomBytes(16);
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", deriveKey(passphrase, salt), nonce);
  cipher.setAAD(MAGIC);
  const body = Buffer.concat([cipher.update(gzipSync(JSON.stringify(data))), cipher.final()]);
  return Buffer.concat([MAGIC, salt, nonce, cipher.getAuthTag(), body]);
};

export const decrypt = (file, passphrase) => {
  if (file.length <= HEADER || !file.subarray(0, 8).equals(MAGIC)) throw new Error("This is not a VibeBudget backup file.");
  const decipher = createDecipheriv("aes-256-gcm", deriveKey(passphrase, file.subarray(8, 24)), file.subarray(24, 36));
  decipher.setAAD(MAGIC);
  decipher.setAuthTag(file.subarray(36, HEADER));
  try {
    return JSON.parse(gunzipSync(Buffer.concat([decipher.update(file.subarray(HEADER)), decipher.final()])));
  } catch {
    throw new Error("Could not open the backup: the passphrase is wrong or the file is damaged.");
  }
};

export const countRows = (backup) => ({
  auth_users: backup.authUsers.length,
  ...Object.fromEntries(TABLES.map(({ name }) => [name, backup.tables[name].length])),
});

/** Minimal Supabase client. Error text never includes row contents, because Actions logs keep it. */
export const connect = (url, serviceKey) => {
  if (!url || !serviceKey) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set.");
  const base = url.replace(/\/+$/, "");
  const request = async (path, init = {}) => {
    const label = `${init.method || "GET"} ${path.split("?")[0]}`;
    for (let attempt = 1; ; attempt += 1) {
      const response = await fetch(`${base}${path}`, {
        ...init,
        headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json", ...init.headers },
        signal: AbortSignal.timeout(60_000),
      }).catch((error) => ({ ok: false, status: error.name || "network error" }));
      if (response.ok) return response;
      const temporary = typeof response.status !== "number" || response.status >= 500 || response.status === 429;
      if (!temporary || attempt === 3) {
        const code = response.json ? (await response.json().catch(() => ({}))).code : undefined;
        throw new Error(`${label} failed (${response.status}${code ? `, ${code}` : ""}).`);
      }
      await new Promise((resolve) => setTimeout(resolve, attempt * (Number(process.env.RETRY_DELAY_MS) || 5000)));
    }
  };

  const readTable = async ({ name, key }) => {
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const rows = [];
      let total = Infinity;
      while (rows.length < total) {
        const response = await request(`/rest/v1/${name}?select=*&order=${key.map((column) => `${column}.asc`).join(",")}&limit=1000&offset=${rows.length}`, { headers: { Prefer: "count=exact" } });
        const page = await response.json();
        total = Number(response.headers.get("content-range")?.split("/")[1]);
        if (!Number.isFinite(total)) throw new Error(`${name}: the server did not report a row count.`);
        if (page.length === 0) break;
        rows.push(...page);
      }
      // Rows added or removed while reading can shift a page. Read again if anything is missing or repeated.
      const unique = new Set(rows.map((row) => JSON.stringify(key.map((column) => row[column]))));
      if (rows.length === total && unique.size === total) return rows;
    }
    throw new Error(`${name}: kept changing while it was read.`);
  };

  const readAuthUsers = async () => {
    const users = [];
    for (let page = 1; ; page += 1) {
      const batch = (await (await request(`/auth/v1/admin/users?page=${page}&per_page=200`)).json()).users;
      users.push(...batch.map(({ id, email, created_at, user_metadata }) => ({ id, email, created_at, user_metadata })));
      if (batch.length < 200) return users;
    }
  };
  return { request, readTable, readAuthUsers };
};
