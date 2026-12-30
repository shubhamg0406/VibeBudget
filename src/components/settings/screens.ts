export type SettingsScreen = "categories" | "currency" | "google-sheet" | "bank" | "import" | "export" | "backup" | "account" | "delete-account" | "ai" | "clear-data" | "setup";

const SCREENS: SettingsScreen[] = ["categories", "currency", "google-sheet", "bank", "import", "export", "backup", "account", "delete-account", "ai", "clear-data", "setup"];

/** Addresses of the earlier version, so that bookmarks and links keep working. */
const OLD_ADDRESSES: Record<string, SettingsScreen> = {
  data: "import", "google-workspace": "google-sheet", google_workspace: "google-sheet", connections: "google-sheet",
  "finance-feeds": "bank", finance_feeds: "bank", maintenance: "clear-data",
};
export const screenFromSlug = (slug?: string): SettingsScreen | null => (SCREENS.includes(slug as SettingsScreen) ? slug as SettingsScreen : OLD_ADDRESSES[slug || ""] || null);
