/**
 * Local stand-in for a Supabase project, for tests and offline development.
 *
 * Runs the real SQL in supabase/migrations on PGlite (Postgres compiled to WASM)
 * and serves the subset of PostgREST and GoTrue that VibeBudget uses, so the real
 * supabase-js client, RLS policies, grants and the 1,000-row response cap are all
 * exercised without touching a hosted project.
 *
 * Not a security boundary: tokens are unsigned. Never expose it to a network.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { PGlite } from "@electric-sql/pglite";

export const SERVICE_ROLE_KEY = "local-service-role-key";
export const ANON_KEY = "local-anon-key";
/** Supabase's default "Max rows" API setting. */
export const MAX_ROWS = 1000;

const MIGRATIONS_DIR = path.resolve(process.cwd(), "supabase/migrations");

const BOOTSTRAP_SQL = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}'::jsonb, created_at timestamptz default now());
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated, service_role;
  grant usage on schema public to anon, authenticated, service_role;
`;

export interface LocalUser { id: string; email: string; name?: string }

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

export const makeAccessToken = (user: LocalUser) =>
  `${b64({ alg: "HS256", typ: "JWT" })}.${b64({
    sub: user.id, email: user.email, role: "authenticated", aud: "authenticated",
    exp: Math.floor(Date.now() / 1000) + 86_400,
  })}.${Buffer.from("local").toString("base64url")}`;

const toAuthUser = (row: Record<string, any>) => ({
  id: row.id, aud: "authenticated", role: "authenticated", email: row.email,
  email_confirmed_at: row.created_at, created_at: row.created_at, updated_at: row.created_at,
  app_metadata: { provider: "google", providers: ["google"] },
  user_metadata: row.raw_user_meta_data || {}, identities: [],
});

export const makeSession = (user: LocalUser, providerToken?: string) => ({
  access_token: makeAccessToken(user), refresh_token: "local-refresh", token_type: "bearer",
  expires_in: 86_400, expires_at: Math.floor(Date.now() / 1000) + 86_400,
  ...(providerToken ? { provider_token: providerToken } : {}),
  user: toAuthUser({ id: user.id, email: user.email, created_at: new Date().toISOString(), raw_user_meta_data: { full_name: user.name } }),
});

const subFromToken = (token: string): string | null => {
  try { return JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString()).sub || null; } catch { return null; }
};

const ident = (name: string) => {
  if (!/^[a-z_][a-z0-9_]*$/i.test(name)) throw Object.assign(new Error(`Bad identifier ${name}`), { code: "PGRST100" });
  return `"${name}"`;
};

const RESERVED = new Set(["select", "order", "limit", "offset", "columns", "on_conflict"]);
const OPS: Record<string, string> = { eq: "=", neq: "<>", gt: ">", gte: ">=", lt: "<", lte: "<=" };

const buildWhere = (query: URLSearchParams, params: unknown[]) => {
  const clauses: string[] = [];
  for (const [key, raw] of query) {
    if (RESERVED.has(key)) continue;
    let value = raw; let negate = false;
    if (value.startsWith("not.")) { negate = true; value = value.slice(4); }
    const op = value.slice(0, value.indexOf(".")); const operand = value.slice(value.indexOf(".") + 1);
    let clause: string;
    if (op === "is") clause = `${ident(key)} is ${operand === "null" ? "null" : operand === "true" ? "true" : "false"}`;
    else if (op === "in") {
      const items = [...operand.slice(1, -1).matchAll(/"((?:[^"\\]|\\.)*)"|([^,]+)/g)].map((m) => (m[1] ?? m[2]).replace(/\\(.)/g, "$1"));
      clause = items.length ? `${ident(key)}::text in (${items.map((item) => { params.push(item); return `$${params.length}`; }).join(",")})` : "false";
    } else if (OPS[op]) { params.push(operand); clause = `${ident(key)} ${OPS[op]} $${params.length}`; }
    else throw Object.assign(new Error(`Unsupported filter ${raw}`), { code: "PGRST100" });
    clauses.push(negate ? `not (${clause})` : clause);
  }
  return clauses.length ? ` where ${clauses.join(" and ")}` : "";
};

export interface LocalSupabase {
  url: string;
  db: PGlite;
  requests: string[];
  /** Make the next matching REST calls fail, to test error handling. */
  failNext: (match: RegExp, times?: number) => void;
  addUser: (user: LocalUser) => Promise<void>;
  close: () => Promise<void>;
}

/**
 * There is no live-update server here. A real socket would keep failing and trying again, also while the
 * test's browser is being taken down, which fails the whole run. This one just stays unanswered.
 */
class QuietSocket {
  readyState = 0; onclose: ((event: object) => void) | null = null;
  constructor(readonly url: string) {}
  send() {}
  close() { this.readyState = 3; this.onclose?.({ code: 1000, reason: "", wasClean: true }); }
}

export const startLocalSupabase = async (options: { port?: number; migrations?: (file: string) => boolean } = {}): Promise<LocalSupabase> => {
  if (typeof window !== "undefined") Object.assign(globalThis, { WebSocket: QuietSocket });
  const db = new PGlite({ parsers: { 1700: Number } }); // PostgREST sends numeric columns as JSON numbers.
  await db.exec(BOOTSTRAP_SQL);
  // Deliberately no default privileges: since 30 Oct 2026 new tables need explicit GRANTs.
  for (const file of fs.readdirSync(MIGRATIONS_DIR).filter((name) => name.endsWith(".sql")).sort()) {
    if (options.migrations && !options.migrations(file)) continue;
    await db.exec(fs.readFileSync(path.join(MIGRATIONS_DIR, file), "utf8"));
  }

  // Projects from before that date, such as production, did get them.
  if (options.migrations && !options.migrations("005_api_usage_and_grants.sql")) {
    await db.exec("grant all on all tables in schema public to anon, authenticated, service_role");
  }

  const requests: string[] = [];
  const failures: Array<{ match: RegExp; times: number }> = [];

  const { rows: columnRows } = await db.query<{ table_name: string; column_name: string }>(
    "select table_name, column_name from information_schema.columns where table_schema = 'public'");
  const columnsOf = (table: string) => new Set(columnRows.filter((row) => row.table_name === table).map((row) => row.column_name));

  const handleRest = async (req: http.IncomingMessage, url: URL, body: any, token: string) => {
    const role = token === SERVICE_ROLE_KEY ? "service_role" : token === ANON_KEY || !token ? "anon" : "authenticated";
    const sub = role === "authenticated" ? subFromToken(token) || "" : "";
    const prefer = String(req.headers.prefer || "");
    const target = url.pathname.replace("/rest/v1/", "");

    return db.transaction(async (tx) => {
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [sub]);
      await tx.exec(`set local role ${role}`);

      if (target.startsWith("rpc/")) {
        const names = Object.keys(body || {});
        const { rows } = await tx.query<{ result: unknown }>(
          `select public.${ident(target.slice(4))}(${names.map((n, i) => `${ident(n)} => $${i + 1}`).join(", ")}) as result`, names.map((n) => body[n]));
        return { status: 200, payload: rows[0]?.result ?? null };
      }

      const table = `public.${ident(target)}`;
      const params: unknown[] = [];
      const select = (url.searchParams.get("select") || "*").split(",").map((c) => (c === "*" ? "*" : ident(c.trim()))).join(", ");

      if (req.method === "GET" || req.method === "HEAD") {
        const where = buildWhere(url.searchParams, params);
        const order = (url.searchParams.get("order") || "").split(",").filter(Boolean)
          .map((part) => { const [col, dir] = part.split("."); return `${ident(col)} ${dir === "desc" ? "desc" : "asc"}`; }).join(", ");
        const limit = Math.min(Number(url.searchParams.get("limit") || MAX_ROWS), MAX_ROWS);
        const offset = Number(url.searchParams.get("offset") || 0);
        const { rows } = await tx.query(`select ${select} from ${table}${where}${order ? ` order by ${order}` : ""} limit ${limit} offset ${offset}`, params);
        let total: string | number = "*";
        if (prefer.includes("count=exact")) total = Number((await tx.query<{ n: number }>(`select count(*) n from ${table}${where}`, params)).rows[0].n);
        const headers = { "content-range": `${rows.length ? `${offset}-${offset + rows.length - 1}` : "*"}/${total}` };
        if (String(req.headers.accept).includes("vnd.pgrst.object")) {
          if (rows.length !== 1) return { status: 406, payload: { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned", details: `The result contains ${rows.length} rows` } };
          return { status: 200, payload: rows[0], headers };
        }
        return { status: 200, payload: rows, headers };
      }

      const known = columnsOf(target);
      const checkColumns = (names: string[]) => {
        const unknown = names.find((name) => !known.has(name));
        if (unknown) throw Object.assign(new Error(`Could not find the '${unknown}' column of '${target}' in the schema cache`), { code: "PGRST204" });
      };

      if (req.method === "POST") {
        const rows = Array.isArray(body) ? body : [body];
        const columns = url.searchParams.has("columns")
          ? url.searchParams.get("columns")!.split(",").map((c) => c.replace(/^"|"$/g, "")) : Object.keys(rows[0] || {});
        checkColumns(columns);
        const cols = columns.map(ident).join(", ");
        const pk = target === "users" ? ["id"] : ["id", "user_id"];
        const updates = columns.filter((c) => !pk.includes(c)).map((c) => `${ident(c)} = excluded.${ident(c)}`).join(", ");
        const conflict = prefer.includes("merge-duplicates") ? ` on conflict (${pk.map(ident).join(", ")}) ${updates ? `do update set ${updates}` : "do nothing"}`
          : prefer.includes("ignore-duplicates") ? " on conflict do nothing" : "";
        await tx.query(`insert into ${table} (${cols}) select ${cols} from jsonb_populate_recordset(null::${table}, $1::jsonb)${conflict}`, [JSON.stringify(rows)]);
        return { status: 201, payload: null };
      }
      if (req.method === "PATCH") {
        const names = Object.keys(body); checkColumns(names);
        params.push(JSON.stringify(body));
        const where = buildWhere(url.searchParams, params);
        await tx.query(`update ${table} set ${names.map((n) => `${ident(n)} = (select ${ident(n)} from jsonb_populate_record(null::${table}, $1::jsonb))`).join(", ")}${where}`, params);
        return { status: 204, payload: null };
      }
      if (req.method === "DELETE") {
        await tx.query(`delete from ${table}${buildWhere(url.searchParams, params)}`, params);
        return { status: 204, payload: null };
      }
      return { status: 405, payload: { message: "unsupported" } };
    });
  };

  const handleAuth = async (req: http.IncomingMessage, url: URL, body: any, token: string) => {
    const route = url.pathname.replace("/auth/v1", "");
    if (route === "/user") {
      const { rows } = await db.query<Record<string, any>>("select * from auth.users where id::text = $1", [subFromToken(token) || ""]);
      return rows[0] ? { status: 200, payload: toAuthUser(rows[0]) } : { status: 403, payload: { code: 403, error_code: "user_not_found", msg: "User from sub claim in JWT does not exist" } };
    }
    if (route === "/logout") return { status: 204, payload: null };
    if (route.startsWith("/admin/users")) {
      if (token !== SERVICE_ROLE_KEY) return { status: 401, payload: { msg: "not_admin" } };
      const id = route.split("/")[3];
      if (req.method === "DELETE") { await db.query("delete from auth.users where id = $1", [id]); return { status: 200, payload: {} }; }
      if (req.method === "POST") {
        await db.query("insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)", [body.id || crypto.randomUUID(), body.email, JSON.stringify(body.user_metadata || {})]);
        return { status: 200, payload: { id: body.id, email: body.email } };
      }
      const page = Number(url.searchParams.get("page") || 1); const perPage = Number(url.searchParams.get("per_page") || 50);
      const { rows } = await db.query<Record<string, any>>("select * from auth.users order by id limit $1 offset $2", [perPage, (page - 1) * perPage]);
      return { status: 200, payload: { users: rows.map(toAuthUser), aud: "authenticated" } };
    }
    return { status: 404, payload: { msg: "not found" } };
  };

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", async () => {
      const url = new URL(req.url || "/", "http://local");
      requests.push(`${req.method} ${url.pathname}${url.search}`);
      const cors = {
        "access-control-allow-origin": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "*",
        "access-control-allow-headers": String(req.headers["access-control-request-headers"] || "*"),
      };
      const send = (status: number, payload: unknown, headers: Record<string, string> = {}) => {
        res.writeHead(status, { "content-type": "application/json", ...cors, ...headers });
        res.end(payload === null && status !== 200 ? undefined : JSON.stringify(payload));
      };
      if (req.method === "OPTIONS") return send(204, null);
      const failure = failures.find((item) => item.times > 0 && item.match.test(`${req.method} ${url.pathname}`));
      if (failure) { failure.times -= 1; return send(500, { code: "XX000", message: "simulated outage" }); }
      try {
        const raw = Buffer.concat(chunks).toString();
        const body = raw ? JSON.parse(raw) : undefined;
        const token = String(req.headers.authorization || "").replace(/^Bearer /, "");
        const result: { status: number; payload: unknown; headers?: Record<string, string> } = url.pathname.startsWith("/auth/v1")
          ? await handleAuth(req, url, body, token)
          : await handleRest(req, url, body, token);
        send(result.status, result.payload, result.headers);
      } catch (error) {
        const { code, message } = error as { code?: string; message: string };
        const status = code === "42501" ? 403 : code === "42883" || code === "42P01" ? 404 : 400;
        send(status, { code: code === "42883" ? "PGRST202" : code === "42P01" ? "PGRST205" : code, message, details: null, hint: null });
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(options.port || 0, "127.0.0.1", resolve));

  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    db, requests,
    failNext: (match, times = 1) => { failures.push({ match, times }); },
    addUser: async (user) => {
      await db.query("insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)", [user.id, user.email, JSON.stringify({ full_name: user.name })]);
    },
    close: async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await db.close();
    },
  };
};
