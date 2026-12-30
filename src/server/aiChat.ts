import type express from "express";
import { AiClientError, callAiChat } from "./aiClient.js";
import { resolveAiConfig, type ServerAiKey } from "./aiConfig.js";
import { getSupabaseAdmin, HttpError, requireUser, sendError, type ApiRequest, type AuthenticatedUser } from "./http.js";
import { enforceAiQuota } from "./rateLimit.js";
import { fetchAllRows } from "../utils/fetchAllRows.js";

interface AiTransaction { date: string; vendor: string; amount: number; category_id: string; category_name: string; notes?: string; uid?: string; }
interface AiIncome { date: string; source: string; amount: number; category: string; notes?: string; uid?: string; }
interface AiCategory { name: string; target_amount: number; uid?: string; }
interface BudgetData { transactions: AiTransaction[]; income: AiIncome[]; categories: AiCategory[]; }

interface BudgetSummary {
  totalIncome: number; totalExpenses: number; netBalance: number;
  categoryPerformance: Array<{ name: string; spent: number; target: number; pct: number }>;
  topVendors: Array<{ vendor: string; total: number }>;
  monthlyTrend: Array<{ month: string; income: number; expenses: number }>;
  transactions: Array<{ date: string; vendor: string; amount: number; category_id: string; category_name: string; notes?: string; }>;
  income: Array<{ date: string; source: string; amount: number; category: string; notes?: string; }>;
  dateRange: { start: string; end: string };
}

const toNumber = (value: unknown) => { if (typeof value === "number" && Number.isFinite(value)) return value; if (typeof value === "string") { const p = Number(value); return Number.isFinite(p) ? p : 0; } return 0; };
const asString = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const formatCurrency = (value: number) => { const s = Number.isFinite(value) ? value : 0; return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(s); };
const monthKey = (date: Date) => date.toISOString().slice(0, 7);
const getMonthlyKeysInRange = (startMonth: string, endMonth: string) => {
  const [sy, sm] = startMonth.split("-").map(Number); const [ey, em] = endMonth.split("-").map(Number);
  const cursor = new Date(sy, sm - 1, 1); const end = new Date(ey, em - 1, 1); const months: string[] = [];
  while (cursor <= end) { months.push(monthKey(cursor)); cursor.setMonth(cursor.getMonth() + 1); }
  return months;
};

const sanitizeTransactions = (txs: AiTransaction[]) => txs.map((i) => ({ date: asString(i.date), vendor: asString(i.vendor), amount: toNumber(i.amount), category_id: asString(i.category_id), category_name: asString(i.category_name), notes: asString(i.notes) })).filter((i) => i.date && i.vendor && i.category_name).sort((a, b) => b.date.localeCompare(a.date));
const sanitizeIncome = (inc: AiIncome[]) => inc.map((i) => ({ date: asString(i.date), source: asString(i.source), amount: toNumber(i.amount), category: asString(i.category), notes: asString(i.notes) })).filter((i) => i.date && i.source).sort((a, b) => b.date.localeCompare(a.date));
const sanitizeCategories = (cats: AiCategory[]) => cats.map((i) => ({ name: asString(i.name), target_amount: toNumber(i.target_amount) })).filter((i) => i.name);

export const buildBudgetSummary = (rawData: BudgetData, now: Date): BudgetSummary => {
  const transactions = sanitizeTransactions(rawData.transactions);
  const income = sanitizeIncome(rawData.income);
  const categories = sanitizeCategories(rawData.categories);
  const totalIncome = income.reduce((s, i) => s + i.amount, 0);
  const totalExpenses = transactions.reduce((s, i) => s + i.amount, 0);
  const netBalance = totalIncome - totalExpenses;
  const spendingByCategory = new Map<string, number>();
  transactions.forEach((i) => spendingByCategory.set(i.category_name, (spendingByCategory.get(i.category_name) || 0) + i.amount));
  const categoryNames = new Set([...categories.map((i) => i.name), ...spendingByCategory.keys()]);
  const targetByCategory = new Map(categories.map((i) => [i.name, i.target_amount]));
  const categoryPerformance = Array.from(categoryNames).map((name) => { const spent = spendingByCategory.get(name) || 0; const target = targetByCategory.get(name) || 0; const pct = target > 0 ? Number(((spent / target) * 100).toFixed(1)) : 0; return { name, spent, target, pct }; }).sort((a, b) => b.spent - a.spent || a.name.localeCompare(b.name));
  const vendorTotals = new Map<string, number>();
  transactions.forEach((i) => vendorTotals.set(i.vendor, (vendorTotals.get(i.vendor) || 0) + i.amount));
  const topVendors = Array.from(vendorTotals.entries()).map(([vendor, total]) => ({ vendor, total })).sort((a, b) => b.total - a.total || a.vendor.localeCompare(b.vendor)).slice(0, 5);
  const allMonths = [...transactions.map((i) => i.date.slice(0, 7)), ...income.map((i) => i.date.slice(0, 7))].filter((m) => /^\d{4}-\d{2}$/.test(m)).sort();
  const startMonth = allMonths[0] || monthKey(now); const endMonth = allMonths[allMonths.length - 1] || monthKey(now);
  const months = getMonthlyKeysInRange(startMonth, endMonth);
  const monthIncomeMap = new Map(months.map((m) => [m, 0])); const monthExpenseMap = new Map(months.map((m) => [m, 0]));
  income.forEach((i) => { const m = i.date.slice(0, 7); if (monthIncomeMap.has(m)) monthIncomeMap.set(m, (monthIncomeMap.get(m) || 0) + i.amount); });
  transactions.forEach((i) => { const m = i.date.slice(0, 7); if (monthExpenseMap.has(m)) monthExpenseMap.set(m, (monthExpenseMap.get(m) || 0) + i.amount); });
  const monthlyTrend = months.map((m) => ({ month: m, income: monthIncomeMap.get(m) || 0, expenses: monthExpenseMap.get(m) || 0 }));
  const allDates = [...transactions.map((i) => i.date), ...income.map((i) => i.date)].filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  return { totalIncome, totalExpenses, netBalance, categoryPerformance, topVendors, monthlyTrend, transactions, income, dateRange: { start: allDates[0] || now.toISOString().slice(0, 10), end: allDates[allDates.length - 1] || now.toISOString().slice(0, 10) } };
};

// Keeps one question well inside the free Gemini tokens-per-minute allowance. Totals,
// categories and monthly trends above the list always cover every transaction.
const MAX_PROMPT_TRANSACTIONS = 1500;

export const buildSystemPrompt = (summary: BudgetSummary, now: Date) => {
  const categories = summary.categoryPerformance.length > 0 ? summary.categoryPerformance.map((c) => `- ${c.name}: spent ${formatCurrency(c.spent)} of ${formatCurrency(c.target)} target (${c.pct}%)`).join("\n") : "- No category data available";
  const vendors = summary.topVendors.length > 0 ? summary.topVendors.map((v) => `- ${v.vendor}: ${formatCurrency(v.total)}`).join("\n") : "- No vendor data available";
  const monthlyTrend = summary.monthlyTrend.length > 0 ? summary.monthlyTrend.map((m) => `- ${m.month}: Income ${formatCurrency(m.income)} | Expenses ${formatCurrency(m.expenses)}`).join("\n") : "- No monthly data available";
  const transactions = summary.transactions.length > 0 ? summary.transactions.slice(0, MAX_PROMPT_TRANSACTIONS).map((i) => `${i.date} | ${i.vendor} | ${formatCurrency(i.amount)} | ${i.category_name}${i.notes ? ` | ${i.notes}` : ""}`).join("\n") : "No transactions found.";
  const income = summary.income.length > 0 ? summary.income.map((i) => `${i.date} | ${i.source} | ${formatCurrency(i.amount)} | ${i.category}`).join("\n") : "No income records found.";
  return ["You are a friendly, sharp personal finance assistant for VibeBudget.", "Answer accurately and concisely, using only the budget data below. Never invent transactions or amounts. If the data does not cover a question, say so.", `Today's date is ${now.toISOString().slice(0, 10)}.`, `User's Budget Summary (${summary.dateRange.start} to ${summary.dateRange.end})`, `Total Income: ${formatCurrency(summary.totalIncome)}`, `Total Expenses: ${formatCurrency(summary.totalExpenses)}`, `Net Balance: ${formatCurrency(summary.netBalance)}`, "", "Category Performance", categories, "", "Top Vendors by Spend", vendors, "", "Monthly Trend", monthlyTrend, "", summary.transactions.length > MAX_PROMPT_TRANSACTIONS ? `Latest ${MAX_PROMPT_TRANSACTIONS} of ${summary.transactions.length} transactions (older ones are only in the totals above; say so if asked for older details)` : "All Transactions", transactions, "", "All Income Records", income].join("\n");
};

const loadUserBudgetData = async (uid: string): Promise<BudgetData> => {
  const admin = getSupabaseAdmin();
  const load = <T,>(table: string, columns: string) =>
    fetchAllRows<T>(() => admin.from(table).select(columns).eq("user_id", uid).eq("deleted", false));
  const [transactions, income, categories] = await Promise.all([
    load<AiTransaction>("transactions", "date, vendor, amount, category_id, category_name, notes"),
    load<AiIncome>("income", "date, source, amount, category, notes"),
    load<AiCategory>("categories", "name, target_amount"),
  ]);
  return { transactions, income, categories };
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
