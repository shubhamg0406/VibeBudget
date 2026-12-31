export interface ExpenseCategory {
  id: string;
  name: string;
  target_amount: number;
}

export interface IncomeCategory {
  id: string;
  name: string;
  target_amount: number;
}

export type Category = ExpenseCategory;

export interface Transaction {
  id: string;
  date: string;
  vendor: string;
  amount: number;
  amount_formula?: string;
  currency?: string;
  category_id: string;
  category_name: string;
  notes: string;
  import_source?: ImportSource;
  source_id?: string;
  import_batch_id?: string;
  raw_description?: string;
  status?: TransactionStatus;
  recurring_rule_id?: string;
  is_recurring_instance?: boolean;
  updated_at?: string;
  updatedAt?: number;
  deleted?: boolean;
}

export interface EntryRef { type: "expense" | "income"; id: string }

export interface Income {
  id: string;
  date: string;
  source: string;
  amount: number;
  currency?: string;
  category_id?: string;
  category: string;
  notes?: string;
  import_source?: ImportSource;
  source_id?: string;
  import_batch_id?: string;
  raw_description?: string;
  status?: TransactionStatus;
  recurring_rule_id?: string;
  is_recurring_instance?: boolean;
  updated_at?: string;
  deleted?: boolean;
}

export type ImportSource = "csv" | "google_sheet" | "android_notifications" | "manual_backup" | "bank_feed" | "plaid" | "document_ocr";
export type ImportRecordKind = "expense" | "income" | "expenseCategory" | "incomeCategory";
export type ImportRecordStatus = "new" | "duplicate" | "warning" | "invalid";
export type TransactionStatus = "posted" | "pending";

export interface ImportRecord {
  id: string;
  kind: ImportRecordKind;
  status: ImportRecordStatus;
  source: ImportSource;
  source_id?: string;
  date?: string;
  merchant?: string;
  amount?: number;
  category?: string;
  notes?: string;
  raw_description?: string;
  currency?: string;
  confidence: number;
  warnings: string[];
  raw_payload?: unknown;
}

export interface ImportBatch {
  id: string;
  source: ImportSource;
  createdAt: string;
  records: ImportRecord[];
  ignoredRows: number;
  warnings: string[];
  /** Ids of app rows from the same source that no longer match anything in this import. */
  unmatchedExistingIds?: string[];
  summary: {
    total: number;
    new: number;
    duplicate: number;
    warning: number;
    invalid: number;
  };
}

export interface ImportPreviewOptions {
  type?: "expenses" | "income" | "expenseCategories" | "incomeCategories";
  hasHeader?: boolean;
}

export interface ImportCommitOptions {
  includeDuplicates?: boolean;
  recordIds?: string[];
}

export interface ImportCommitSummary {
  imported: number;
  skipped: number;
  invalid: number;
}

export interface ExtractedTransactionCandidate {
  date: string;
  merchant: string;
  amount: number;
  category: string;
  notes: string;
  pre_tax_amount?: number;
  tax_amount?: number;
  taxable?: boolean;
  receipt_tax_total?: number;
  receipt_subtotal?: number;
  confidence: number;
  warnings: string[];
  source_file: string;
  page?: number;
}

export interface ExtractTransactionsRequest {
  files: Array<{ name: string; type: string; content: string }>;
  targetType: "expenses" | "income";
  aiConfig?: AiProviderConfig;
}

export interface ExtractTransactionsResponse {
  candidates: ExtractedTransactionCandidate[];
  errors: Array<{ file: string; error: string }>;
  summary: {
    filesProcessed: number;
    filesFailed: number;
    totalCandidates: number;
  };
}

export type ImpExActionType =
  | "import_csv"
  | "import_excel"
  | "import_json_backup"
  | "export_csv_zip"
  | "export_excel"
  | "export_json_backup"
  | "import_document_ocr";

export interface ImportSession {
  source: "csv" | "excel";
  target: "expenses" | "income" | "expenseCategories" | "incomeCategories";
  duplicatePolicy: "skip" | "include";
  preview: ImportBatch | null;
}

export interface RestoreSession {
  mode: "safe_merge" | "replace_all";
  typedConfirmation?: string;
  previewCounts: {
    expenseCategories: number;
    incomeCategories: number;
    transactions: number;
    income: number;
  };
}

export interface ExportJob {
  actionType: ImpExActionType;
  artifactType: "zip" | "xlsx" | "json";
  createdAt: string;
  scope: string;
}

export interface RecurringRule {
  id: string;
  uid: string;
  type: "expense" | "income";
  amount: number;
  vendor?: string;
  source?: string;
  category_id?: string;
  category_name?: string;
  category?: string;
  notes?: string;
  original_currency?: string;
  original_amount?: number;
  day_of_month: number;
  frequency: "monthly";
  start_date: string;
  end_date?: string;
  last_generated_month: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface UpcomingRecurringInstance {
  rule_id: string;
  projected_date: string;
  type: "expense" | "income";
  amount: number;
  vendor?: string;
  source?: string;
  category_name?: string;
  notes?: string;
}

export type FxRateMode = "live" | "fixed" | "historical";

export interface ExchangeRate {
  currency: string;       // e.g., "USD"
  rateToBase: number;     // e.g., 1.35 (1 USD = 1.35 Base Currency)
  mode?: FxRateMode;      // default "fixed" for backwards compat
  liveRateUpdatedAt?: string; // ISO timestamp of last live fetch
}

/** A plan to set money aside each month. Months are "2026-12", days "2026-12-28", amounts in the base currency. */
export interface SetAside {
  id: string;
  /** When it was last changed, so that the later of two devices wins. */
  updated: string;
  /** Kept without its plan, so that another device does not bring it back. */
  removed?: true;
  name: string;
  category: string; categoryId?: string;
  /** One bill, several purchases in the category, such as gifts, or a savings goal. A goal has no category. */
  kind: "bill" | "purchases" | "goal";
  /** Where the bill is paid. See `shopKey`. */
  shops?: string[];
  /** The plan at the start. `every` is in months, 0 for once. */
  amount: number; due: string; every: 0 | 3 | 6 | 12;
  /** For a goal: `due` is in its last month, or empty when a fixed amount is set aside each month. */
  monthly?: number;
  /** The first month, and what was already saved by then. */
  start: string; saved?: number;
  /** Later changes, each from its month on, so that what was saved before stays. `move` is a due day and its new day. */
  changes?: Array<{ from: string; amount: number; every: SetAside["every"]; move?: [string, string]; /** For a goal. */ due?: string; monthly?: number }>;
  /** Entries the person chose as paid from this (true) or not (false). */
  marks?: Record<string, boolean>;
  /** Due days that were "not this time", with the month in which the money went back. */
  skipped?: Record<string, string>;
  /** For a goal: another amount in a month (0 to skip it), and what was taken out in a month. */
  months?: Record<string, number>; out?: Record<string, number>;
  /** For a goal: the month in which it was used, and whether the person has seen that it was reached. */
  finished?: string; reachedSeen?: true;
  /** The month in which it was turned off. */
  off?: string;
}

export interface Preferences {
  baseCurrency: string;       // e.g., "CAD"
  exchangeRates: ExchangeRate[];
  coreExcludedCategories?: string[]; // Used by versions before Reports. Kept so that nothing is lost.
  /** Which expense categories are investments or savings, by category name. */
  categoryKinds?: import("./utils/categoryKinds").CategoryKinds;
  /** Bills and pay that the app took for regular and the person said are not. See `patternId`. */
  notRegular?: string[];
  /** Shops the app was not sure about and the person counts as bills. See `patternId`. */
  countAsBill?: string[];
  /** Costs that do not come every month, with money set aside for them. Only the plan: `utils/setAside` works out the rest. */
  setAside?: SetAside[];
  /** Price rises the person has seen: for each bill (`patternId`) the day of the first payment at the new price. */
  priceRisesSeen?: Record<string, string>;
  /** The person has read that categories they once left out now count as spending. */
  coreNoticeRead?: boolean;
}

export type View = "dashboard" | "transactions" | "reports" | "settings" | "docs";

export type DateRangeOption = "this-month" | "last-month" | "last-3-months" | "last-6-months" | "ytd" | "last-12-months" | "custom";

export interface DateRange {
  start: string; // YYYY-MM-DD
  end: string;   // YYYY-MM-DD
  option: DateRangeOption;
}

export type PlaidEnv = "sandbox" | "production";

export interface DriveConnection {
  folderId: string;
  folderName: string;
  folderUrl?: string | null;
  budgetFileId?: string | null;
  budgetFileName: string;
  connectedAt: string;
  lastMirrorAt?: string | null;
  lastRestoreAt?: string | null;
  lastError?: string | null;
}

export interface PlaidCredentials {
  clientId: string;
  secret: string;
  environment: PlaidEnv;
}

export interface PlaidAccount {
  id: string;
  name: string;
  mask?: string;
  type: string;
  subtype?: string;
  balances?: {
    current?: number;
    available?: number;
    limit?: number;
    currency: string;
  };
}

export interface PlaidConnection {
  itemId: string;
  institutionName?: string;
  institutionId?: string;
  accounts: PlaidAccount[];
  connectedAt: string;
  lastSyncAt?: string;
  syncCursor?: string;
  encryptedAccessToken: string;
  error?: string | null;
}

export interface PlaidTransaction {
  transactionId: string;
  accountId: string;
  accountName: string;
  date: string;
  name: string;
  merchantName?: string;
  /** Always positive; `direction` says whether money left or arrived. */
  amount: number;
  direction: "in" | "out";
  currency?: string;
  category?: string[];
  pending: boolean;
}

export interface PlaidCategoryMapping {
  plaidCategory: string;
  vibeBudgetCategory: string;
}

// ─── Teller Types ─────────────────────────────────────────────────────

export type TellerEnv = "sandbox" | "development" | "production";

export interface TellerCredentials {
  applicationId: string;
  certificate: string;   // PEM-encoded client certificate
  privateKey: string;    // PEM-encoded private key
  environment: TellerEnv;
}

export interface TellerAccount {
  id: string;
  name: string;
  lastFour: string;
  type: string;
  subtype: string;
  institution: {
    id: string;
    name: string;
  };
  currency: string;
  balances?: {
    available?: number;
    ledger?: number;
    currency: string;
  };
}

export interface TellerEnrollment {
  accessToken: string;
  user: {
    id: string;
    name?: string;
    email?: string;
  };
  enrollment: {
    id: string;
    institution: {
      id?: string;
      name: string;
    };
  };
}

export interface TellerConnection {
  enrollmentId: string;
  encryptedAccessToken: string;
  institutionName: string;
  institutionId?: string;
  userId: string;
  accounts: TellerAccount[];
  connectedAt: string;
  lastSyncAt?: string;
  error?: string | null;
}

export interface TellerTransaction {
  transactionId: string;
  accountId: string;
  accountName: string;
  date: string;
  description: string;
  amount: number;
  currency: string;
  direction: "in" | "out";
  type: string;
  status: "posted" | "pending";
  details?: {
    category?: string;
    counterparty?: string;
  };
}

export interface TellerCategoryMapping {
  tellerCategory: string;
  vibeBudgetCategory: string;
}

export type IntegrationHub = "google_workspace" | "finance_feeds";

export type WorkspaceFlow = "sheets_source" | "drive_vault";

export type FeedProvider = "plaid" | "teller";

export type ConnectionStatus = "not_connected" | "configured" | "connected" | "needs_attention";

export interface SyncStatusSummary {
  provider: FeedProvider;
  lastSyncAt: string | null;
  imported: number;
  skipped: number;
  invalid: number;
  status: "idle" | "syncing" | "success" | "error";
  errorMessage?: string;
}

export interface RestoreStatusSummary {
  lastRestoreAt: string | null;
  lastPreviewAt: string | null;
  previewCounts?: {
    expenseCategories: number;
    incomeCategories: number;
    transactions: number;
    income: number;
  };
}

export type AiProvider = "gemini" | "deepseek";

export interface AiProviderConfig {
  provider: AiProvider;
  model: string;
  apiKey: string;
}

export const AI_PROVIDER_MODELS: Record<AiProvider, { label: string; value: string }[]> = {
  gemini: [
    { label: "Gemini 2.5 Flash (fast, good accuracy)", value: "gemini-2.5-flash" },
    { label: "Gemini 2.5 Pro (best accuracy)", value: "gemini-2.5-pro" },
    { label: "Gemini 2.5 Flash Lite (fastest, text-only)", value: "gemini-2.5-flash-lite" },
  ],
  deepseek: [
    { label: "DeepSeek Chat (V3, general purpose)", value: "deepseek-chat" },
    { label: "DeepSeek Reasoner (R1, reasoning)", value: "deepseek-reasoner" },
  ],
};

export const AI_PROVIDER_LABELS: Record<AiProvider, string> = {
  gemini: "Google Gemini",
  deepseek: "DeepSeek",
};

export const AI_PROVIDER_DEFAULT_MODEL: Record<AiProvider, string> = {
  gemini: "gemini-2.5-flash",
  deepseek: "deepseek-chat",
};
