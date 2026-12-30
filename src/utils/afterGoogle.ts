/** Connecting Google leaves the page and comes back to the dashboard. This remembers what the person was doing. */
const KEY = "vibebudget_after_google";
export interface AfterGoogle { screen: "google-sheet" | "backup"; action?: "pick" | "read" | "refresh"; spreadsheetId?: string }

export const rememberAfterGoogle = (next: AfterGoogle) => sessionStorage.setItem(KEY, JSON.stringify({ ...next, at: Date.now() }));
export const forgetAfterGoogle = () => sessionStorage.removeItem(KEY);
export const readAfterGoogle = (): AfterGoogle | null => {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) || "null") as (AfterGoogle & { at: number }) | null;
    return saved && Date.now() - saved.at < 10 * 60_000 ? saved : null;
  } catch { return null; }
};
export const isGoingToGoogle = (error: unknown) => error instanceof Error && error.message.startsWith("Redirecting to Google");
