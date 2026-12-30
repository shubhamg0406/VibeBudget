import { HttpError } from "./http.js";

const parseCurrency = (value: unknown) => {
  if (typeof value !== "string" || !/^[A-Za-z]{3}$/.test(value)) {
    throw new HttpError(400, "`from` and `to` must be three-letter currency codes (e.g. ?from=USD&to=CAD).");
  }
  return value.toUpperCase();
};

export const getExchangeRate = async (rawFrom: unknown, rawTo: unknown) => {
  const from = parseCurrency(rawFrom);
  const to = parseCurrency(rawTo);
  const timestamp = new Date().toISOString();
  if (from === to) return { from, to, rate: 1, timestamp };
  const response = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${from}${to}=X?interval=1d&range=1d`, {
    headers: { "User-Agent": "Mozilla/5.0", Accept: "application/json" },
  }).catch(() => null);
  if (!response?.ok) throw new HttpError(502, `The exchange-rate service is unavailable${response ? ` (${response.status})` : ""}.`);
  const data = await response.json().catch(() => null) as { chart?: { result?: Array<{ meta?: { regularMarketPrice?: number } }> } } | null;
  const rate = data?.chart?.result?.[0]?.meta?.regularMarketPrice;
  if (typeof rate !== "number" || !(rate > 0)) throw new HttpError(502, `Rate not available for ${from}/${to}`);
  return { from, to, rate, timestamp };
};
