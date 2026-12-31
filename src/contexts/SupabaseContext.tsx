import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { FALLBACK_CATEGORY, sameCategory, STARTING_CATEGORIES } from "../utils/startingCategories";
import { supabase } from "../lib/supabase";
import { EntryRef,
  AiProviderConfig, Category, DriveConnection, ExpenseCategory, ImportBatch, ImportCommitOptions,
  ImportCommitSummary, ImportPreviewOptions, ImportSource, Income, IncomeCategory,
  PlaidCategoryMapping, PlaidConnection, PlaidCredentials, Preferences, RecurringRule, TellerCategoryMapping, TellerConnection, TellerCredentials,
  Transaction, UpcomingRecurringInstance,
} from "../types";
import { applyPlan, checkStored, loadDeletedSheetRows, PENDING_LIMIT_MS, revertImport } from "../sheets/apply";
import { readWorkbook } from "../sheets/detect";
import { loadGoogleSheet, loadSharedSheet, SheetAccessError } from "../sheets/load";
import { getConnection, hasChanges, needsReview, nextConnection, planImport, portableState, sheetTag, type Budget, type SheetPlan } from "../sheets/plan";
import type { ImportJournal, SheetConnection, SheetState, SheetWorkbook } from "../sheets/types";
import {
  createBudgetDataFile, ensureBudgetFile, ensureVibeBudgetFolder, parseBudgetDataFile,
  readBudgetFileContent, updateBudgetFileContent,
} from "../utils/googleDrive";
import { GOOGLE_FILE_SCOPES, signInWithGoogle } from "../lib/auth";
import { computeUpcoming, materializeRule } from "../utils/recurring";
import { cleanKinds, renameKind } from "../utils/categoryKinds";
import { mergeSetAside } from "../utils/setAside";
import { normalizeCategoryName } from "../utils/categoryNames";
import { getTodayStr } from "../utils/dateUtils";
import { previewImportBatch } from "../utils/importPipeline";
import { mapPlaidCategory, mapPlaidIncomeCategory } from "../utils/plaidCategoryMap";
import { mapTellerCategory, mapTellerIncomeCategory } from "../utils/tellerCategoryMap";
import { apiJson } from "../lib/api";
import {
  clearTransactionsCache, deleteOtherCategories, hasAnyRow, loadDeletedImports, loadSheetState, loadTable, moveAllToCategory, patchRows, readTransactionsCache, renameCategoryOnRows,
  requireUserId, saveExpenseCategories, saveIncome, saveIncomeCategories, saveRecurringRules, saveTransactions,
  softDeleteRows, syncTransactions, wipeTable, writeTransactionsCache,
} from "../lib/budgetDb";
import type { User as FirebaseUser } from "./FirebaseUserType";

const GOOGLE_ACCESS_TOKEN_KEY = "vibebudgetGoogleAccessToken";
const GOOGLE_ACCESS_TOKEN_EXPIRES_AT_KEY = "vibebudgetGoogleAccessTokenExpiresAt";
const GOOGLE_ACCESS_TOKEN_OWNER_EMAIL_KEY = "vibebudgetGoogleAccessTokenOwnerEmail";
const GOOGLE_ACCESS_TOKEN_TTL_MS = 50 * 60 * 1000;
const LOCAL_STATE_KEY = "vibebudgetLocalState";
const DEFAULT_BUDGET_FILE_NAME = "budget.json";
const DEFAULT_CORE_EXCLUDED = ["Canada Investments", "India Transfer Investment"];

const DEFAULT_PREFERENCES: Preferences = { baseCurrency: "CAD", exchangeRates: [], coreExcludedCategories: DEFAULT_CORE_EXCLUDED };

const stripUndefinedFields = <T,>(value: T): T => {
  if (Array.isArray(value)) return value.map((item) => stripUndefinedFields(item)) as T;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined).map(([k, v]) => [k, stripUndefinedFields(v)]);
    return Object.fromEntries(entries) as T;
  }
  return value;
};

const getIsoNow = () => new Date().toISOString();

const readStoredGoogleAccessToken = () => {
  const token = sessionStorage.getItem(GOOGLE_ACCESS_TOKEN_KEY) || localStorage.getItem(GOOGLE_ACCESS_TOKEN_KEY);
  if (!token) return null;
  const expiresAtRaw = sessionStorage.getItem(GOOGLE_ACCESS_TOKEN_EXPIRES_AT_KEY) || localStorage.getItem(GOOGLE_ACCESS_TOKEN_EXPIRES_AT_KEY);
  const expiresAt = expiresAtRaw ? Number.parseInt(expiresAtRaw, 10) : 0;
  if (!expiresAt || expiresAt <= Date.now()) {
    localStorage.removeItem(GOOGLE_ACCESS_TOKEN_KEY); sessionStorage.removeItem(GOOGLE_ACCESS_TOKEN_KEY);
    localStorage.removeItem(GOOGLE_ACCESS_TOKEN_EXPIRES_AT_KEY); sessionStorage.removeItem(GOOGLE_ACCESS_TOKEN_EXPIRES_AT_KEY);
    return null;
  }
  return token;
};

const readStoredGoogleAccessTokenOwnerEmail = () =>
  sessionStorage.getItem(GOOGLE_ACCESS_TOKEN_OWNER_EMAIL_KEY) || localStorage.getItem(GOOGLE_ACCESS_TOKEN_OWNER_EMAIL_KEY);

const hasRequiredSheetsScopes = async (token: string) => {
  try {
    const response = await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(token)}`);
    if (!response.ok) return false;
    const payload = await response.json() as { scope?: string };
    const scopeSet = new Set(String(payload.scope || "").split(" ").filter(Boolean));
    return GOOGLE_FILE_SCOPES.every((scope) => scopeSet.has(scope));
  } catch { return false; }
};

const FALLBACK_EXPENSE_CATEGORY_NAME = FALLBACK_CATEGORY.expense;

const normalizeExpenseCategoryName = (name: string) => {
  const n = normalizeCategoryName(name);
  return n || FALLBACK_EXPENSE_CATEGORY_NAME;
};

const dedupeCategoriesByName = <T extends { id: string; name: string; target_amount: number }>(categories: T[]) => {
  const byName = new Map<string, T>();
  categories.forEach((c) => {
    const name = normalizeCategoryName(c.name);
    if (!name) return;
    const existing = byName.get(name);
    if (!existing) { byName.set(name, { ...c, name }); return; }
    if ((existing.target_amount || 0) === 0 && (c.target_amount || 0) !== 0) byName.set(name, { ...existing, name, target_amount: c.target_amount });
  });
  return Array.from(byName.values()).sort((a, b) => a.name.localeCompare(b.name));
};

const startingCategories = (kind: "expense" | "income"): ExpenseCategory[] => STARTING_CATEGORIES[kind].map((name) => ({ id: crypto.randomUUID(), name, target_amount: 0 }));

const migrateExpenseCategories = (categories: ExpenseCategory[]) => dedupeCategoriesByName(categories.map((c) => ({ ...c, name: normalizeExpenseCategoryName(c.name) })));
const migrateIncomeCategories = (categories: IncomeCategory[]) => dedupeCategoriesByName(categories.map((c) => ({ ...c, name: normalizeCategoryName(c.name) })));
/**
 * An empty list stays empty when the person deleted their categories. Accounts from before categories
 * were stored have no rows at all, not even deleted ones. Those give null, and see the starting list.
 */
const loadCategories = async (kind: "expense" | "income", uid: string): Promise<ExpenseCategory[] | null> => {
  const table = kind === "expense" ? "categories" : "income_categories";
  const saved = await loadTable<ExpenseCategory>(table, uid);
  if (saved.length === 0 && !await hasAnyRow(table, uid)) return null;
  return kind === "expense" ? migrateExpenseCategories(saved) : migrateIncomeCategories(saved);
};
const migrateTransactions = (txs: Transaction[]) => txs.map((t) => ({ ...t, category_name: normalizeExpenseCategoryName(t.category_name) }));
const migrateIncomeRecords = (items: Income[]) => items.map((i) => ({ ...i, category: normalizeCategoryName(i.category) }));
const migrateExcludedCategories = (cats?: string[]) => Array.from(new Set((cats || DEFAULT_CORE_EXCLUDED).map(normalizeCategoryName)));

// Anything a newer version added stays, so an older one that is still open cannot remove it.
const normalizePreferences = (prefs?: Preferences | null): Preferences => ({
  ...prefs,
  baseCurrency: prefs?.baseCurrency || DEFAULT_PREFERENCES.baseCurrency,
  exchangeRates: Array.isArray(prefs?.exchangeRates) ? prefs!.exchangeRates : [],
  coreExcludedCategories: migrateExcludedCategories(prefs?.coreExcludedCategories),
  categoryKinds: cleanKinds(prefs?.categoryKinds),
});

const SESSION_CACHE_VERSION = 'v1';
const getSessionKey = (uid: string, name: string) => `vb_session_${name}_${SESSION_CACHE_VERSION}:${uid}`;
const readSessionCache = <T,>(uid: string, name: string): T[] | null => {
  try { const raw = sessionStorage.getItem(getSessionKey(uid, name)); return raw ? (JSON.parse(raw) as T[]) : null; } catch { return null; }
};
const writeSessionCache = <T,>(uid: string, name: string, data: T[]): void => { try { sessionStorage.setItem(getSessionKey(uid, name), JSON.stringify(data)); } catch { /* storage full */ } };
const clearSessionCache = (uid: string, name: string): void => { sessionStorage.removeItem(getSessionKey(uid, name)); };

const normalizeProviderToken = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

interface UserProfileDocument {
  budgetId: string; email: string; displayName?: string | null; photoURL?: string | null;
  preferences?: Preferences; googleSheetsConfig?: SheetState | null;
  driveConnection?: DriveConnection | null; plaidConnection?: PlaidConnection | null;
  plaidCategoryMappings?: PlaidCategoryMapping[]; tellerConnection?: TellerConnection | null;
  tellerCategoryMappings?: TellerCategoryMapping[]; lastSyncedAt?: string | null;
  aiConfig?: AiProviderConfig | null;
}

type PlaidAccount = import("../types").PlaidAccount;
type PlaidTransaction = import("../types").PlaidTransaction;
type TellerAccount = import("../types").TellerAccount;
type TellerEnrollment = import("../types").TellerEnrollment;
type TellerTransaction = import("../types").TellerTransaction;

interface BankRow {
  __row: [date: string, name: string, amount: number, category: string, notes: string];
  __sourceId: string;
  __currency?: string;
  __rawDescription: string;
}

const PROFILE_COLUMNS: Record<keyof UserProfileDocument, string> = {
  budgetId: "budget_id", email: "email", displayName: "display_name", photoURL: "photo_url", preferences: "preferences",
  googleSheetsConfig: "google_sheets_config", driveConnection: "drive_connection", plaidConnection: "plaid_connection",
  plaidCategoryMappings: "plaid_category_mappings", tellerConnection: "teller_connection",
  tellerCategoryMappings: "teller_category_mappings", lastSyncedAt: "last_synced_at", aiConfig: "ai_config",
};

export interface FirebaseContextType {
  user: FirebaseUser | null; loading: boolean; authError: string | null; clearAuthError: () => void;
  onboardingCompleted: boolean; onboardingStep: number;
  saveOnboardingStep: (step: number) => Promise<void>;
  completeOnboarding: () => Promise<void>;
  budgetId: string | null; ownerEmail: string | null; sharedUsers: string[];
  expenseCategories: ExpenseCategory[]; incomeCategories: IncomeCategory[]; categories: Category[];
  transactions: Transaction[]; income: Income[]; recurringRules: RecurringRule[];
  preferences: Preferences; updatePreferences: (prefs: Partial<Preferences>) => Promise<void>; updateSingleExchangeRate: (currency: string, patch: Partial<import("../types").ExchangeRate>) => Promise<void>;
  signIn: () => Promise<void>; logout: () => Promise<void>;
  addTransaction: (data: Omit<Transaction, "id">) => Promise<void>;
  updateTransaction: (id: string, data: Partial<Transaction>) => Promise<void>;
  deleteTransaction: (id: string) => Promise<void>; refreshTransactionsNow: (options?: { complete?: boolean }) => Promise<number>;
  addIncome: (data: Omit<Income, "id">) => Promise<void>;
  updateIncome: (id: string, data: Partial<Income>) => Promise<void>;
  deleteIncome: (id: string) => Promise<void>;
  deleteEntries: (refs: EntryRef[]) => Promise<void>;
  /** Brings back entries that were just deleted, with the same ids, so that a sheet still recognises them. */
  restoreEntries: (items: { expenses: Transaction[]; income: Income[] }) => Promise<void>;
  setEntriesCategory: (refs: EntryRef[], category: { id: string; name: string }) => Promise<void>;
  createRecurringRule: (data: Omit<RecurringRule, "id" | "uid" | "created_at" | "updated_at" | "frequency">) => Promise<string>;
  updateRecurringRule: (id: string, data: Partial<Pick<RecurringRule, "is_active" | "end_date" | "amount" | "notes">>) => Promise<void>;
  deleteRecurringRule: (id: string) => Promise<void>;
  generateRecurringTransactions: () => Promise<{ generated: number; skipped: number }>;
  getUpcomingRecurring: (days?: number) => UpcomingRecurringInstance[];
  updateExpenseCategoryTarget: (id: string, target: number) => Promise<void>;
  updateIncomeCategoryTarget: (id: string, target: number) => Promise<void>;
  updateCategoryTarget: (id: string, target: number) => Promise<void>;
  addExpenseCategory: (name: string, targetAmount: number) => Promise<void>;
  addIncomeCategory: (name: string, targetAmount: number) => Promise<void>;
  deleteExpenseCategory: (id: string) => Promise<void>;
  deleteIncomeCategory: (id: string) => Promise<void>;
  updateExpenseCategoryName: (id: string, name: string) => Promise<void>;
  updateIncomeCategoryName: (id: string, name: string) => Promise<void>;
  previewImport: (source: ImportSource, payload: string | unknown[] | Record<string, unknown>, options?: ImportPreviewOptions) => ImportBatch;
  commitImport: (batch: ImportBatch, options?: ImportCommitOptions, onProgress?: (current: number, total: number) => void) => Promise<ImportCommitSummary>;
  importData: (type: string, data: any[], isUpsert?: boolean, onProgress?: (current: number, total: number) => void) => Promise<ImportCommitSummary>;
  wipeData: (type: string) => Promise<void>; backupToDrive: () => Promise<void>; syncToCloud: () => Promise<void>; shareBudget: (email: string) => Promise<void>;
  /** Google sign-in for files: needed for private sheets and for the Drive backup. */
  googleSheetsConnected: boolean; connectGoogleSheets: () => Promise<void>; disconnectGoogleSheets: () => void;
  googleSheetsConfig: SheetState | null; sheetConnection: SheetConnection | null; lastImport: ImportJournal | null;
  readSheet: (spreadsheetId: string, access: SheetConnection["access"]) => Promise<SheetWorkbook>;
  /** Loads the newest entries and returns the rows of this sheet that were deleted in the app. */
  prepareSheetImport: (spreadsheetId?: string) => Promise<{ deletedIds: Set<string>; budget: Budget }>;
  importSheet: (plan: SheetPlan, connection?: SheetConnection) => Promise<void>;
  /** "review" means that something needs a look first, so nothing was saved. */
  refreshSheet: () => Promise<{ status: "review" } | { status: "done"; added: number; changed: number; plan?: SheetPlan }>;
  undoLastImport: () => Promise<void>; disconnectSheet: () => Promise<void>;
  restoreSheetConnection: (state: SheetState | null) => Promise<void>;
  backingUp: boolean; isSyncing: boolean; lastSynced: Date | null; driveConnection: DriveConnection | null;
  driveConnected: boolean; driveSyncError: string | null; connectDriveFolder: (folderRef?: string) => Promise<void>;
  previewBudgetFromDrive: () => Promise<ImportBatch>; loadBudgetFromDrive: () => Promise<void>; disconnectDriveFolder: () => void;
  googleSheetsAccessToken: string | null; plaidConnected: boolean; plaidConnection: PlaidConnection | null;
  plaidSyncing: boolean; plaidError: string | null; plaidCredentials: PlaidCredentials | null;
  plaidCategoryMappings: PlaidCategoryMapping[]; connectPlaid: (publicToken: string) => Promise<void>;
  disconnectPlaid: () => Promise<void>; syncPlaidTransactions: () => Promise<ImportCommitSummary>;
  fetchPlaidAccounts: () => Promise<import("../types").PlaidAccount[]>;
  setPlaidCredentials: (creds: PlaidCredentials | null) => void; setPlaidCategoryMappings: (mappings: PlaidCategoryMapping[]) => void;
  tellerConnected: boolean; tellerConnection: TellerConnection | null; tellerSyncing: boolean; tellerError: string | null;
  tellerCredentials: TellerCredentials | null; tellerCategoryMappings: TellerCategoryMapping[];
  connectTeller: (enrollment: import("../types").TellerEnrollment) => Promise<void>; disconnectTeller: () => Promise<void>;
  syncTellerTransactions: () => Promise<ImportCommitSummary>; fetchTellerAccounts: () => Promise<import("../types").TellerAccount[]>;
  setTellerCredentials: (creds: TellerCredentials | null) => void; setTellerCategoryMappings: (mappings: TellerCategoryMapping[]) => void;
  aiConfig: AiProviderConfig | null; saveAiConfig: (config: AiProviderConfig | null) => Promise<void>;
  deleteAccount: () => Promise<void>;
}

export const FirebaseContext = createContext<FirebaseContextType | undefined>(undefined);

const mapSupabaseUser = (supabaseUser: import("@supabase/supabase-js").User | null): FirebaseUser | null => {
  if (!supabaseUser) return null;
  return {
    uid: supabaseUser.id, email: supabaseUser.email,
    displayName: supabaseUser.user_metadata?.full_name || supabaseUser.user_metadata?.name || null,
    photoURL: supabaseUser.user_metadata?.avatar_url || null, phoneNumber: supabaseUser.phone || null,
    providerId: "google.com", providerData: [], emailVerified: !!supabaseUser.email_confirmed_at,
    isAnonymous: false, metadata: {}, refreshToken: "", tenantId: null, toJSON: () => ({}),
    delete: async () => {}, reload: async () => {},
    getIdToken: async () => { const { data: { session } } = await supabase.auth.getSession(); return session?.access_token || ""; },
  } as FirebaseUser;
};

export const SupabaseProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [dataReady, setDataReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [budgetId, setBudgetId] = useState<string | null>(null);
  const [expenseCategories, setExpenseCategories] = useState<ExpenseCategory[]>([]);
  const [incomeCategories, setIncomeCategories] = useState<IncomeCategory[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [income, setIncome] = useState<Income[]>([]);
  const [recurringRules, setRecurringRules] = useState<RecurringRule[]>([]);
  const [preferences, setPreferences] = useState<Preferences>(DEFAULT_PREFERENCES);
  const [googleSheetsConfig, setGoogleSheetsConfig] = useState<SheetState | null>(null);
  const [driveConnection, setDriveConnection] = useState<DriveConnection | null>(null);
  const [lastSynced, setLastSynced] = useState<Date | null>(null);
  const [googleSheetsAccessToken, setGoogleSheetsAccessToken] = useState<string | null>(() => readStoredGoogleAccessToken());
  const [aiConfig, setAiConfig] = useState<AiProviderConfig | null>(null);
  const [onboardingCompleted, setOnboardingCompleted] = useState<boolean>(false);
  const [onboardingStep, setOnboardingStep] = useState<number>(0);
  const [driveSyncError, setDriveSyncError] = useState<string | null>(null);
  const [backingUp, setBackingUp] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [plaidConnection, setPlaidConnection] = useState<PlaidConnection | null>(null);
  const [plaidSyncing, setPlaidSyncing] = useState(false);
  const [plaidError, setPlaidError] = useState<string | null>(null);
  const [plaidCredentials, setPlaidCredentials] = useState<PlaidCredentials | null>(() => {
    const raw = sessionStorage.getItem("vibebudgetPlaidCredentials");
    if (!raw) return null;
    try { return JSON.parse(raw) as PlaidCredentials; } catch { return null; }
  });
  const [plaidCategoryMappings, setPlaidCategoryMappings] = useState<PlaidCategoryMapping[]>([]);
  const [tellerConnection, setTellerConnection] = useState<TellerConnection | null>(null);
  const [tellerSyncing, setTellerSyncing] = useState(false);
  const [tellerError, setTellerError] = useState<string | null>(null);
  const [tellerCredentials, setTellerCredentials] = useState<TellerCredentials | null>(() => {
    const raw = sessionStorage.getItem("vibebudgetTellerCredentials");
    if (!raw) return null;
    try { return JSON.parse(raw) as TellerCredentials; } catch { return null; }
  });
  const [tellerCategoryMappings, setTellerCategoryMappings] = useState<TellerCategoryMapping[]>([]);

  const expenseCategoriesRef = useRef(expenseCategories);
  const incomeCategoriesRef = useRef(incomeCategories);
  const transactionsRef = useRef(transactions);
  const incomeRef = useRef(income);
  const recurringRulesRef = useRef(recurringRules);
  const preferencesRef = useRef(preferences); const preferencesQueue = useRef<Promise<void>>(Promise.resolve());
  const sheetsConfigRef = useRef(googleSheetsConfig);
  const driveConnectionRef = useRef(driveConnection);
  const autoSaveTimerRef = useRef<number | null>(null);
  const syncInFlightRef = useRef(false);
  const loadingDriveRef = useRef(false);
  const prevAuthUidRef = useRef<string | null>(null);

  useEffect(() => { expenseCategoriesRef.current = expenseCategories; }, [expenseCategories]);
  useEffect(() => { incomeCategoriesRef.current = incomeCategories; }, [incomeCategories]);
  useEffect(() => { transactionsRef.current = transactions; }, [transactions]);
  useEffect(() => { incomeRef.current = income; }, [income]);
  useEffect(() => { recurringRulesRef.current = recurringRules; }, [recurringRules]);
  useEffect(() => { preferencesRef.current = preferences; }, [preferences]);
  useEffect(() => { sheetsConfigRef.current = googleSheetsConfig; }, [googleSheetsConfig]);
  useEffect(() => { driveConnectionRef.current = driveConnection; }, [driveConnection]);
  useEffect(() => { if (plaidCredentials) { sessionStorage.setItem("vibebudgetPlaidCredentials", JSON.stringify(plaidCredentials)); } else { sessionStorage.removeItem("vibebudgetPlaidCredentials"); } }, [plaidCredentials]);
  useEffect(() => { if (tellerCredentials) { sessionStorage.setItem("vibebudgetTellerCredentials", JSON.stringify(tellerCredentials)); } else { sessionStorage.removeItem("vibebudgetTellerCredentials"); } }, [tellerCredentials]);

  // Each of these updates the screen, the ref that later writes read from, and the cache.
  const applyTransactions = useCallback((items: Transaction[], uid?: string) => {
    transactionsRef.current = items; setTransactions(items);
    if (uid) writeTransactionsCache(uid, items);
  }, []);
  const applyIncome = useCallback((items: Income[]) => { incomeRef.current = items; setIncome(items); }, []);
  const applyExpenseCategories = useCallback((items: ExpenseCategory[]) => { expenseCategoriesRef.current = items; setExpenseCategories(items); }, []);
  const applyIncomeCategories = useCallback((items: IncomeCategory[]) => { incomeCategoriesRef.current = items; setIncomeCategories(items); }, []);
  const applyRecurringRules = useCallback((items: RecurringRule[], uid?: string) => {
    recurringRulesRef.current = items; setRecurringRules(items);
    if (uid) writeSessionCache(uid, "recurringRules", items);
  }, []);

  const applyProfile = useCallback((patch: Partial<UserProfileDocument>) => {
    if (patch.preferences !== undefined) { const next = normalizePreferences(patch.preferences); preferencesRef.current = next; setPreferences(next); }
    if (patch.googleSheetsConfig !== undefined) { sheetsConfigRef.current = patch.googleSheetsConfig; setGoogleSheetsConfig(patch.googleSheetsConfig); }
    if (patch.driveConnection !== undefined) { driveConnectionRef.current = patch.driveConnection; setDriveConnection(patch.driveConnection); }
    if (patch.plaidConnection !== undefined) setPlaidConnection(patch.plaidConnection);
    if (patch.plaidCategoryMappings !== undefined) setPlaidCategoryMappings(patch.plaidCategoryMappings || []);
    if (patch.tellerConnection !== undefined) setTellerConnection(patch.tellerConnection);
    if (patch.tellerCategoryMappings !== undefined) setTellerCategoryMappings(patch.tellerCategoryMappings || []);
    if (patch.lastSyncedAt !== undefined) setLastSynced(patch.lastSyncedAt ? new Date(patch.lastSyncedAt) : null);
    if (patch.aiConfig !== undefined) setAiConfig(patch.aiConfig);
  }, []);

  const resetBudgetState = useCallback(() => {
    setDataReady(false); setBudgetId(null);
    applyExpenseCategories([]); applyIncomeCategories([]);
    applyTransactions([]); applyIncome([]); applyRecurringRules([]);
    applyProfile({
      preferences: DEFAULT_PREFERENCES, googleSheetsConfig: null, driveConnection: null, plaidConnection: null, plaidCategoryMappings: [],
      tellerConnection: null, tellerCategoryMappings: [], lastSyncedAt: null, aiConfig: null,
    });
    setAuthError(null); setDriveSyncError(null);
    setPlaidSyncing(false); setPlaidError(null); setPlaidCredentials(null);
    setTellerSyncing(false); setTellerError(null); setTellerCredentials(null);
    setOnboardingCompleted(false); setOnboardingStep(0);
  }, [applyExpenseCategories, applyIncome, applyIncomeCategories, applyProfile, applyRecurringRules, applyTransactions]);

  const formatAuthBootstrapError = (error: unknown) => {
    const m = error instanceof Error ? error.message : String(error || "");
    if (m.toLowerCase().includes("permission") || m.toLowerCase().includes("denied") || m.toLowerCase().includes("row-level security"))
      return "Google sign-in worked, but Supabase denied access. Check Row-Level Security policies, then try again.";
    return m || "Unable to load your account data from Supabase.";
  };

  const storeAccessToken = (token: string | null, ownerEmail?: string | null) => {
    setGoogleSheetsAccessToken(token);
    if (token) {
      const expiresAt = String(Date.now() + GOOGLE_ACCESS_TOKEN_TTL_MS);
      const normalizedOwner = (ownerEmail || user?.email || "").trim().toLowerCase();
      localStorage.setItem(GOOGLE_ACCESS_TOKEN_KEY, token); sessionStorage.setItem(GOOGLE_ACCESS_TOKEN_KEY, token);
      localStorage.setItem(GOOGLE_ACCESS_TOKEN_EXPIRES_AT_KEY, expiresAt); sessionStorage.setItem(GOOGLE_ACCESS_TOKEN_EXPIRES_AT_KEY, expiresAt);
      if (normalizedOwner) { localStorage.setItem(GOOGLE_ACCESS_TOKEN_OWNER_EMAIL_KEY, normalizedOwner); sessionStorage.setItem(GOOGLE_ACCESS_TOKEN_OWNER_EMAIL_KEY, normalizedOwner); }
    } else {
      localStorage.removeItem(GOOGLE_ACCESS_TOKEN_KEY); sessionStorage.removeItem(GOOGLE_ACCESS_TOKEN_KEY);
      localStorage.removeItem(GOOGLE_ACCESS_TOKEN_EXPIRES_AT_KEY); sessionStorage.removeItem(GOOGLE_ACCESS_TOKEN_EXPIRES_AT_KEY);
      localStorage.removeItem(GOOGLE_ACCESS_TOKEN_OWNER_EMAIL_KEY); sessionStorage.removeItem(GOOGLE_ACCESS_TOKEN_OWNER_EMAIL_KEY);
    }
  };

  // Older versions kept a second copy of the whole budget here. It filled the browser's storage,
  // and could hand one person's data to the next person who signed up on the same browser.
  useEffect(() => { localStorage.removeItem(LOCAL_STATE_KEY); }, []);

  const saveUserProfilePatch = useCallback(async (patch: Partial<UserProfileDocument>) => {
    const uid = await requireUserId();
    const columns: Record<string, unknown> = {};
    (Object.keys(patch) as Array<keyof UserProfileDocument>).forEach((key) => {
      if (patch[key] !== undefined) columns[PROFILE_COLUMNS[key]] = patch[key];
    });
    const { error } = await supabase.from('users').update(stripUndefinedFields(columns)).eq('id', uid);
    if (error) throw error;
    applyProfile(patch);
  }, [applyProfile]);

  /** Creates the profile and default categories the first time someone signs in. */
  const createNewAccount = useCallback(async () => {
    const { data: { user: nu } } = await supabase.auth.getUser();
    if (!nu) throw new Error("Sign in with Google first.");
    const { error } = await supabase.from('users').upsert({
      id: nu.id, budget_id: nu.id, email: nu.email || "",
      display_name: nu.user_metadata?.full_name || nu.user_metadata?.name || null,
      photo_url: nu.user_metadata?.avatar_url || null,
      preferences: DEFAULT_PREFERENCES,
    });
    if (error) throw error;
    const expense = startingCategories("expense");
    const incomeDefaults = startingCategories("income");
    await saveExpenseCategories(nu.id, expense);
    await saveIncomeCategories(nu.id, incomeDefaults);
    applyExpenseCategories(expense);
    applyIncomeCategories(incomeDefaults);
  }, [applyExpenseCategories, applyIncomeCategories]);

  const beginGoogleAuth = async (withDriveScopes = false) => { await signInWithGoogle(withDriveScopes); };

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      const nextUser = mapSupabaseUser(session?.user || null);
      const providerToken = normalizeProviderToken((session as { provider_token?: unknown } | null)?.provider_token);
      const nextUid = nextUser?.uid ?? null;
      const uidChanged = nextUid !== prevAuthUidRef.current;
      prevAuthUidRef.current = nextUid;
      // Preserve stable user object reference when uid hasn't changed (prevents effect re-runs)
      setUser(prev => (prev?.uid === nextUser?.uid ? prev : nextUser));
      if (!nextUser) { resetBudgetState(); setLoading(false); return; }
      if (providerToken) storeAccessToken(providerToken, nextUser.email);
      const storedOwnerEmail = readStoredGoogleAccessTokenOwnerEmail();
      if (googleSheetsAccessToken && storedOwnerEmail && nextUser.email && storedOwnerEmail !== nextUser.email.trim().toLowerCase()) storeAccessToken(null);
      setBudgetId(nextUser.uid); setAuthError(null);
      if (uidChanged) { setLoading(true); setDataReady(false); }
    });
    return () => { subscription.unsubscribe(); };
  }, [googleSheetsAccessToken, resetBudgetState]);

  useEffect(() => {
    if (!user) return;
    const uid = user.uid;
    let cancelled = false;

    const applyProfileRow = (row: Record<string, unknown>) => {
      applyProfile({
        preferences: row.preferences as Preferences,
        googleSheetsConfig: (row.google_sheets_config as SheetState) || null,
        driveConnection: (row.drive_connection as DriveConnection) || null,
        plaidConnection: (row.plaid_connection as PlaidConnection) || null,
        plaidCategoryMappings: Array.isArray(row.plaid_category_mappings) ? row.plaid_category_mappings : [],
        tellerConnection: (row.teller_connection as TellerConnection) || null,
        tellerCategoryMappings: Array.isArray(row.teller_category_mappings) ? row.teller_category_mappings : [],
        lastSyncedAt: (row.last_synced_at as string) || null,
        aiConfig: (row.ai_config as AiProviderConfig) || null,
      });
      setOnboardingCompleted(row.onboarding_completed == null ? true : Boolean(row.onboarding_completed));
      setOnboardingStep(typeof row.onboarding_step === "number" ? row.onboarding_step : 0);
    };
    const loadRules = async () => {
      const rules = await loadTable<RecurringRule & { user_id: string }>("recurring_rules", uid);
      return rules.map((rule) => ({ ...rule, uid: rule.user_id }));
    };
    const cachedOr = async <T,>(name: string, load: () => Promise<T[]>) => readSessionCache<T>(uid, name) || load();

    const load = async () => {
      const cachedTransactions = readTransactionsCache(uid);
      if (cachedTransactions.length > 0) applyTransactions(migrateTransactions(cachedTransactions));

      const [profile, expense, incomeCats, allTransactions, incomeRows, rules] = await Promise.all([
        supabase.from("users").select("*").eq("id", uid).maybeSingle(),
        loadCategories("expense", uid),
        loadCategories("income", uid),
        syncTransactions(uid),
        loadTable<Income>("income", uid),
        cachedOr("recurringRules", loadRules),
      ]);
      if (cancelled) return;
      if (profile.error) throw profile.error;

      applyTransactions(migrateTransactions(allTransactions));
      applyIncome(migrateIncomeRecords(incomeRows));
      applyRecurringRules(rules, uid);
      if (profile.data) {
        applyProfileRow(profile.data);
        applyExpenseCategories(expense || startingCategories("expense"));
        applyIncomeCategories(incomeCats || startingCategories("income"));
      } else {
        await createNewAccount();
      }
      if (cancelled) return;
      setAuthError(null); setDataReady(true); setLoading(false);
    };
    load().catch((error) => {
      if (cancelled) return;
      console.error("Failed to load the budget", error);
      setAuthError(formatAuthBootstrapError(error)); setLoading(false);
    });

    // Changes made on another device.
    const channel = supabase.channel(`budget-${uid}`)
      .on("postgres_changes" as any, { event: "UPDATE", schema: "public", table: "users", filter: `id=eq.${uid}` }, (payload: any) => {
        if (payload.new?.id === uid) applyProfileRow(payload.new);
      })
      .on("postgres_changes" as any, { event: "*", schema: "public", table: "recurring_rules", filter: `user_id=eq.${uid}` }, () => {
        void loadRules().then((rules) => { if (!cancelled) applyRecurringRules(rules, uid); }).catch((error) => console.error("Failed to refresh recurring rules", error));
      })
      .subscribe();
    return () => { cancelled = true; void supabase.removeChannel(channel); };
  }, [applyExpenseCategories, applyIncome, applyIncomeCategories, applyProfile, applyRecurringRules, applyTransactions, createNewAccount, user]);

  const ensureSignedInWithDriveScopes = async () => {
    let currentToken = googleSheetsAccessToken;
    const signedInEmail = user?.email?.trim().toLowerCase() || "";
    const tokenOwnerEmail = readStoredGoogleAccessTokenOwnerEmail();
    if (currentToken && tokenOwnerEmail && signedInEmail && tokenOwnerEmail !== signedInEmail) { storeAccessToken(null); currentToken = null; }
    if (currentToken) { const scopeOk = await hasRequiredSheetsScopes(currentToken); if (!scopeOk) { storeAccessToken(null); currentToken = null; } }
    if (!user || !currentToken) { await beginGoogleAuth(true); throw new Error("Redirecting to Google to authorize Drive access."); }
  };

  /**
   * Saves only what changed on top of what is in the database now, one change after the other, so that another device's
   * changes stay. Costs with money set aside are merged one by one.
   */
  const savePreferences = (change: (latest: Preferences) => Partial<Preferences>): Promise<void> => {
    const withChange = (latest: Preferences): Preferences => {
      const patch = change(latest);
      return { ...latest, ...patch, ...(patch.setAside ? { setAside: mergeSetAside(latest.setAside, patch.setAside) } : {}) };
    };
    const shown = withChange(preferencesRef.current); preferencesRef.current = shown; setPreferences(shown);
    const save = preferencesQueue.current.catch(() => undefined).then(async () => {
      const uid = await requireUserId();
      const { data, error } = await supabase.from('users').select('preferences').eq('id', uid).maybeSingle();
      if (error) throw error;
      await saveUserProfilePatch({ preferences: normalizePreferences(withChange(data ? normalizePreferences(data.preferences as Preferences) : preferencesRef.current)) });
    });
    preferencesQueue.current = save;
    return save;
  };
  const updatePreferences = (prefs: Partial<Preferences>) => savePreferences(() => ({ ...prefs, ...(prefs.coreExcludedCategories ? { coreExcludedCategories: migrateExcludedCategories(prefs.coreExcludedCategories) } : {}) }));

  // Adds the currency when it is not there, so calling this right after adding one works.
  const updateSingleExchangeRate = (currency: string, patch: Partial<import("../types").ExchangeRate>) => savePreferences(({ exchangeRates }) => ({
    exchangeRates: exchangeRates.some((rate) => rate.currency === currency)
      ? exchangeRates.map((rate) => (rate.currency === currency ? { ...rate, ...patch } : rate))
      : [...exchangeRates, { currency, rateToBase: 0, mode: "live" as import("../types").FxRateMode, ...patch }],
  }));

  const saveBudgetToDrive = async () => {
    const token = googleSheetsAccessToken; const cc = driveConnectionRef.current;
    if (!token || !cc) throw new Error("Connect your VibeBudget Drive folder first.");
    const payload = createBudgetDataFile(expenseCategoriesRef.current, incomeCategoriesRef.current, transactionsRef.current, incomeRef.current, portableState(sheetsConfigRef.current));
    const content = JSON.stringify(payload, null, 2);
    const ensuredFile = await ensureBudgetFile(token, cc, content);
    const nextConnection: DriveConnection = { ...cc, budgetFileId: ensuredFile.fileId, budgetFileName: ensuredFile.fileName, lastMirrorAt: getIsoNow(), lastError: null };
    await updateBudgetFileContent(token, ensuredFile.fileId, content);
    const syncedAt = new Date();
    await saveUserProfilePatch({ driveConnection: nextConnection, lastSyncedAt: syncedAt.toISOString() });
    setDriveSyncError(null);
  };

  /** Makes the app match the Drive copy. Saves the new rows first, so a failure never loses data. */
  const loadBudgetFromDrive = async () => {
    const token = googleSheetsAccessToken; const cc = driveConnectionRef.current;
    if (!token || !cc?.budgetFileId) throw new Error("No Drive budget file connected yet.");
    setIsSyncing(true); loadingDriveRef.current = true;
    try {
      const uid = await requireUserId();
      const parsed = parseBudgetDataFile(await readBudgetFileContent(token, cc.budgetFileId));
      const next = {
        expenseCategories: parsed.expenseCategories.length > 0 ? parsed.expenseCategories : expenseCategoriesRef.current,
        incomeCategories: parsed.incomeCategories.length > 0 ? parsed.incomeCategories : incomeCategoriesRef.current,
        transactions: migrateTransactions(parsed.transactions), income: migrateIncomeRecords(parsed.income),
      };
      const missing = (current: Array<{ id: string }>, kept: Array<{ id: string }>) => {
        const ids = new Set(kept.map((item) => item.id));
        return current.filter((item) => !ids.has(item.id)).map((item) => item.id);
      };
      await saveExpenseCategories(uid, next.expenseCategories);
      await saveIncomeCategories(uid, next.incomeCategories);
      await saveTransactions(uid, next.transactions);
      await saveIncome(uid, next.income);
      await softDeleteRows("categories", uid, missing(expenseCategoriesRef.current, next.expenseCategories));
      await softDeleteRows("income_categories", uid, missing(incomeCategoriesRef.current, next.incomeCategories));
      await softDeleteRows("transactions", uid, missing(transactionsRef.current, next.transactions));
      await softDeleteRows("income", uid, missing(incomeRef.current, next.income));
      applyExpenseCategories(next.expenseCategories); applyIncomeCategories(next.incomeCategories);
      applyTransactions(next.transactions, uid); applyIncome(next.income);
      await saveUserProfilePatch({
        ...(parsed.googleSheetsConfig ? { googleSheetsConfig: portableState(parsed.googleSheetsConfig) } : {}),
        driveConnection: { ...cc, lastRestoreAt: getIsoNow(), lastError: null }, lastSyncedAt: getIsoNow(),
      });
      setDriveSyncError(null);
    } finally { loadingDriveRef.current = false; setIsSyncing(false); }
  };

  const previewBudgetFromDrive = async () => {
    const token = googleSheetsAccessToken; const cc = driveConnectionRef.current;
    if (!token || !cc?.budgetFileId) throw new Error("No Drive budget file connected yet.");
    const raw = await readBudgetFileContent(token, cc.budgetFileId);
    return previewImport("manual_backup", raw, {});
  };

  const connectDriveFolder = async (folderRef?: string) => {
    await ensureSignedInWithDriveScopes();
    const token = sessionStorage.getItem(GOOGLE_ACCESS_TOKEN_KEY);
    if (!token) return;
    setIsSyncing(true);
    try {
      const folder = await ensureVibeBudgetFolder(token, folderRef);
      const payload = createBudgetDataFile(expenseCategoriesRef.current, incomeCategoriesRef.current, transactionsRef.current, incomeRef.current, portableState(sheetsConfigRef.current));
      const budgetFile = await ensureBudgetFile(token, { folderId: folder.folderId, budgetFileName: DEFAULT_BUDGET_FILE_NAME }, JSON.stringify(payload, null, 2));
      const nextConnection: DriveConnection = { folderId: folder.folderId, folderName: folder.folderName, folderUrl: folder.folderUrl, budgetFileId: budgetFile.fileId, budgetFileName: budgetFile.fileName, connectedAt: getIsoNow(), lastMirrorAt: null, lastRestoreAt: null, lastError: null };
      await saveUserProfilePatch({ driveConnection: nextConnection }); setDriveSyncError(null);
      // Only an empty budget is filled from Drive. Connecting must never replace existing data.
      if (transactionsRef.current.length === 0 && incomeRef.current.length === 0) await loadBudgetFromDrive();
      else await saveBudgetToDrive();
    } finally { setIsSyncing(false); }
  };

  const disconnectDriveFolder = () => { void saveUserProfilePatch({ driveConnection: null }); setDriveSyncError(null); };

  const driveFolderId = driveConnection?.folderId;
  useEffect(() => {
    // Wait for the full budget: saving earlier would replace the Drive copy with an empty one.
    if (!dataReady || !googleSheetsAccessToken || !driveFolderId || loadingDriveRef.current) return;
    if (autoSaveTimerRef.current) window.clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = window.setTimeout(() => {
      setBackingUp(true);
      void saveBudgetToDrive().catch((error) => {
        const message = error instanceof Error ? error.message : "Failed to save budget.json to Drive.";
        setDriveSyncError(message);
        if (driveConnectionRef.current) void saveUserProfilePatch({ driveConnection: { ...driveConnectionRef.current, lastError: message } });
      }).finally(() => setBackingUp(false));
    }, 1200);
    return () => { if (autoSaveTimerRef.current) window.clearTimeout(autoSaveTimerRef.current); };
    // Not driveConnection itself: each save updates it, which would start the next save forever.
  }, [dataReady, driveFolderId, expenseCategories, googleSheetsAccessToken, income, incomeCategories, transactions]);

  const signIn = async () => { await beginGoogleAuth(false); };

  const clearBrowserData = (uid?: string) => {
    localStorage.removeItem(LOCAL_STATE_KEY);
    if (uid) {
      clearTransactionsCache(uid);
      clearSessionCache(uid, 'recurringRules');
    }
    // The AI conversation and other per-tab state.
    Object.keys(sessionStorage).filter((key) => /^vibebudget/i.test(key)).forEach((key) => sessionStorage.removeItem(key));
    storeAccessToken(null);
  };

  const logout = async () => {
    clearBrowserData(user?.uid);
    const { error } = await supabase.auth.signOut();
    if (error) await supabase.auth.signOut({ scope: "local" }); // Offline: at least sign out here.
  };

  const deleteAccount = async () => {
    const uid = await requireUserId();
    await apiJson("/api/account/delete", { method: "DELETE" });
    clearBrowserData(uid);
    // Saved sheet mappings and import history belong to the deleted account too.
    Object.keys(localStorage).filter((key) => /^(googleSheetImport|vibebudget|vb_|settings_|impex_)/i.test(key)).forEach((key) => localStorage.removeItem(key));
    await supabase.auth.signOut({ scope: "local" });
  };

  /** Classifies rows from a sheet or bank feed. Unlike a CSV, their categories are created when missing. */
  const previewRows = (
    source: ImportSource,
    rows: { expenses: unknown[]; income: unknown[] },
    deleted: { transactions: Transaction[]; income: Income[] },
  ): ImportBatch => {
    const existing = {
      transactions: [...transactionsRef.current, ...deleted.transactions], income: [...incomeRef.current, ...deleted.income],
      incomeCategories: incomeCategoriesRef.current,
      expenseCategories: [
        ...expenseCategoriesRef.current,
        ...rows.expenses.map((row: any) => ({ id: "", name: normalizeExpenseCategoryName(String((Array.isArray(row) ? row : row.__row)[3] || "")), target_amount: 0 })),
      ].filter((category) => category.name),
    };
    const expense = previewImportBatch({ source, payload: rows.expenses, options: { type: "expenses", hasHeader: false }, existing });
    const incomeBatch = previewImportBatch({ source, payload: rows.income, options: { type: "income", hasHeader: false }, existing });
    const expenseIds = new Set(existing.transactions.map((item) => item.id));
    const sum = (key: keyof ImportBatch["summary"]) => expense.summary[key] + incomeBatch.summary[key];
    return {
      ...expense,
      records: [...expense.records, ...incomeBatch.records],
      ignoredRows: expense.ignoredRows + incomeBatch.ignoredRows,
      warnings: [...expense.warnings, ...incomeBatch.warnings],
      unmatchedExistingIds: [
        ...(expense.unmatchedExistingIds || []).filter((id) => expenseIds.has(id)),
        ...(incomeBatch.unmatchedExistingIds || []).filter((id) => !expenseIds.has(id)),
      ],
      summary: { total: sum("total"), new: sum("new"), duplicate: sum("duplicate"), warning: sum("warning"), invalid: sum("invalid") },
    };
  };

  const refreshTransactionsNow = useCallback(async ({ complete = false } = {}): Promise<number> => {
    const uid = await requireUserId();
    const [rows, incomeRows] = await Promise.all([syncTransactions(uid, { complete }), loadTable<Income>("income", uid)]);
    applyTransactions(migrateTransactions(rows)); applyIncome(migrateIncomeRecords(incomeRows));
    return rows.length;
  }, [applyIncome, applyTransactions]);

  // ─── Sheets and files ───
  const saveSheetState = useCallback((patch: SheetState) =>
    saveUserProfilePatch({ googleSheetsConfig: { ...sheetsConfigRef.current, ...patch } }), [saveUserProfilePatch]);

  const readSheet = async (spreadsheetId: string, access: SheetConnection["access"]) => {
    if (access === "link") return loadSharedSheet(spreadsheetId);
    const token = readStoredGoogleAccessToken();
    if (!token) throw new SheetAccessError("Your Google connection has expired. Connect Google again.");
    return loadGoogleSheet(token, spreadsheetId);
  };

  /** Another device may have changed the budget, so comparisons always start from a complete read of the database, never from the saved copy. */
  const reloadBudget = useCallback(async (): Promise<Budget> => {
    const uid = await requireUserId();
    const [, expense, incomeCats] = await Promise.all([
      refreshTransactionsNow({ complete: true }), loadCategories("expense", uid), loadCategories("income", uid),
    ]);
    if (expense) applyExpenseCategories(expense);
    if (incomeCats) applyIncomeCategories(incomeCats);
    return { transactions: transactionsRef.current, income: incomeRef.current, expenseCategories: expenseCategoriesRef.current, incomeCategories: incomeCategoriesRef.current };
  }, [applyExpenseCategories, applyIncomeCategories, refreshTransactionsNow]);

  const prepareSheetImport = async (spreadsheetId?: string) => {
    const uid = await requireUserId();
    const [budget, deletedIds] = await Promise.all([reloadBudget(), spreadsheetId ? loadDeletedSheetRows(uid, sheetTag(spreadsheetId)) : new Set<string>()]);
    return { budget, deletedIds };
  };

  const recoverImport = useCallback(async () => {
    const uid = await requireUserId();
    // Another window renews the time while its import runs, and this one may not have heard of it.
    const state = await loadSheetState(uid);
    applyProfile({ googleSheetsConfig: state });
    const pending = state?.pending;
    if (!pending) return;
    if (Date.now() - new Date(pending.at).getTime() < PENDING_LIMIT_MS) throw new Error("Another import is still running. Please try again in two minutes.");
    await revertImport(uid, pending, sheetsConfigRef.current, saveSheetState);
    await reloadBudget();
  }, [applyProfile, reloadBudget, saveSheetState]);

  /** Kinds chosen on the review, or read from the sheet. The entries are in by now, so a failure here must not look like a failed import. */
  const saveKinds = async (plan: SheetPlan) => {
    if (Object.keys(plan.kinds).length === 0) return;
    await updatePreferences({ categoryKinds: { ...preferencesRef.current.categoryKinds, ...plan.kinds } }).catch((error) => console.error("Failed to save what counts as invested", error));
  };

  const importSheet = async (plan: SheetPlan, connection?: SheetConnection) => {
    if (syncInFlightRef.current) throw new Error("An import is already running.");
    syncInFlightRef.current = true;
    try {
      const uid = await requireUserId();
      await recoverImport();
      // Nothing new: keep the last real import as the one that can be undone.
      if (!hasChanges(plan)) { await checkStored(uid, plan); if (connection) await saveSheetState({ connection }); await saveKinds(plan); return; }
      // The starting categories may exist only on screen so far.
      await saveExpenseCategories(uid, expenseCategoriesRef.current, true);
      await saveIncomeCategories(uid, incomeCategoriesRef.current, true);
      try { await applyPlan(uid, plan, sheetsConfigRef.current, saveSheetState, connection); }
      finally { await reloadBudget().catch((error) => console.error("Failed to reload after an import", error)); }
      await saveKinds(plan);
    } finally { syncInFlightRef.current = false; }
  };

  const refreshSheet: FirebaseContextType["refreshSheet"] = async () => {
    const connection = getConnection(sheetsConfigRef.current);
    if (!connection) throw new Error("Connect a Google Sheet first.");
    const reading = readWorkbook(await readSheet(connection.spreadsheetId, connection.access), connection.corrections);
    const { budget, deletedIds } = await prepareSheetImport(connection.spreadsheetId);
    const plan = planImport({ reading, budget, deletedIds, connection, switches: connection.switches, addLookalikes: connection.addLookalikes, source: "google_sheet", normalizeName: normalizeCategoryName, kinds: preferencesRef.current.categoryKinds,
      currency: connection.currency && connection.currency !== preferencesRef.current.baseCurrency ? connection.currency : undefined });
    if (needsReview(reading, plan, connection)) return { status: "review" };
    await importSheet(plan, nextConnection(connection, reading, plan));
    return { status: "done", added: plan.added, changed: plan.changed, plan };
  };

  const undoLastImport = async () => {
    if (syncInFlightRef.current) throw new Error("An import is already running.");
    syncInFlightRef.current = true;
    try {
      const uid = await requireUserId();
      await recoverImport();
      const journal = sheetsConfigRef.current?.undo;
      if (!journal) throw new Error("There is no import to undo.");
      // Kept as pending while it runs, so an undo that is cut off is finished later.
      await saveSheetState({ pending: { ...journal, at: getIsoNow() }, undo: null });
      await revertImport(uid, journal, sheetsConfigRef.current, saveSheetState);
      await reloadBudget();
    } finally { syncInFlightRef.current = false; }
  };

  const disconnectSheet = () => saveSheetState({ connection: null, undo: null });
  const restoreSheetConnection = async (state: SheetState | null) => { if (state) await saveSheetState(portableState(state)!); };

  const pendingImport = googleSheetsConfig?.pending;
  useEffect(() => {
    if (!dataReady || !pendingImport || syncInFlightRef.current) return;
    const wait = Math.max(0, PENDING_LIMIT_MS + 1000 - (Date.now() - new Date(pendingImport.at).getTime()));
    const timer = window.setTimeout(() => {
      if (!syncInFlightRef.current && sheetsConfigRef.current?.pending) void recoverImport().catch((error) => console.error("Failed to take back an unfinished import", error));
    }, wait);
    return () => window.clearTimeout(timer);
  }, [dataReady, pendingImport, recoverImport]);

  /** The id of a category by name. One that does not exist is created. */
  const ensureCategoryId = useCallback(async (kind: "expense" | "income", uid: string, name: string) => {
    const wanted = normalizeCategoryName(name) || FALLBACK_CATEGORY[kind];
    const current = kind === "expense" ? expenseCategoriesRef.current : incomeCategoriesRef.current;
    const existing = current.find((item) => sameCategory(item.name, wanted));
    if (existing) return existing.id;
    const created = { id: crypto.randomUUID(), name: wanted, target_amount: 0 };
    const next = [...current, created].sort((a, b) => a.name.localeCompare(b.name));
    if (kind === "expense") { await saveExpenseCategories(uid, [created]); applyExpenseCategories(next); }
    else { await saveIncomeCategories(uid, [created]); applyIncomeCategories(next); }
    return created.id;
  }, [applyExpenseCategories, applyIncomeCategories]);

  const addTransaction = async (data: Omit<Transaction, "id">) => {
    const uid = await requireUserId();
    const item: Transaction = { ...data, category_id: data.category_id || await ensureCategoryId("expense", uid, data.category_name), id: crypto.randomUUID(), updated_at: getIsoNow() };
    await saveTransactions(uid, [item]);
    applyTransactions([...transactionsRef.current, item], uid);
  };

  const updateTransaction = async (id: string, data: Partial<Transaction>) => {
    const uid = await requireUserId();
    const { id: _id, ...patch } = data;
    if (patch.category_id === "" && patch.category_name) patch.category_id = await ensureCategoryId("expense", uid, patch.category_name);
    await patchRows("transactions", uid, [id], patch);
    applyTransactions(transactionsRef.current.map((item) => item.id === id ? { ...item, ...patch } : item), uid);
  };

  const deleteTransaction = async (id: string) => {
    const uid = await requireUserId();
    await softDeleteRows("transactions", uid, [id]);
    applyTransactions(transactionsRef.current.filter((item) => item.id !== id), uid);
  };

  const addIncome = async (data: Omit<Income, "id">) => {
    const uid = await requireUserId();
    const item: Income = { ...data, id: crypto.randomUUID(), category_id: data.category_id || await ensureCategoryId("income", uid, data.category) };
    await saveIncome(uid, [item]);
    applyIncome([...incomeRef.current, item]);
  };

  const updateIncome = async (id: string, data: Partial<Income>) => {
    const uid = await requireUserId();
    const { id: _id, ...patch } = data;
    if (patch.category) patch.category_id = await ensureCategoryId("income", uid, patch.category);
    await patchRows("income", uid, [id], patch);
    applyIncome(incomeRef.current.map((item) => item.id === id ? { ...item, ...patch } : item));
  };

  const deleteIncome = async (id: string) => {
    const uid = await requireUserId();
    await softDeleteRows("income", uid, [id]);
    applyIncome(incomeRef.current.filter((item) => item.id !== id));
  };

  const idsOf = (refs: EntryRef[], type: EntryRef["type"]) => refs.filter((ref) => ref.type === type).map((ref) => ref.id);

  // The list follows each table as soon as it is saved, so a failure in the second leaves the first right on screen.
  const deleteEntries = async (refs: EntryRef[]) => {
    const uid = await requireUserId();
    const expenses = new Set(idsOf(refs, "expense")); const incomes = new Set(idsOf(refs, "income"));
    if (expenses.size > 0) {
      await softDeleteRows("transactions", uid, [...expenses]);
      applyTransactions(transactionsRef.current.filter((item) => !expenses.has(item.id)), uid);
    }
    if (incomes.size > 0) {
      await softDeleteRows("income", uid, [...incomes]);
      applyIncome(incomeRef.current.filter((item) => !incomes.has(item.id)));
    }
  };

  const restoreEntries = async ({ expenses, income: incomes }: { expenses: Transaction[]; income: Income[] }) => {
    const uid = await requireUserId();
    const putBack = <T extends { id: string }>(current: T[], items: T[]) => { const ids = new Set(items.map((item) => item.id)); return [...current.filter((item) => !ids.has(item.id)), ...items]; };
    if (expenses.length > 0) {
      await patchRows("transactions", uid, expenses.map((item) => item.id), { deleted: false });
      applyTransactions(putBack(transactionsRef.current, expenses), uid);
    }
    if (incomes.length > 0) {
      await patchRows("income", uid, incomes.map((item) => item.id), { deleted: false });
      applyIncome(putBack(incomeRef.current, incomes));
    }
  };

  const setEntriesCategory = async (refs: EntryRef[], { id, name }: { id: string; name: string }) => {
    const uid = await requireUserId();
    const expenses = new Set(idsOf(refs, "expense")); const incomes = new Set(idsOf(refs, "income"));
    if (expenses.size > 0) {
      const patch = { category_id: id || (name ? await ensureCategoryId("expense", uid, name) : ""), category_name: name };
      await patchRows("transactions", uid, [...expenses], patch);
      applyTransactions(transactionsRef.current.map((item) => expenses.has(item.id) ? { ...item, ...patch } : item), uid);
    }
    if (incomes.size > 0) {
      const patch = { category_id: id || (name ? await ensureCategoryId("income", uid, name) : ""), category: name };
      await patchRows("income", uid, [...incomes], patch);
      applyIncome(incomeRef.current.map((item) => incomes.has(item.id) ? { ...item, ...patch } : item));
    }
  };

  const createRecurringRule = async (data: Omit<RecurringRule, "id" | "uid" | "created_at" | "updated_at" | "frequency">) => {
    const uid = await requireUserId();
    const now = getIsoNow();
    const rule: RecurringRule = { ...data, id: crypto.randomUUID(), uid, frequency: "monthly", day_of_month: Math.max(1, Math.min(28, Math.trunc(data.day_of_month || 1))), created_at: now, updated_at: now };
    await saveRecurringRules(uid, [rule]);
    applyRecurringRules([...recurringRulesRef.current, rule], uid);
    return rule.id;
  };

  const updateRecurringRule = async (id: string, data: Partial<Pick<RecurringRule, "is_active" | "end_date" | "amount" | "notes">>) => {
    const uid = await requireUserId();
    await patchRows("recurring_rules", uid, [id], data);
    applyRecurringRules(recurringRulesRef.current.map((rule) => rule.id === id ? { ...rule, ...data } : rule), uid);
  };

  const deleteRecurringRule = async (id: string) => { await updateRecurringRule(id, { is_active: false, end_date: getTodayStr() }); };

  const generateRecurringTransactions = useCallback(async () => {
    const uid = await requireUserId();
    const today = getTodayStr();
    const expenseKeys = new Set(transactionsRef.current.filter((i) => i.recurring_rule_id).map((i) => `${i.recurring_rule_id}::${i.date}`));
    const incomeKeys = new Set(incomeRef.current.filter((i) => i.recurring_rule_id).map((i) => `${i.recurring_rule_id}::${i.date}`));
    // The rule's category may have been deleted since.
    const categoryFor = async (kind: "expense" | "income", id: string | undefined, name: string) => {
      const known = (kind === "expense" ? expenseCategoriesRef.current : incomeCategoriesRef.current).find((item) => item.id === id);
      return known || { id: await ensureCategoryId(kind, uid, name), name };
    };
    let skipped = 0;
    const newTransactions: Transaction[] = []; const newIncome: Income[] = []; const changedRules: RecurringRule[] = [];
    for (const rule of recurringRulesRef.current.filter((r) => r.is_active)) {
      const occurrences = materializeRule(rule, today);
      for (const { dueDate } of occurrences) {
        if ((rule.type === "expense" ? expenseKeys : incomeKeys).has(`${rule.id}::${dueDate}`)) { skipped += 1; continue; }
        const shared = {
          // Two devices generating at once produce the same id, so the entry exists once.
          id: `recurring-${rule.id}-${dueDate}`, date: dueDate, amount: rule.amount, currency: rule.original_currency,
          notes: rule.notes || "", recurring_rule_id: rule.id, is_recurring_instance: true, updated_at: getIsoNow(),
        };
        if (rule.type === "expense") newTransactions.push({ ...shared, vendor: rule.vendor || "Recurring expense", ...await categoryFor("expense", rule.category_id, rule.category_name || FALLBACK_CATEGORY.expense).then(({ id, name }) => ({ category_id: id, category_name: name })) });
        else newIncome.push({ ...shared, source: rule.source || "Recurring income", ...await categoryFor("income", rule.category_id, rule.category || "Recurring").then(({ id, name }) => ({ category_id: id, category: name })) });
      }
      if (occurrences.length > 0) changedRules.push({ ...rule, last_generated_month: occurrences[occurrences.length - 1].month });
    }
    await saveTransactions(uid, newTransactions, true);
    await saveIncome(uid, newIncome, true);
    for (const rule of changedRules) await patchRows("recurring_rules", uid, [rule.id], { last_generated_month: rule.last_generated_month });
    if (newTransactions.length > 0) applyTransactions([...transactionsRef.current, ...newTransactions], uid);
    if (newIncome.length > 0) applyIncome([...incomeRef.current, ...newIncome]);
    if (changedRules.length > 0) {
      const byId = new Map(changedRules.map((rule) => [rule.id, rule]));
      applyRecurringRules(recurringRulesRef.current.map((rule) => byId.get(rule.id) || rule), uid);
    }
    return { generated: newTransactions.length + newIncome.length, skipped };
  }, [applyIncome, applyRecurringRules, applyTransactions, ensureCategoryId]);

  const getUpcomingRecurring = (days = 30) => computeUpcoming(recurringRulesRef.current.filter((r) => r.is_active), getTodayStr(), days);

  useEffect(() => {
    if (!user || !dataReady) return;
    const sessionKey = `vibebudget-recurring-generated-${user.uid}`;
    if (sessionStorage.getItem(sessionKey)) return;
    sessionStorage.setItem(sessionKey, "1");
    void generateRecurringTransactions().catch((error) => {
      sessionStorage.removeItem(sessionKey);
      console.error("Failed to add recurring entries", error);
    });
  }, [dataReady, generateRecurringTransactions, user]);

  // The whole category is saved, not just the change: a default category may not be stored yet.
  const saveExpenseCategory = async (category: ExpenseCategory) => {
    const uid = await requireUserId();
    await saveExpenseCategories(uid, [category]);
    applyExpenseCategories([...expenseCategoriesRef.current.filter((item) => item.id !== category.id), category].sort((a, b) => a.name.localeCompare(b.name)));
    return uid;
  };
  const saveIncomeCategory = async (category: IncomeCategory) => {
    const uid = await requireUserId();
    await saveIncomeCategories(uid, [category]);
    applyIncomeCategories([...incomeCategoriesRef.current.filter((item) => item.id !== category.id), category].sort((a, b) => a.name.localeCompare(b.name)));
    return uid;
  };

  const updateExpenseCategoryTarget = async (id: string, target: number) => {
    const existing = expenseCategoriesRef.current.find((item) => item.id === id);
    if (existing) await saveExpenseCategory({ ...existing, target_amount: target });
  };
  const updateIncomeCategoryTarget = async (id: string, target: number) => {
    const existing = incomeCategoriesRef.current.find((item) => item.id === id);
    if (existing) await saveIncomeCategory({ ...existing, target_amount: target });
  };
  const updateCategoryTarget = updateExpenseCategoryTarget;

  // Adding a name that already exists updates its target instead of creating a twin.
  const addExpenseCategory = async (name: string, targetAmount: number) => {
    const existing = expenseCategoriesRef.current.find((item) => normalizeCategoryName(item.name) === normalizeCategoryName(name));
    await saveExpenseCategory({ ...(existing || { id: crypto.randomUUID(), name: name.trim() }), target_amount: targetAmount });
  };
  const addIncomeCategory = async (name: string, targetAmount: number) => {
    const existing = incomeCategoriesRef.current.find((item) => normalizeCategoryName(item.name) === normalizeCategoryName(name));
    await saveIncomeCategory({ ...(existing || { id: crypto.randomUUID(), name: name.trim() }), target_amount: targetAmount });
  };

  const deleteExpenseCategory = async (id: string) => {
    const uid = await requireUserId();
    await softDeleteRows("categories", uid, [id]);
    applyExpenseCategories(expenseCategoriesRef.current.filter((item) => item.id !== id));
  };
  const deleteIncomeCategory = async (id: string) => {
    const uid = await requireUserId();
    await softDeleteRows("income_categories", uid, [id]);
    applyIncomeCategories(incomeCategoriesRef.current.filter((item) => item.id !== id));
  };

  // Entries store the category name as well, so a rename has to reach them.
  const updateExpenseCategoryName = async (id: string, name: string) => {
    const existing = expenseCategoriesRef.current.find((item) => item.id === id);
    if (!existing) return;
    const uid = await saveExpenseCategory({ ...existing, name: name.trim() });
    await renameCategoryOnRows("expense", uid, id, name.trim());
    applyTransactions(transactionsRef.current.map((item) => item.category_id === id ? { ...item, category_name: name.trim() } : item), uid);
    const categoryKinds = renameKind(preferencesRef.current.categoryKinds, existing.name, name);
    if (categoryKinds) await updatePreferences({ categoryKinds });
  };
  const updateIncomeCategoryName = async (id: string, name: string) => {
    const existing = incomeCategoriesRef.current.find((item) => item.id === id);
    if (!existing) return;
    const uid = await saveIncomeCategory({ ...existing, name: name.trim() });
    await renameCategoryOnRows("income", uid, id, name.trim());
    applyIncome(incomeRef.current.map((item) => item.category_id === id ? { ...item, category: name.trim() } : item));
  };

  const previewImport = (source: ImportSource, payload: string | unknown[] | Record<string, unknown>, options?: ImportPreviewOptions) =>
    previewImportBatch({ source, payload, options, existing: { transactions: transactionsRef.current, income: incomeRef.current, expenseCategories: expenseCategoriesRef.current, incomeCategories: incomeCategoriesRef.current } });

  const commitImport = async (batch: ImportBatch, options: ImportCommitOptions = {}, onProgress?: (current: number, total: number) => void): Promise<ImportCommitSummary> => {
    const uid = await requireUserId();
    const allowedIds = options.recordIds ? new Set(options.recordIds) : null;
    const records = batch.records.filter((record) => (
      (!allowedIds || allowedIds.has(record.id)) && record.status !== "invalid" && (record.status !== "duplicate" || options.includeDuplicates)
    ));

    const nextExpenseCategories = migrateExpenseCategories([...expenseCategoriesRef.current]);
    const nextIncomeCategories = migrateIncomeCategories([...incomeCategoriesRef.current]);
    const touchedExpenseCategories = new Map<string, ExpenseCategory>();
    const touchedIncomeCategories = new Map<string, IncomeCategory>();
    const makeCategoryPicker = <T extends ExpenseCategory | IncomeCategory>(categories: T[], touched: Map<string, T>) => {
      const byName = new Map(categories.map((category) => [normalizeCategoryName(category.name), category]));
      return (name: string): T => {
        let category = byName.get(name);
        if (!category) {
          category = { id: crypto.randomUUID(), name, target_amount: 0 } as T;
          categories.push(category); byName.set(name, category);
        }
        touched.set(category.id, category);
        return category;
      };
    };
    const pickExpenseCategory = makeCategoryPicker(nextExpenseCategories, touchedExpenseCategories);
    const pickIncomeCategory = makeCategoryPicker(nextIncomeCategories, touchedIncomeCategories);

    const nextTransactions = new Map(transactionsRef.current.map((item) => [item.id, item]));
    const nextIncome = new Map(incomeRef.current.map((item) => [item.id, item]));
    const indexBySource = <T extends Transaction | Income>(items: Iterable<T>) =>
      new Map([...items].filter((item) => item.source_id).map((item) => [`${item.import_source}|${item.source_id}`, item]));
    const transactionsBySource = indexBySource(nextTransactions.values());
    const incomeBySource = indexBySource(nextIncome.values());
    const touchedTransactions = new Map<string, Transaction>();
    const touchedIncome = new Map<string, Income>();

    for (const record of records) {
      const amount = record.amount || 0;
      if (record.kind === "expenseCategory") { pickExpenseCategory(normalizeExpenseCategoryName(record.merchant || "")).target_amount = amount; continue; }
      if (record.kind === "incomeCategory") { pickIncomeCategory(normalizeCategoryName(record.merchant || "")).target_amount = amount; continue; }
      const sourceKey = `${record.source}|${record.source_id}`;
      const imported = {
        date: record.date || getTodayStr(), amount, notes: record.notes || "", import_source: record.source, source_id: record.source_id,
        import_batch_id: batch.id, raw_description: record.raw_description, status: "posted" as const, updated_at: getIsoNow(),
        ...(record.currency ? { currency: record.currency } : {}),
      };
      const newId = (kind: string) => record.source_id
        ? `${record.source}-${kind}-${record.source_id}`.replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 120) : crypto.randomUUID();
      if (record.kind === "expense") {
        const category = pickExpenseCategory(normalizeExpenseCategoryName(record.category || FALLBACK_EXPENSE_CATEGORY_NAME));
        const existing = transactionsBySource.get(sourceKey);
        const item: Transaction = { ...existing, ...imported, id: existing?.id || newId("expense"), vendor: record.merchant || "Imported expense", category_id: category.id, category_name: category.name };
        nextTransactions.set(item.id, item); touchedTransactions.set(item.id, item);
      } else if (record.kind === "income") {
        const category = pickIncomeCategory(normalizeCategoryName(record.category || "Uncategorized"));
        const existing = incomeBySource.get(sourceKey);
        const item: Income = { ...existing, ...imported, id: existing?.id || newId("income"), source: record.merchant || "Imported income", category_id: category.id, category: category.name };
        nextIncome.set(item.id, item); touchedIncome.set(item.id, item);
      }
    }

    // Save first and show second, so the screen never lists entries that were not stored.
    await saveExpenseCategories(uid, [...touchedExpenseCategories.values()]);
    await saveIncomeCategories(uid, [...touchedIncomeCategories.values()]);
    const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
    applyExpenseCategories(nextExpenseCategories.sort(byName)); applyIncomeCategories(nextIncomeCategories.sort(byName));
    await saveTransactions(uid, [...touchedTransactions.values()]);
    applyTransactions([...nextTransactions.values()], uid);
    await saveIncome(uid, [...touchedIncome.values()]);
    applyIncome([...nextIncome.values()]);
    onProgress?.(records.length, records.length);
    return { imported: records.length, skipped: batch.records.length - records.length, invalid: batch.summary.invalid };
  };

  const importData = async (type: string, rows: any[], isUpsert = false, onProgress?: (current: number, total: number) => void) => {
    const previewType = type === "targets" ? "expenseCategories" : type as ImportPreviewOptions["type"];
    const batch = previewImport("csv", rows, { type: previewType, hasHeader: false });
    return commitImport(batch, { includeDuplicates: !isUpsert }, onProgress);
  };

  /** What is stored now, also by another device. */
  const categoriesInUse = async (kind: "expense" | "income") => {
    await reloadBudget();
    const [categories, entries] = kind === "expense"
      ? [expenseCategoriesRef.current, transactionsRef.current.map((item) => ({ id: item.category_id, name: item.category_name }))]
      : [incomeCategoriesRef.current, incomeRef.current.map((item) => ({ id: item.category_id, name: item.category }))];
    return { categories, entries, used: categories.filter((category) => entries.some(({ id, name }) => id === category.id || sameCategory(name, category.name))) };
  };
  const replaceCategories = async (kind: "expense" | "income", uid: string, next: ExpenseCategory[]) => {
    await (kind === "expense" ? saveExpenseCategories : saveIncomeCategories)(uid, next);
    await deleteOtherCategories(kind === "expense" ? "categories" : "income_categories", uid, next.map((item) => item.id));
    const sorted = [...next].sort((a, b) => a.name.localeCompare(b.name));
    if (kind === "expense") applyExpenseCategories(sorted); else applyIncomeCategories(sorted);
  };

  /** The starting list without targets. Categories that entries use stay too, so no entry loses its category. */
  const resetCategories = async (kind: "expense" | "income", uid: string) => {
    const { categories, used } = await categoriesInUse(kind);
    const starting = startingCategories(kind).map((item) => categories.find((category) => sameCategory(category.name, item.name)) || item);
    await replaceCategories(kind, uid, [...starting, ...used.filter((item) => !starting.includes(item))].map((item) => ({ ...item, target_amount: 0 })));
  };

  /** Leaves no category, or only "Misc." or "Other" when there are entries to put in it. */
  const deleteCategories = async (kind: "expense" | "income", uid: string) => {
    const { categories, entries } = await categoriesInUse(kind);
    // Leaves a deleted row behind, so an empty list is known to be on purpose.
    await (kind === "expense" ? saveExpenseCategories : saveIncomeCategories)(uid, categories, true);
    if (entries.length === 0) { await replaceCategories(kind, uid, []); return; }
    const name = FALLBACK_CATEGORY[kind];
    const fallback = { id: crypto.randomUUID(), ...categories.find((item) => sameCategory(item.name, name)), name, target_amount: 0 };
    await (kind === "expense" ? saveExpenseCategories : saveIncomeCategories)(uid, [fallback]);
    await moveAllToCategory(kind, uid, fallback);
    if (kind === "expense") applyTransactions(transactionsRef.current.map((item) => ({ ...item, category_id: fallback.id, category_name: name })), uid);
    else applyIncome(incomeRef.current.map((item) => ({ ...item, category_id: fallback.id, category: name })));
    await replaceCategories(kind, uid, [fallback]);
  };

  const wipeData = async (type: string) => {
    const uid = await requireUserId();
    // An undo would bring back entries from before the wipe. Categories may be created again by a refresh.
    const sheets = sheetsConfigRef.current;
    if (sheets?.undo || sheets?.connection) await saveSheetState({ undo: null, ...(sheets.connection && /categories|targets/i.test(type) ? { connection: { ...sheets.connection, categoryMap: {} } } : {}) });
    if (type === "expenses") { await wipeTable("transactions", uid); applyTransactions([], uid); }
    else if (type === "income") { await wipeTable("income", uid); applyIncome([]); }
    else if (type === "expenseCategories" || type === "incomeCategories") await resetCategories(type === "expenseCategories" ? "expense" : "income", uid);
    else if (type === "deleteExpenseCategories" || type === "deleteIncomeCategories") await deleteCategories(type === "deleteExpenseCategories" ? "expense" : "income", uid);
  };

  const shareBudget = async () => { throw new Error("Shared budgets are disabled. Each Google account only sees its own data."); };
  const backupToDrive = async () => { await ensureSignedInWithDriveScopes(); setBackingUp(true); try { if (!driveConnectionRef.current) { await connectDriveFolder(); } else { await saveBudgetToDrive(); } } finally { setBackingUp(false); } };
  const syncToCloud = async () => { await loadBudgetFromDrive(); };

  // ─── Bank feeds ───
  // Rows carry the bank's transaction id. Matching on it means that syncing twice adds nothing,
  // and that the user's own edits and deletions survive the next sync.
  const importBankRows = async (source: "plaid" | "bank_feed", rows: { expenses: BankRow[]; income: BankRow[] }): Promise<ImportCommitSummary> => {
    const uid = await requireUserId();
    const batch = previewRows(source, rows, await loadDeletedImports(uid, source));
    return commitImport(batch, { includeDuplicates: false });
  };

  const plaidConnected = Boolean(plaidConnection);
  const requirePlaid = () => {
    if (!plaidConnection) throw new Error("Connect a bank account first.");
    if (!plaidCredentials) throw new Error("Enter your Plaid client ID and secret again. They are not stored after you close the app.");
    return { ...plaidCredentials, encryptedAccessToken: plaidConnection.encryptedAccessToken };
  };

  const connectPlaid = async (publicToken: string) => {
    if (!plaidCredentials) throw new Error("Add your Plaid keys in Settings → Bank first.");
    setPlaidSyncing(true); setPlaidError(null);
    try {
      const result = await apiJson<{ itemId: string; institutionName?: string; institutionId?: string; encryptedAccessToken: string }>("/api/plaid", { body: { action: "exchange", publicToken, ...plaidCredentials } });
      let accounts: PlaidAccount[] = [];
      try { accounts = (await apiJson<{ accounts: PlaidAccount[] }>("/api/plaid", { body: { action: "accounts", ...plaidCredentials, encryptedAccessToken: result.encryptedAccessToken } })).accounts; }
      catch (error) { console.warn("Plaid connected, but its account list could not be read", error); }
      await saveUserProfilePatch({ plaidConnection: { itemId: result.itemId, institutionName: result.institutionName || "Unknown Bank", institutionId: result.institutionId, accounts, encryptedAccessToken: result.encryptedAccessToken, connectedAt: getIsoNow() } });
    } catch (error) { setPlaidError(error instanceof Error ? error.message : "Failed to connect Plaid."); throw error; }
    finally { setPlaidSyncing(false); }
  };

  const disconnectPlaid = async () => {
    // Ends access at Plaid too. Without the credentials, or if Plaid refuses, still forget the connection here.
    if (plaidConnection && plaidCredentials) await apiJson("/api/plaid", { body: { action: "disconnect", ...requirePlaid() } }).catch((error) => console.warn("Plaid did not confirm the disconnect", error));
    await saveUserProfilePatch({ plaidConnection: null, plaidCategoryMappings: [] });
    setPlaidError(null);
  };

  const syncPlaidTransactions = async (): Promise<ImportCommitSummary> => {
    setPlaidSyncing(true); setPlaidError(null);
    try {
      const credentials = requirePlaid();
      const connection = plaidConnection!;
      const result = await apiJson<{ added: PlaidTransaction[]; modified: PlaidTransaction[]; removed: string[]; nextCursor: string }>("/api/plaid", {
        // Earlier spending is normally in the budget already, from a sheet or by hand.
        body: { action: "transactions", ...credentials, cursor: connection.syncCursor, startDate: connection.connectedAt.slice(0, 10) },
      });
      const toRow = (tx: PlaidTransaction): BankRow => ({
        __sourceId: tx.transactionId, __currency: tx.currency, __rawDescription: `${tx.accountName}: ${tx.name}`,
        __row: [tx.date, tx.merchantName || tx.name, tx.amount, tx.direction === "in" ? mapPlaidIncomeCategory(tx.category) : mapPlaidCategory(tx.category, plaidCategoryMappings), ""],
      });

      const uid = await requireUserId();
      for (const tx of result.modified) {
        const patch = { date: tx.date, amount: tx.amount };
        const isThis = (item: Transaction | Income) => item.import_source === "plaid" && item.source_id === tx.transactionId;
        const expense = transactionsRef.current.find(isThis); const incomeItem = incomeRef.current.find(isThis);
        if (expense) await updateTransaction(expense.id, patch);
        else if (incomeItem) await updateIncome(incomeItem.id, patch);
      }
      const removed = new Set(result.removed);
      const isRemoved = (item: Transaction | Income) => item.import_source === "plaid" && removed.has(item.source_id || "");
      if (removed.size > 0) {
        await softDeleteRows("transactions", uid, transactionsRef.current.filter(isRemoved).map((item) => item.id));
        await softDeleteRows("income", uid, incomeRef.current.filter(isRemoved).map((item) => item.id));
        applyTransactions(transactionsRef.current.filter((item) => !isRemoved(item)), uid);
        applyIncome(incomeRef.current.filter((item) => !isRemoved(item)));
      }
      const summary = await importBankRows("plaid", {
        expenses: result.added.filter((tx) => tx.direction === "out").map(toRow), income: result.added.filter((tx) => tx.direction === "in").map(toRow),
      });
      // Move the cursor last. If saving failed above, the next sync fetches the same changes again.
      await saveUserProfilePatch({ plaidConnection: { ...connection, syncCursor: result.nextCursor, lastSyncAt: getIsoNow() } });
      return summary;
    } catch (error) { setPlaidError(error instanceof Error ? error.message : "Failed to sync Plaid transactions."); throw error; }
    finally { setPlaidSyncing(false); }
  };

  const fetchPlaidAccounts = async () => (await apiJson<{ accounts: PlaidAccount[] }>("/api/plaid", { body: { action: "accounts", ...requirePlaid() } })).accounts;

  const tellerConnected = Boolean(tellerConnection);
  const requireTeller = () => {
    if (!tellerConnection) throw new Error("Connect a bank account first.");
    if (!tellerCredentials) throw new Error("Enter your Teller application details again. They are not stored after you close the app.");
    return { ...tellerCredentials, encryptedAccessToken: tellerConnection.encryptedAccessToken };
  };

  const connectTeller = async (enrollment: TellerEnrollment) => {
    if (!tellerCredentials) throw new Error("Add your Teller keys in Settings → Bank first.");
    setTellerSyncing(true); setTellerError(null);
    try {
      const result = await apiJson<{ accounts: TellerAccount[]; encryptedAccessToken: string }>("/api/teller", { body: { action: "connect", accessToken: enrollment.accessToken, ...tellerCredentials } });
      await saveUserProfilePatch({ tellerConnection: {
        enrollmentId: enrollment.enrollment.id, encryptedAccessToken: result.encryptedAccessToken, institutionName: enrollment.enrollment.institution.name,
        institutionId: enrollment.enrollment.institution.id, userId: enrollment.user.id, accounts: result.accounts, connectedAt: getIsoNow(),
      } });
    } catch (error) { setTellerError(error instanceof Error ? error.message : "Failed to connect Teller."); throw error; }
    finally { setTellerSyncing(false); }
  };

  const disconnectTeller = async () => {
    if (tellerConnection && tellerCredentials) await apiJson("/api/teller", { body: { action: "disconnect", ...requireTeller() } }).catch((error) => console.warn("Teller did not confirm the disconnect", error));
    await saveUserProfilePatch({ tellerConnection: null, tellerCategoryMappings: [] });
    setTellerError(null);
  };

  const syncTellerTransactions = async (): Promise<ImportCommitSummary> => {
    setTellerSyncing(true); setTellerError(null);
    try {
      const credentials = requireTeller();
      const connection = tellerConnection!;
      const result = await apiJson<{ transactions: TellerTransaction[]; errors: Array<{ account: string; error: string }> }>("/api/teller", {
        body: { action: "sync-all", ...credentials, startDate: connection.connectedAt.slice(0, 10), lastSyncDate: connection.lastSyncAt?.slice(0, 10) },
      });
      const toRow = (tx: TellerTransaction): BankRow => ({
        __sourceId: tx.transactionId, __currency: tx.currency, __rawDescription: tx.description,
        __row: [tx.date, tx.details?.counterparty || tx.description, tx.amount, tx.direction === "in" ? mapTellerIncomeCategory(tx) : mapTellerCategory(tx, tellerCategoryMappings), ""],
      });
      const summary = await importBankRows("bank_feed", {
        expenses: result.transactions.filter((tx) => tx.direction === "out").map(toRow), income: result.transactions.filter((tx) => tx.direction === "in").map(toRow),
      });
      if (result.errors.length > 0) setTellerError(`Could not read ${result.errors.map((item) => `${item.account} (${item.error})`).join(", ")}. The other accounts were synced.`);
      // Keep the old date after a partial failure, so the failed account is not left with a gap.
      else await saveUserProfilePatch({ tellerConnection: { ...connection, lastSyncAt: getIsoNow() } });
      return summary;
    } catch (error) { setTellerError(error instanceof Error ? error.message : "Failed to sync Teller transactions."); throw error; }
    finally { setTellerSyncing(false); }
  };

  const fetchTellerAccounts = async () => (await apiJson<{ accounts: TellerAccount[] }>("/api/teller", { body: { action: "accounts", ...requireTeller() } })).accounts;

  // Typed one letter at a time in Settings, so wait for a pause before saving.
  const mappingSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveMappingsSoon = (patch: Partial<UserProfileDocument>) => {
    applyProfile(patch);
    if (mappingSaveTimerRef.current) clearTimeout(mappingSaveTimerRef.current);
    mappingSaveTimerRef.current = setTimeout(() => {
      void saveUserProfilePatch(patch).catch((error) => console.error("Failed to save category overrides", error));
    }, 800);
  };

  const saveAiConfigFn = async (config: AiProviderConfig | null) => { await saveUserProfilePatch({ aiConfig: config }); };

  const saveOnboarding = async (columns: { onboarding_step: number; onboarding_completed?: boolean }) => {
    const { error } = await supabase.from('users').update(columns).eq('id', await requireUserId());
    if (error) throw error;
  };
  const saveOnboardingStep = async (step: number) => { setOnboardingStep(step); await saveOnboarding({ onboarding_step: step }); };
  const completeOnboarding = async () => { await saveOnboarding({ onboarding_completed: true, onboarding_step: 6 }); setOnboardingCompleted(true); };

  return (
    <FirebaseContext.Provider
      value={{
        user, loading, authError, clearAuthError: () => setAuthError(null),
        onboardingCompleted, onboardingStep, saveOnboardingStep, completeOnboarding,
        budgetId,
        ownerEmail: user?.email || null, sharedUsers: [], expenseCategories, incomeCategories,
        categories: expenseCategories, transactions, income, recurringRules, preferences,
        updatePreferences, updateSingleExchangeRate, signIn, logout, addTransaction, refreshTransactionsNow, updateTransaction,
        deleteTransaction, addIncome, updateIncome, deleteIncome, deleteEntries, restoreEntries, setEntriesCategory, createRecurringRule,
        updateRecurringRule, deleteRecurringRule, generateRecurringTransactions, getUpcomingRecurring,
        updateExpenseCategoryTarget, updateIncomeCategoryTarget, updateCategoryTarget,
        addExpenseCategory, addIncomeCategory, deleteExpenseCategory, deleteIncomeCategory,
        updateExpenseCategoryName, updateIncomeCategoryName,
        previewImport, commitImport, importData, wipeData, backupToDrive,
        syncToCloud, shareBudget, googleSheetsConfig, googleSheetsConnected: Boolean(googleSheetsAccessToken && user),
        connectGoogleSheets: ensureSignedInWithDriveScopes, disconnectGoogleSheets: () => storeAccessToken(null),
        sheetConnection: getConnection(googleSheetsConfig), lastImport: googleSheetsConfig?.undo || null,
        readSheet, prepareSheetImport, importSheet, refreshSheet, undoLastImport, disconnectSheet, restoreSheetConnection,
        backingUp, isSyncing, lastSynced, driveConnection, driveConnected: Boolean(driveConnection),
        driveSyncError, connectDriveFolder, previewBudgetFromDrive, loadBudgetFromDrive, disconnectDriveFolder,
        googleSheetsAccessToken, plaidConnected, plaidConnection, plaidSyncing, plaidError,
        plaidCredentials, plaidCategoryMappings, connectPlaid, disconnectPlaid, syncPlaidTransactions,
        fetchPlaidAccounts, setPlaidCredentials, setPlaidCategoryMappings: (mappings) => saveMappingsSoon({ plaidCategoryMappings: mappings }), tellerConnected, tellerConnection,
        tellerSyncing, tellerError, tellerCredentials, tellerCategoryMappings, connectTeller, disconnectTeller,
        syncTellerTransactions, fetchTellerAccounts, setTellerCredentials, setTellerCategoryMappings: (mappings) => saveMappingsSoon({ tellerCategoryMappings: mappings }),
        aiConfig, saveAiConfig: saveAiConfigFn,
        deleteAccount,
      }}
    >
      {children}
    </FirebaseContext.Provider>
  );
};

export const useFirebase = () => {
  const context = useContext(FirebaseContext);
  if (!context) throw new Error("useFirebase must be used within a FirebaseProvider");
  return context;
};
