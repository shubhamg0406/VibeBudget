import crypto from "crypto";
import https from "https";
import type express from "express";
import type { TellerAccount, TellerEnv, TellerTransaction } from "../types";
import { HttpError, requireUser, sendError, type ApiRequest, type AuthenticatedUser } from "./http.js";
import { decryptAccessToken, encryptAccessToken } from "./tokenCrypto.js";

const TELLER_HOST = "api.teller.io";
const PAGE_SIZE = 250;
const MAX_PAGES = 40;
const TIMEOUT_MS = 30_000;
// Teller advises re-reading 7 to 10 days, because dates can change when a transaction posts.
const OVERLAP_DAYS = 10;

export interface TellerAuth {
  accessToken: string;
  certificate?: string;
  privateKey?: string;
  environment: TellerEnv;
}

export type TellerRequest = <T>(auth: TellerAuth, path: string, method?: "GET" | "DELETE") => Promise<T>;

// Keyed by a digest of the full credentials: one user's certificate must never be reused for another.
const agents = new Map<string, https.Agent>();
const MAX_AGENTS = 50;
export const getAgent = (certificate = "", privateKey = ""): https.Agent => {
  const key = crypto.createHash("sha256").update(JSON.stringify([certificate, privateKey])).digest("hex");
  const existing = agents.get(key);
  if (existing) return existing;
  let agent: https.Agent;
  try {
    // Sandbox needs no client certificate; development and production do.
    agent = new https.Agent(certificate ? { cert: certificate, key: privateKey, keepAlive: true } : { keepAlive: true });
    if (certificate) crypto.createPrivateKey(privateKey);
  } catch {
    throw new HttpError(400, "The Teller certificate or private key is not a valid PEM file.");
  }
  if (agents.size >= MAX_AGENTS) agents.clear();
  agents.set(key, agent);
  return agent;
};

const tellerRequest: TellerRequest = <T>(auth: TellerAuth, path: string, method: "GET" | "DELETE" = "GET") => new Promise<T>((resolve, reject) => {
  const req = https.request({
    hostname: TELLER_HOST,
    path,
    method,
    agent: getAgent(auth.certificate, auth.privateKey),
    timeout: TIMEOUT_MS,
    headers: { Authorization: `Basic ${Buffer.from(`${auth.accessToken}:`).toString("base64")}`, Accept: "application/json" },
  }, (res) => {
    let data = "";
    res.setEncoding("utf8");
    res.on("data", (chunk) => { data += chunk; });
    res.on("end", () => {
      const status = res.statusCode || 0;
      let payload: any = null;
      try { payload = data ? JSON.parse(data) : null; } catch { /* handled below */ }
      if (status >= 200 && status < 300 && (payload !== null || method === "DELETE")) return resolve(payload as T);
      const code = payload?.error?.code;
      const detail = payload?.error?.message || `HTTP ${status}`;
      reject(new HttpError(502, `Teller: ${detail}${code ? ` [${code}]` : ""}`));
    });
  });
  req.on("timeout", () => req.destroy(new Error("timed out")));
  req.on("error", (error) => reject(new HttpError(502, `Teller request failed: ${error.message}`)));
  req.end();
});

interface RawAccount {
  id: string; name: string; last_four: string; type: string; subtype: string; currency: string; status?: string;
  institution: { id: string; name: string };
}

export const getAccounts = async (auth: TellerAuth, request: TellerRequest = tellerRequest): Promise<TellerAccount[]> =>
  (await request<RawAccount[]>(auth, "/accounts"))
    .filter((account) => account.status !== "closed")
    .map((account) => ({
      id: account.id,
      name: account.name,
      lastFour: account.last_four,
      type: account.type,
      subtype: account.subtype,
      institution: { id: account.institution.id, name: account.institution.name },
      currency: account.currency,
    }));

export interface RawTellerTransaction {
  id: string; account_id: string; date: string; description: string; amount: string; type: string;
  status: "posted" | "pending"; running_balance?: string | null;
  details?: { category?: string | null; counterparty?: { name?: string | null; type?: string | null } | null } | null;
}

/**
 * Teller does not document what the sign of `amount` means, so work it out from the
 * running balances: does a positive amount raise the balance? Without any balances to
 * check, assume yes (deposits on a bank account, purchases on a credit card).
 */
export const positiveRaisesBalance = (newestFirst: RawTellerTransaction[]): boolean => {
  let votes = 0;
  const posted = newestFirst.filter((item) => item.running_balance != null);
  for (let index = 0; index < posted.length - 1; index += 1) {
    const change = Number(posted[index].running_balance) - Number(posted[index + 1].running_balance);
    const amount = Number(posted[index].amount);
    if (Math.abs(change - amount) < 0.005) votes += 1;
    else if (Math.abs(change + amount) < 0.005) votes -= 1;
  }
  return votes >= 0;
};

export const getTransactions = async (
  auth: TellerAuth,
  account: Pick<TellerAccount, "id" | "name" | "type" | "currency">,
  startDate: string,
  request: TellerRequest = tellerRequest,
): Promise<TellerTransaction[]> => {
  const raw: RawTellerTransaction[] = [];
  const query = new URLSearchParams({ start_date: startDate, count: String(PAGE_SIZE) });
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const rows = await request<RawTellerTransaction[]>(auth, `/accounts/${encodeURIComponent(account.id)}/transactions?${query}`);
    raw.push(...rows);
    if (rows.length < PAGE_SIZE) break;
    query.set("from_id", rows[rows.length - 1].id);
  }

  const raises = positiveRaisesBalance(raw);
  const isCredit = account.type === "credit";
  return raw
    // A pending transaction can come back under a new id once it posts, so wait for the posted one.
    .filter((item) => item.status === "posted" && item.date >= startDate && Number(item.amount) !== 0)
    .map((item) => {
      const raisedBalance = (Number(item.amount) > 0) === raises;
      // A higher balance is money in on a bank account, but money owed on a credit card.
      const direction: "in" | "out" = raisedBalance !== isCredit ? "in" : "out";
      return {
        transactionId: item.id,
        accountId: item.account_id,
        accountName: account.name,
        date: item.date,
        description: item.description,
        amount: Math.abs(Number(item.amount)),
        currency: account.currency,
        direction,
        type: item.type,
        status: item.status,
        details: {
          category: item.details?.category || undefined,
          counterparty: item.details?.counterparty?.name || undefined,
        },
      };
    })
    // A payment received on a credit card is a transfer from the user's own bank account.
    .filter((item) => !(isCredit && item.direction === "in" && /payment|autopay|thank you/i.test(item.description)));
};

const readAuth = (body: any, user: AuthenticatedUser): TellerAuth => {
  const text = (field: string) => (typeof body?.[field] === "string" ? body[field].trim() : "");
  const environment = body?.environment;
  if (!["sandbox", "development", "production"].includes(environment)) {
    throw new HttpError(400, "environment must be sandbox, development, or production.");
  }
  const encrypted = text("encryptedAccessToken");
  const accessToken = encrypted ? decryptAccessToken(encrypted, user.id) : text("accessToken");
  if (!accessToken) throw new HttpError(400, "accessToken is required.");
  const certificate = text("certificate");
  const privateKey = text("privateKey");
  if (environment !== "sandbox" && (!certificate || !privateKey)) {
    throw new HttpError(400, "Teller needs your client certificate and private key outside the sandbox.");
  }
  return { accessToken, certificate, privateKey, environment };
};

const addDays = (date: string, days: number) => {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
};

/** POST /api/teller with { action: connect | accounts | sync-all | disconnect } */
export const createTellerHandler = (request: TellerRequest = tellerRequest) =>
  async (req: ApiRequest, res: any, user: AuthenticatedUser) => {
    const { action } = req.body || {};
    if (!["connect", "accounts", "sync-all", "disconnect"].includes(action)) {
      throw new HttpError(400, "`action` must be connect, accounts, sync-all, or disconnect.");
    }
    const auth = readAuth(req.body, user);

    if (action === "connect") {
      const encryptedAccessToken = encryptAccessToken(auth.accessToken, user.id);
      return res.json({ accounts: await getAccounts(auth, request), encryptedAccessToken });
    }
    if (action === "accounts") return res.json({ accounts: await getAccounts(auth, request) });
    if (action === "disconnect") {
      await request(auth, "/accounts", "DELETE");
      return res.json({ success: true });
    }

    const connectedOn = String(req.body.startDate || "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(connectedOn)) throw new HttpError(400, "startDate must be YYYY-MM-DD.");
    const lastSync = String(req.body.lastSyncDate || "");
    const overlapStart = /^\d{4}-\d{2}-\d{2}$/.test(lastSync) ? addDays(lastSync, -OVERLAP_DAYS) : connectedOn;
    const startDate = overlapStart > connectedOn ? overlapStart : connectedOn;

    const accounts = await getAccounts(auth, request);
    const transactions: TellerTransaction[] = [];
    const errors: Array<{ account: string; error: string }> = [];
    for (const account of accounts) {
      try {
        transactions.push(...await getTransactions(auth, account, startDate, request));
      } catch (error) {
        errors.push({ account: account.name, error: error instanceof Error ? error.message : "Unknown error" });
      }
    }
    if (accounts.length > 0 && errors.length === accounts.length) throw new HttpError(502, errors[0].error);
    return res.json({ transactions, errors });
  };

export const handleTellerAction = createTellerHandler();

export const registerTellerRoutes = (app: express.Express, authenticate: typeof requireUser = requireUser) => {
  app.post("/api/teller", async (req, res) => {
    try {
      return await handleTellerAction(req, res, await authenticate(req));
    } catch (error) {
      return sendError(res, error, "Teller request failed.");
    }
  });
};
