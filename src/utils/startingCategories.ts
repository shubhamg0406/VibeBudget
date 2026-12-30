import { normalizeCategoryName } from "./categoryNames";

/** The categories a new account starts with. */
export const STARTING_CATEGORIES = {
  expense: [
    "Alcohol", "Canada Investments", "Car fuel", "Car maintenance", "Car Parking",
    "Clothing", "Donation", "Electronics", "Entertainment", "Gifts", "Going out food",
    "Groceries", "Household Items", "India Transfer Investment", "Insurance", "Medical",
    "Misc.", "Public transportation", "Rent", "Shopping", "Telecom", "Travel", "Utilities",
  ],
  income: ["Card Refunds", "Expense Reimbursement", "Job", "Other", "Side Project", "Tax Refund"],
};
/** Where entries without a category go. */
export const FALLBACK_CATEGORY = { expense: "Misc.", income: "Other" };

export const sameCategory = (a: string, b: string) => normalizeCategoryName(a).toLowerCase() === normalizeCategoryName(b).toLowerCase();
