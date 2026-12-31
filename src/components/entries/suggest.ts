import { shiftDays, shopKey, type Entry } from "../../utils/money";
import type { ImportSource, Income, Transaction } from "../../types";
import { plain, type EntryType } from "./rows";

export interface Shop { key: string; name: string; score: number; category: string | null }

/** Where a category was guessed or repeated, not chosen by a person. */
const AUTOMATIC = new Set<ImportSource>(["plaid", "bank_feed", "android_notifications", "document_ocr"]);
/** The entries whose category nobody chose: from a bank, from a scan, or repeated every month. */
export const automaticIds = (items: Array<Transaction | Income>) => new Set(items.filter((item) => item.is_recurring_instance || (item.import_source && AUTOMATIC.has(item.import_source))).map((item) => String(item.id)));

/**
 * The shops someone used before, the likely ones first: often and recent beats long ago.
 * The category is the latest one a person chose for that shop, or else the latest one it had.
 */
export const learnShops = (entries: Entry[], type: EntryType, today: string, isKnownCategory: (key: string) => boolean, automatic: Set<string> = new Set()): Shop[] => {
  const groups = new Map<string, Entry[]>();
  for (const entry of entries) if ((entry.flow === "made") === (type === "income") && entry.name !== "No name") {
    const group = groups.get(entry.shop); if (group) group.push(entry); else groups.set(entry.shop, [entry]);
  }
  const now = Date.parse(today); const year = shiftDays(today, -365);
  return [...groups].map(([key, all]) => {
    const known = all.filter((item) => isKnownCategory(item.categoryKey)).reverse();
    const category = (known.find((item) => !automatic.has(String(item.id))) || known[0])?.category ?? null;
    const score = all.reduce((total, entry) => total + (entry.date < year ? 0.001 : 0.5 ** (Math.max(0, now - Date.parse(entry.date)) / 86_400_000 / 45)), 0);
    return { key, name: all[all.length - 1].name, score, category };
  }).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
};

export const findShop = (shops: Shop[], name: string) => (name.trim() ? shops.find((shop) => shop.key === shopKey(name)) : undefined);

/** Shops that start with the typed text, then those with a word that does, then those that contain it. */
export const matchShops = (shops: Shop[], typed: string, limit = 6): Shop[] => {
  const text = plain(typed.trim());
  if (!text) return shops.slice(0, limit);
  const rank = (shop: Shop) => { const name = plain(shop.name); return name === text ? -1 : name.startsWith(text) ? 0 : name.includes(` ${text}`) ? 1 : name.includes(text) ? 2 : -1; };
  return shops.map((shop) => ({ shop, order: rank(shop) })).filter(({ order }) => order >= 0).sort((a, b) => a.order - b.order).slice(0, limit).map(({ shop }) => shop);
};
