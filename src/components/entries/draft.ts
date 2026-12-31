import type { EntryType } from "./rows";

/** Everything someone typed in the form. Kept on this device until it is saved or thrown away. */
export interface Draft {
  type: EntryType; amount: string; isRefund: boolean; shop: string;
  /** Per type, so switching between expense and income loses nothing. Null: nothing chosen, so the suggestion counts. */
  category: Record<EntryType, string | null>;
  /** Null: today, also when the draft is opened again tomorrow. */
  date: string | null;
  notes: string; currency: string; repeats: boolean; repeatDay: number | null; repeatEnd: string;
}

const PREFIX = "vibebudget_entry_draft";
const keyOf = (user: string, entry: string) => `${PREFIX}:${user}:${entry}`;

export const readDraft = (user: string, entry: string): Draft | null => {
  try {
    const saved = JSON.parse(localStorage.getItem(keyOf(user, entry)) || "null") as Draft | null;
    return saved && typeof saved.amount === "string" && typeof saved.shop === "string" && saved.category ? saved : null;
  } catch { return null; }
};
export const keepDraft = (user: string, entry: string, draft: Draft | null) => {
  try { if (draft) localStorage.setItem(keyOf(user, entry), JSON.stringify(draft)); else localStorage.removeItem(keyOf(user, entry)); }
  catch { /* A full or blocked storage must not stop someone from typing. */ }
};
