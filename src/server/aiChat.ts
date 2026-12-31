import type express from "express";
import { AiClientError, callAiChat } from "./aiClient.js";
import { resolveAiConfig, type ServerAiKey } from "./aiConfig.js";
import { getSupabaseAdmin, HttpError, requireUser, sendError, type ApiRequest, type AuthenticatedUser } from "./http.js";
import { enforceAiQuota } from "./rateLimit.js";
import { fetchAllRows } from "../utils/fetchAllRows.js";
import { byMonth, compareCategories, createLedger, formatMoney, monthRange, stillToSpend, totalsIn, totalsOf, usualSpending, type Entry, type Range, type Spendable, type Totals, type UsualSpending } from "../utils/money.js";
import { listMonthsInclusive } from "../utils/recurring.js";
import type { Income, Preferences, Transaction } from "../types.js";

interface AiTransaction { date: string; vendor: string; amount: number; currency?: string | null; category_id: string; category_name: string; notes?: string }
interface AiIncome { date: string; source: string; amount: number; currency?: string | null; category_id?: string; category: string; notes?: string }
interface AiCategory { id?: string; name: string; target_amount: number }
interface BudgetData { transactions: AiTransaction[]; income: AiIncome[]; categories: AiCategory[]; incomeCategories?: AiCategory[]; preferences?: Preferences }

export interface BudgetSummary {
  totals: Totals; thisMonth: Totals;
  /** This month against its monthly budget. */
  categories: Array<{ name: string; flow: "spent" | "invested"; amount: number; budget: number }>;
  /** Only the categories that have a budget. */
  budget: Spendable | null; usual: UsualSpending | null;
  topShops: Array<{ name: string; total: number }>;
  months: Array<Totals & { month: string }>;
  /** Newest first. */
  entries: Array<Entry & { notes: string }>;
  range: Range; currency: string;
}

const asString = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/** The same calculations as the pages use, so the assistant cannot give another answer than the screen. */
export const buildBudgetSummary = (data: BudgetData, now: Date): BudgetSummary => {
  const notes = new Map<string, string>();
  const rows = <T extends AiTransaction | AiIncome>(list: T[], kind: string) => list.map((item, index) => {
    const id = `${kind}${index}`; notes.set(id, asString(item.notes));
    return { ...item, id, currency: item.currency || undefined };
  });
  const categories = (list: AiCategory[] = []) => list.map((item) => ({ id: item.id || item.name, name: item.name, target_amount: Number(item.target_amount) || 0 }));
  const ledger = createLedger({
    transactions: rows(data.transactions, "t") as unknown as Transaction[], income: rows(data.income, "i") as unknown as Income[],
    expenseCategories: categories(data.categories), incomeCategories: categories(data.incomeCategories), preferences: data.preferences,
  });
  const today = now.toISOString().slice(0, 10); const month = monthRange(today.slice(0, 7)); const { entries } = ledger;
  const first = entries[0]?.date || today; const last = entries[entries.length - 1]?.date || today;
  const shops = new Map<string, { name: string; total: number }>();
  for (const entry of entries) if (entry.flow === "spent") { const shop = shops.get(entry.shop) || { name: entry.name, total: 0 }; shop.total += entry.amount; shops.set(entry.shop, shop); }
  return {
    totals: totalsOf(entries), thisMonth: totalsIn(ledger, month),
    categories: (["spent", "invested"] as const).flatMap((flow) => compareCategories(ledger, month, flow, []).map((item) => ({ name: item.name, flow, amount: item.amount, budget: item.target }))),
    budget: stillToSpend(ledger, today), usual: usualSpending(ledger, today),
    topShops: [...shops.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name)).slice(0, 5),
    months: byMonth(ledger, listMonthsInclusive(first.slice(0, 7), last.slice(0, 7))),
    entries: [...entries].reverse().map((entry) => ({ ...entry, notes: notes.get(entry.id) || "" })),
    range: { start: first, end: last }, currency: data.preferences?.baseCurrency || "CAD",
  };
};

// Keeps one question well inside the free Gemini tokens-per-minute allowance. Totals,
// categories and monthly trends above the list always cover every transaction.
const MAX_PROMPT_TRANSACTIONS = 1500;

export const buildSystemPrompt = (summary: BudgetSummary, now: Date) => {
  const money = (value: number) => formatMoney(value, summary.currency);
  const line = ({ made, spent, invested, leftOver }: Totals) => `Made ${money(made)} | Spent ${money(spent)} | Invested ${money(invested)} | Left over ${money(leftOver)}`;
  const list = (rows: string[], empty: string) => (rows.length > 0 ? rows.join("\n") : empty);
  const out = summary.entries.filter((entry) => entry.flow !== "made"); const income = summary.entries.filter((entry) => entry.flow === "made");
  const { budget, usual } = summary; const gap = budget ? budget.budget - budget.spent + budget.used : 0;
  return [
    "You are a friendly, sharp personal finance assistant for VibeBudget.",
    "Answer accurately and concisely, using only the budget data below. Never invent transactions or amounts. If the data does not cover a question, say so.",
    "Made - Spent - Invested = Left over. Invested covers investments and savings, and is never spending. Left over is not a bank balance: the app does not know bank balances.",
    `Today's date is ${now.toISOString().slice(0, 10)}. All amounts are in ${summary.currency}.`,
    "", `This month so far: ${line(summary.thisMonth)}`,
    `Everything from ${summary.range.start} to ${summary.range.end}: ${line(summary.totals)}`,
    ...(budget ? [`Budget this month: ${money(budget.spent)} spent of ${money(budget.budget)}, ${money(Math.abs(gap))} ${gap < 0 ? "over" : "left before bills that are still to come"}. This counts only the ${budget.categories === 1 ? "one category" : `${budget.categories} categories`} with a budget. Another ${money(budget.elsewhere)} was spent in categories without a budget. Never compare all spending with this budget.${budget.used > 0 ? ` ${money(budget.used)} of the spending was paid from money set aside in earlier months, so it does not count against the budget.` : ""}${budget.setAside > 0 ? ` Another ${money(budget.setAside)} is set aside this month for costs that do not come every month. That is a plan, not spending.` : ""}`] : ["No budgets are set."]),
    ...(usual ? [`Usual spending: ${money(usual.byNow)} by this day of the month, ${money(usual.month)} in a whole month.${budget && usual.isMostlyWithoutBudget ? " The budgets cover less than half of that, so judge the month by usual spending first, not by the budget." : ""}`] : []),
    "", "Categories this month, with their monthly budget",
    list(summary.categories.map((item) => `- ${item.name}${item.flow === "invested" ? " (invested)" : ""}: ${money(item.amount)}${item.budget > 0 ? ` of ${money(item.budget)}` : ", no budget"}`), "- No categories"),
    "", "Shops with the most spending, all time", list(summary.topShops.map((shop) => `- ${shop.name}: ${money(shop.total)}`), "- None"),
    "", "Month by month", list(summary.months.map((row) => `- ${row.month}: ${line(row)}`), "- No entries"),
    "", out.length > MAX_PROMPT_TRANSACTIONS ? `Latest ${MAX_PROMPT_TRANSACTIONS} of ${out.length} transactions (older ones are only in the totals above; say so if asked for older details)` : "All transactions",
    list(out.slice(0, MAX_PROMPT_TRANSACTIONS).map((entry) => `${entry.date} | ${entry.name} | ${money(entry.amount)} | ${entry.category}${entry.notes ? ` | ${entry.notes}` : ""}`), "No transactions found."),
    "", "All income", list(income.map((entry) => `${entry.date} | ${entry.name} | ${money(entry.amount)} | ${entry.category}`), "No income found."),
  ].join("\n");
};

const loadUserBudgetData = async (uid: string): Promise<BudgetData> => {
  const admin = getSupabaseAdmin();
  const load = <T,>(table: string, columns: string) =>
    fetchAllRows<T>(() => admin.from(table).select(columns).eq("user_id", uid).eq("deleted", false));
  const [transactions, income, categories, incomeCategories, profile] = await Promise.all([
    load<AiTransaction>("transactions", "date, vendor, amount, currency, category_id, category_name, notes"),
    load<AiIncome>("income", "date, source, amount, currency, category_id, category, notes"),
    load<AiCategory>("categories", "id, name, target_amount"),
    load<AiCategory>("income_categories", "id, name, target_amount"),
    admin.from("users").select("preferences").eq("id", uid).maybeSingle(),
  ]);
  // Without the currency and the invested categories the answers would be wrong, so do not guess.
  if (profile.error) throw profile.error;
  return { transactions, income, categories, incomeCategories, preferences: profile.data?.preferences || undefined };
};

const MAX_MESSAGES = 20;
const MAX_MESSAGE_CHARS = 4000;

const sanitizeMessages = (messages: unknown) => (Array.isArray(messages) ? messages : [])
  .filter((item): item is { role: "user" | "assistant"; content: string } =>
    (item?.role === "user" || item?.role === "assistant") && typeof item.content === "string" && Boolean(item.content.trim()))
  .slice(-MAX_MESSAGES)
  .map(({ role, content }) => ({ role, content: content.trim().slice(0, MAX_MESSAGE_CHARS) }));

export interface AiChatDependencies {
  authenticate: (req: ApiRequest) => Promise<AuthenticatedUser>;
  loadUserBudgetData: (uid: string) => Promise<BudgetData>;
  enforceQuota: typeof enforceAiQuota;
  callModel: typeof callAiChat;
  /** The app owner's key. Overridden in self-hosted mode, where it can live in the local database. */
  serverKey?: () => ServerAiKey;
  now: () => Date;
}

const defaultDependencies: AiChatDependencies = {
  authenticate: requireUser, loadUserBudgetData, enforceQuota: enforceAiQuota, callModel: callAiChat, now: () => new Date(),
};

/** POST /api/chat, shared by the Vercel function and the Express server. */
export const createChatHandler = (overrides: Partial<AiChatDependencies> = {}) => {
  const deps = { ...defaultDependencies, ...overrides };
  return async (req: any, res: any) => {
    try {
      const user = await deps.authenticate(req);
      const messages = sanitizeMessages(req.body?.messages);
      if (messages.length === 0) throw new HttpError(400, "`messages` must include at least one valid message.");
      const { config, usesOwnKey } = resolveAiConfig(req.body?.aiConfig, deps.serverKey?.());
      await deps.enforceQuota("chat", user.id, usesOwnKey);
      const now = deps.now();
      const summary = buildBudgetSummary(await deps.loadUserBudgetData(user.id), now);
      const reply = await deps.callModel(config, [{ role: "system", content: buildSystemPrompt(summary, now) }, ...messages]);
      return res.status(200).json({ reply });
    } catch (error) {
      if (error instanceof AiClientError) return res.status(error.status === 429 ? 429 : 502).json({ error: error.message });
      return sendError(res, error, "AI request failed.");
    }
  };
};

export const registerAiChatRoute = (app: express.Express, overrides: Partial<AiChatDependencies> = {}) => {
  app.post("/api/chat", createChatHandler(overrides));
};
