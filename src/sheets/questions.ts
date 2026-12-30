import { openQuestions, type TableQuestion } from "../tables/questions";
import type { EntryField, EntryList, ListCorrections } from "./types";

export type Question = TableQuestion<EntryField, EntryList> | { list?: EntryList; field: "currency" };

/** What the review asks before an import: the unclear columns and dates, then the currency. */
export const questionsFor = (lists: EntryList[], corrections: ListCorrections, currencySure: boolean): Question[] => {
  const open = lists.filter((list) => corrections[list.id]?.kind !== "ignore");
  const unclear = openQuestions<EntryField, EntryList>(open);
  return currencySure ? unclear : [...unclear, { list: open.find((list) => list.layout === "list" && list.count > 0), field: "currency" }];
};
