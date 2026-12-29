import type express from "express";
import type { PlaidAccount, PlaidEnv, PlaidTransaction } from "../types";
import { HttpError, requireUser, sendError, type ApiRequest, type AuthenticatedUser } from "./http.js";
import { decryptAccessToken, encryptAccessToken } from "./tokenCrypto.js";

// ─── Plaid API client ────────────────────────────────────────────────

// Plaid shut down its separate "development" environment on 20 June 2024.
const PLAID_BASE_URLS: Record<PlaidEnv, string> = {
  sandbox: "https://sandbox.plaid.com",
  production: "https://production.plaid.com",
};

const PAGE_SIZE = 500;
const MAX_PAGES = 40;
const MAX_RESTARTS = 3;
const DAYS_REQUESTED = 30;

class PlaidError extends HttpError {
  code: string;
  constructor(message: string, code: string) {
    super(502, `${message}${code ? ` [${code}]` : ""}`);
    this.code = code;
  }
}

export interface PlaidAuth {
  clientId: string;
  secret: string;
  environment: PlaidEnv;
}

const plaidFetch = async <T>(auth: PlaidAuth, path: string, body: Record<string, unknown>): Promise<T> => {
  const response = await fetch(`${PLAID_BASE_URLS[auth.environment]}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ client_id: auth.clientId, secret: auth.secret, ...body }),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({})) as { error_code?: string; error_message?: string };
    throw new PlaidError(error.error_message || `Plaid request failed (${response.status})`, error.error_code || "");
  }
  return response.json() as Promise<T>;
};

const getCountryCodes = () =>
  (process.env.PLAID_COUNTRY_CODES || "US,CA").split(",").map((code) => code.trim().toUpperCase()).filter(Boolean);

export const createLinkToken = async (params: PlaidAuth & { userId: string }) => {
  const result = await plaidFetch<{ link_token: string; expiration: string }>(params, "/link/token/create", {
    client_name: "VibeBudget",
    user: { client_user_id: params.userId },
    products: ["transactions"],
    transactions: { days_requested: DAYS_REQUESTED },
    country_codes: getCountryCodes(),
    language: "en",
  });
  return { linkToken: result.link_token, expiration: result.expiration };
};

interface RawAccount {
  account_id: string; name: string; mask?: string | null; type: string; subtype?: string | null;
  balances: { current?: number | null; available?: number | null; limit?: number | null; iso_currency_code?: string | null };
}

export const getAccounts = async (params: PlaidAuth & { accessToken: string }) => {
  const result = await plaidFetch<{ accounts: RawAccount[]; item: { item_id: string; institution_id?: string | null } }>(
    params, "/accounts/get", { access_token: params.accessToken });
  const accounts: PlaidAccount[] = result.accounts.map((account) => ({
    id: account.account_id,
    name: account.name,
    mask: account.mask ?? undefined,
    type: account.type,
    subtype: account.subtype ?? undefined,
    balances: {
      current: account.balances.current ?? undefined,
      available: account.balances.available ?? undefined,
      limit: account.balances.limit ?? undefined,
      currency: account.balances.iso_currency_code || "USD",
    },
  }));
  return { accounts, itemId: result.item.item_id, institutionId: result.item.institution_id ?? undefined };
};

/** Exchanges the short-lived token from Plaid Link for a lasting access token. */
export const exchangePublicToken = async (params: PlaidAuth & { publicToken: string }) => {
  const { access_token: accessToken, item_id: itemId } = await plaidFetch<{ access_token: string; item_id: string }>(
    params, "/item/public_token/exchange", { public_token: params.publicToken });

  let accounts: PlaidAccount[] = [];
  let institutionId: string | undefined;
  let institutionName: string | undefined;
  try {
    ({ accounts, institutionId } = await getAccounts({ ...params, accessToken }));
    if (institutionId) {
      const { institution } = await plaidFetch<{ institution: { name: string } }>(
        params, "/institutions/get_by_id", { institution_id: institutionId, country_codes: getCountryCodes() });
      institutionName = institution.name;
    }
  } catch {
    // The connection works without the bank's display name.
  }
  return { accessToken, itemId, accounts, institutionId, institutionName };
};

interface RawTransaction {
  transaction_id: string; account_id: string; date: string; name: string; merchant_name?: string | null;
  amount: number; iso_currency_code?: string | null; pending: boolean;
  personal_finance_category?: { primary: string; detailed: string } | null;
}
interface SyncPage {
  added: RawTransaction[]; modified: RawTransaction[]; removed: Array<{ transaction_id: string }>;
  accounts?: RawAccount[]; next_cursor: string; has_more: boolean;
}

export interface SyncTransactionsResult {
  added: PlaidTransaction[];
  modified: PlaidTransaction[];
  removed: string[];
  nextCursor: string;
}

// Paying a credit card moves money between the user's own accounts. The purchases on
// the card are already counted, so counting the payment too would double the spending.
const isCardPayment = (transaction: RawTransaction) =>
  transaction.personal_finance_category?.detailed === "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT";

/**
 * Reads every change since `cursor`. Pending transactions are left out: the bank
 * replaces them with a new posted transaction, so importing both would count twice.
 * `startDate` keeps history from before the connection out of the budget.
 */
export const syncTransactions = async (
  params: PlaidAuth & { accessToken: string; cursor?: string; startDate?: string },
): Promise<SyncTransactionsResult> => {
  const accountNames = new Map<string, string>();
  const toTransaction = (raw: RawTransaction): PlaidTransaction => ({
    transactionId: raw.transaction_id,
    accountId: raw.account_id,
    accountName: accountNames.get(raw.account_id) || "Unknown",
    date: raw.date,
    name: raw.name,
    merchantName: raw.merchant_name || undefined,
    // Plaid reports money leaving the account as positive and money arriving as negative.
    direction: raw.amount < 0 ? "in" : "out",
    amount: Math.abs(raw.amount),
    currency: raw.iso_currency_code || undefined,
    category: raw.personal_finance_category
      ? [raw.personal_finance_category.primary, raw.personal_finance_category.detailed] : undefined,
    pending: raw.pending,
  });
  const isWanted = (raw: RawTransaction) =>
    !raw.pending && raw.amount !== 0 && !isCardPayment(raw) && (!params.startDate || raw.date >= params.startDate);

  for (let attempt = 0; ; attempt += 1) {
    const result: SyncTransactionsResult = { added: [], modified: [], removed: [], nextCursor: params.cursor || "" };
    try {
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const data = await plaidFetch<SyncPage>(params, "/transactions/sync", {
          access_token: params.accessToken,
          cursor: result.nextCursor || undefined,
          count: PAGE_SIZE,
        });
        data.accounts?.forEach((account) => accountNames.set(account.account_id, account.name));
        result.added.push(...data.added.filter(isWanted).map(toTransaction));
        result.modified.push(...data.modified.filter(isWanted).map(toTransaction));
        result.removed.push(...data.removed.map((item) => item.transaction_id));
        result.nextCursor = data.next_cursor;
        if (!data.has_more) break;
      }
      return result;
    } catch (error) {
      // Data changed while paging: Plaid requires starting again from the first cursor.
      const canRestart = error instanceof PlaidError && error.code === "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION";
      if (!canRestart || attempt >= MAX_RESTARTS) throw error;
    }
  }
};

export const removeItem = (params: PlaidAuth & { accessToken: string }) =>
  plaidFetch(params, "/item/remove", { access_token: params.accessToken });

// ─── Request handling ────────────────────────────────────────────────

const requireString = (body: any, field: string): string => {
  const value = body?.[field];
  if (typeof value !== "string" || !value) throw new HttpError(400, `${field} is required.`);
  return value;
};

const readAuth = (body: any): PlaidAuth => {
  const clientId = requireString(body, "clientId");
  const secret = requireString(body, "secret");
  const environment = body?.environment;
  if (environment !== "sandbox" && environment !== "production") {
    throw new HttpError(400, "environment must be sandbox or production.");
  }
  return { clientId, secret, environment };
};

const optionalDate = (value: unknown) => (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined);

/** POST /api/plaid/create_link_token */
export const handleCreateLinkToken = async (req: ApiRequest, res: any, user: AuthenticatedUser) => {
  const { linkToken } = await createLinkToken({ ...readAuth(req.body), userId: user.id });
  return res.json({ link_token: linkToken });
};

/** POST /api/plaid with { action: exchange | transactions | accounts | disconnect } */
export const handlePlaidAction = async (req: ApiRequest, res: any, user: AuthenticatedUser) => {
  const { action } = req.body || {};
  if (action === "exchange") {
    const publicToken = requireString(req.body, "publicToken");
    const auth = readAuth(req.body);
    encryptAccessToken("check", user.id); // Fail before linking if the server cannot store the token safely.
    const { accessToken, ...connection } = await exchangePublicToken({ ...auth, publicToken });
    return res.json({ ...connection, encryptedAccessToken: encryptAccessToken(accessToken, user.id) });
  }
  if (action !== "transactions" && action !== "accounts" && action !== "disconnect") {
    throw new HttpError(400, "`action` must be exchange, transactions, accounts, or disconnect.");
  }
  // The key is derived from the verified user, so one user's token is useless to another.
  const encrypted = requireString(req.body, "encryptedAccessToken");
  const params = { ...readAuth(req.body), accessToken: decryptAccessToken(encrypted, user.id) };
  if (action === "accounts") return res.json(await getAccounts(params));
  if (action === "disconnect") {
    await removeItem(params);
    return res.json({ success: true });
  }
  const cursor = typeof req.body.cursor === "string" && req.body.cursor ? req.body.cursor : undefined;
  return res.json(await syncTransactions({ ...params, cursor, startDate: optionalDate(req.body.startDate) }));
};

export const registerPlaidRoutes = (app: express.Express, authenticate: typeof requireUser = requireUser) => {
  const route = (path: string, failure: string, run: typeof handlePlaidAction) => app.post(path, async (req, res) => {
    try {
      return await run(req, res, await authenticate(req));
    } catch (error) {
      return sendError(res, error, failure);
    }
  });
  route("/api/plaid/create_link_token", "Failed to create link token.", handleCreateLinkToken);
  route("/api/plaid", "Plaid request failed.", handlePlaidAction);
};
