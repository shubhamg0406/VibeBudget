import { normalizeCategoryName } from "./categoryNames.js";

/** Money that left for good, or money moved into investments and savings. */
export type CategoryKind = "spending" | "invested";
/** Who decided: the person in the app, the sheet's Type column, or the category's name. The app always wins. */
export interface KindChoice { kind: CategoryKind; by: "app" | "sheet" | "name" }
export type CategoryKinds = Record<string, KindChoice>;

export const categoryKey = (name: string) => normalizeCategoryName(name || "").toLowerCase();

const INVESTED = /\b(invest(s|ed|ing|ments?)?|savings?|rrsps?|tfsas?|fhsas?|resps?|rdsps?|401 ?\(?k\)?|roth|iras?|isas?|etfs?|(index|mutual|emergency|pension|provident) funds?|stocks?|bonds?|crypto(currency)?|bitcoin|brokerage|retirement|pensions?|ppf|nps|sips?|fixed deposits?|term deposits?|gics?)\b/i;
const COSTS = /\b(fees?|interest|loans?|tax(es)?|charges?|commissions?|insurance)\b/i;

export const suggestKind = (name: string): CategoryKind => (INVESTED.test(name) && !COSTS.test(name) ? "invested" : "spending");
export const kindOf = (name: string, kinds?: CategoryKinds): CategoryKind => kinds?.[categoryKey(name)]?.kind || suggestKind(name);

/** What a Type column says. Words such as "Fixed" or "Needs" say nothing about investing. */
export const isInvestedType = (text: string) => /\b(invest(ments?|ing|ed)?|savings?)\b/i.test(text);

/** A renamed category keeps its kind, also when the old name was the only reason for it. */
export const renameKind = (kinds: CategoryKinds | undefined, before: string, after: string): CategoryKinds | null => {
  const kind = kindOf(before, kinds); const saved = kinds?.[categoryKey(before)];
  if (categoryKey(before) === categoryKey(after) || (!saved && suggestKind(after) === kind)) return null;
  const { [categoryKey(before)]: _old, ...rest } = kinds || {};
  return { ...rest, [categoryKey(after)]: saved || { kind, by: "app" } };
};

/** Drops anything that is not a kind, so a damaged backup cannot break the totals. */
export const cleanKinds = (value: unknown): CategoryKinds => Object.fromEntries(Object.entries((value && typeof value === "object" ? value : {}) as CategoryKinds)
  .filter(([, choice]) => (choice?.kind === "spending" || choice?.kind === "invested") && ["app", "sheet", "name"].includes(choice.by)));
