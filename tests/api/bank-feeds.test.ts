import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handlePlaidAction, syncTransactions } from "../../src/server/plaid";
import { createTellerHandler, getAgent, positiveRaisesBalance, type RawTellerTransaction, type TellerRequest } from "../../src/server/teller";
import { decryptAccessToken, encryptAccessToken } from "../../src/server/tokenCrypto";

const user = { id: "user-1", email: null };
const keys = { clientId: "client", secret: "secret", environment: "sandbox" as const };

const call = async (handler: (req: any, res: any, user: any) => unknown, body: unknown, as = user) => {
  let payload: any;
  await handler({ headers: {}, body }, { json: (value: unknown) => { payload = value; }, status: () => ({ json: () => undefined }) }, as);
  return payload;
};

beforeEach(() => { vi.stubEnv("PLAID_ENCRYPTION_PEPPER", "0123456789abcdef0123456789abcdef"); });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("stored bank tokens", () => {
  it("open only for the user they were made for", () => {
    const encrypted = encryptAccessToken("access-sandbox-1", "user-1");
    expect(encrypted).not.toContain("access-sandbox-1");
    expect(decryptAccessToken(encrypted, "user-1")).toBe("access-sandbox-1");
    expect(() => decryptAccessToken(encrypted, "user-2")).toThrow();
    expect(() => decryptAccessToken(`${encrypted.slice(0, -4)}AAAA`, "user-1")).toThrow();
  });

  it("cannot be created without the server secret", () => {
    vi.stubEnv("PLAID_ENCRYPTION_PEPPER", "");
    expect(() => encryptAccessToken("token", "user-1")).toThrow(/PLAID_ENCRYPTION_PEPPER/);
  });
});

describe("Plaid", () => {
  const raw = (id: string, amount: number, extra = {}) => ({
    transaction_id: id, account_id: "acc", date: "2026-12-10", name: `Name ${id}`, merchant_name: `Shop ${id}`, amount,
    iso_currency_code: "CAD", pending: false, personal_finance_category: { primary: "FOOD_AND_DRINK", detailed: "FOOD_AND_DRINK_GROCERIES" }, ...extra,
  });
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const page = (added: unknown[], next_cursor: string, has_more: boolean, extra = {}) =>
    reply({ added, modified: [], removed: [], next_cursor, has_more, accounts: [{ account_id: "acc", name: "Chequing" }], ...extra });

  it("reads every page and separates money in from money out", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(page([raw("a", 12.5), raw("p", 3, { pending: true })], "c1", true))
      .mockResolvedValueOnce(page([raw("b", -40), raw("old", 9, { date: "2026-11-01" })], "c2", false, { removed: [{ transaction_id: "gone" }] }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await syncTransactions({ ...keys, accessToken: "t", cursor: "c0", startDate: "2026-12-01" });
    expect(fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body).cursor)).toEqual(["c0", "c1"]);
    expect(result.added.map((tx) => [tx.transactionId, tx.direction, tx.amount, tx.accountName])).toEqual([["a", "out", 12.5, "Chequing"], ["b", "in", 40, "Chequing"]]);
    expect(result).toMatchObject({ removed: ["gone"], nextCursor: "c2" });
  });

  it("starts again from the first cursor when data changes while reading", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(page([raw("a", 1)], "c1", true))
      .mockResolvedValueOnce(reply({ error_code: "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION", error_message: "changed" }, 400))
      .mockResolvedValueOnce(page([raw("a", 1)], "c9", false));
    vi.stubGlobal("fetch", fetchMock);
    const result = await syncTransactions({ ...keys, accessToken: "t", cursor: "c0" });
    expect(JSON.parse(fetchMock.mock.calls[2][1].body).cursor).toBe("c0");
    expect(result.added).toHaveLength(1);
  });

  it("never returns the raw access token, and disconnects at Plaid", async () => {
    const paths: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      paths.push(new URL(url).pathname);
      return reply({ access_token: "access-sandbox-1", item_id: "item", item: { item_id: "item" }, institution: { name: "Bank" }, removed: true });
    }));
    const connection = await call(handlePlaidAction, { action: "exchange", publicToken: "public", ...keys });
    expect(JSON.stringify(connection)).not.toContain("access-sandbox-1");
    await expect(call(handlePlaidAction, { action: "disconnect", encryptedAccessToken: connection.encryptedAccessToken, ...keys }, { id: "user-2", email: null })).rejects.toThrow();
    expect(await call(handlePlaidAction, { action: "disconnect", encryptedAccessToken: connection.encryptedAccessToken, ...keys })).toEqual({ success: true });
    expect(paths).toContain("/item/remove");
  });
});

describe("Teller", () => {
  const tx = (id: string, amount: string, running_balance: string | null, extra = {}): RawTellerTransaction => ({
    id, account_id: "acc", date: "2026-12-10", description: `Desc ${id}`, amount, running_balance, type: "card_payment", status: "posted",
    details: { category: "dining", counterparty: { name: "Cafe", type: "organization" } }, ...extra,
  });
  const account = (id: string, type: string) => ({ id, name: id, last_four: "1234", type, subtype: "x", currency: "USD", institution: { id: "b", name: "Bank" } });

  it("works out the meaning of the sign from the running balance", () => {
    expect(positiveRaisesBalance([tx("2", "-5.00", "95.00"), tx("1", "10.00", "100.00")])).toBe(true);
    expect(positiveRaisesBalance([tx("2", "5.00", "95.00"), tx("1", "-10.00", "100.00")])).toBe(false);
  });

  it("syncs bank accounts and credit cards, and reports an account that fails", async () => {
    const request: TellerRequest = async (_auth, path) => {
      if (path === "/accounts") return [account("chequing", "depository"), account("card", "credit"), account("broken", "depository")] as any;
      if (path.includes("/chequing/")) return [tx("pay", "1000.00", "1100.00"), tx("coffee", "-4.50", "100.00"), tx("wait", "-1.00", null, { status: "pending" })] as any;
      if (path.includes("/card/")) return [tx("dinner", "60.00", "160.00"), tx("lunch", "20.00", "100.00")] as any;
      throw new Error("needs a new login");
    };
    const handler = createTellerHandler(request);
    const { encryptedAccessToken, accounts } = await call(handler, { action: "connect", accessToken: "raw-token", environment: "sandbox" });
    expect(accounts).toHaveLength(3);
    const result = await call(handler, { action: "sync-all", encryptedAccessToken, environment: "sandbox", startDate: "2026-12-01" });
    expect(result.transactions.map((item: any) => [item.transactionId, item.direction, item.amount])).toEqual([
      ["pay", "in", 1000], ["coffee", "out", 4.5], ["dinner", "out", 60], ["lunch", "out", 20],
    ]);
    expect(result.errors).toEqual([{ account: "broken", error: "needs a new login" }]);
  });

  it("never shares a connection between different certificates", () => {
    expect(getAgent()).toBe(getAgent());
    expect(() => getAgent("not a certificate", "not a key")).toThrow(/not a valid PEM/);
  });
});
