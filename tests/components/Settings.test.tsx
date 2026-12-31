import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "../../src/App";
import { screenFromSlug } from "../../src/components/settings/screens";
import { SheetAccessError } from "../../src/sheets/load";
import { rememberAfterGoogle } from "../../src/utils/afterGoogle";
import { makeTransaction } from "../utils/fixtures";
import { renderWithProviders } from "../utils/renderWithProviders";
import { book as makeBook, day, ownersLayout, tab } from "../utils/sheetFixtures";
import { readWorkbook } from "../../src/sheets/detect";
import { getConnection, nextConnection, planImport } from "../../src/sheets/plan";
import type { SheetWorkbook } from "../../src/sheets/types";
import { normalizeCategoryName } from "../../src/utils/categoryNames";

/** A Canadian sheet, like the main currency, so the app has nothing to ask. */
const ownSheet = () => ({ ...ownersLayout(), locale: "en_CA" });
type Options = Parameters<typeof renderWithProviders>[1];
const LINK = "https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/edit#gid=0";
const openSettings = (path = "", options: Options = {}) => {
  const view = renderWithProviders(<App />, options);
  fireEvent.click(screen.getAllByRole("button", { name: "Settings" })[0]);
  if (path) fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${path}`) }));
  return view;
};

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });

describe("the settings page", () => {
  it("is one page with four groups, a state on each row and rare options closed", () => {
    openSettings();
    for (const name of ["Budget", "Connections", "Your data", "Account"]) expect(screen.getByRole("heading", { name })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Google Sheet.*Not connected/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Currency.*CAD/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Delete account/ })).toBeNull();
    expect(screen.getByText("Advanced").closest("details")).not.toHaveAttribute("open");
  });

  it.each([["Categories and targets", "Categories and targets"], ["Currency", "Currency"], ["Google Sheet", "Google Sheet"], ["Bank", "Bank"], ["Import a file", "Import a file"], ["Export", "Export"], ["Backup and restore", "Backup and restore"], ["Account", "Account"], ["AI assistant", "AI assistant"], ["Clear data", "Clear data"]])("opens %s and goes back", (row, heading) => {
    openSettings(row);
    expect(screen.getByRole("heading", { level: 2, name: heading })).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Settings" }).at(-1)!);
    expect(screen.getByRole("heading", { name: "Your data" })).toBeInTheDocument();
  });

  it("keeps the addresses of the earlier version working", () => {
    expect(["data", "google-workspace", "categories", "finance-feeds", "currency", "ai", "maintenance", "setup", "nonsense"].map(screenFromSlug))
      .toEqual(["import", "google-sheet", "categories", "bank", "currency", "ai", "clear-data", "setup", null]);
  });
});

describe("the Google Sheet screen", () => {
  it("goes from a pasted link to a review to an import, and saves nothing before that", async () => {
    const importSheet = vi.fn(async () => undefined);
    const readSheet = vi.fn(async () => ownSheet());
    openSettings("Google Sheet", { firebase: { readSheet, importSheet, googleSheetsConnected: false } });
    fireEvent.change(screen.getByLabelText(/^(Or )?paste the link/i), { target: { value: LINK } });
    fireEvent.click(screen.getByRole("button", { name: "Read this sheet" }));
    expect(await screen.findByRole("heading", { name: "Check before importing" })).toBeInTheDocument();
    expect(readSheet).toHaveBeenCalledWith("1AbCdEfGhIjKlMnOpQrStUvWxYz012345", "link");
    expect(importSheet).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("switch", { name: /Import .*income/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Import/ }));
    await waitFor(() => expect(importSheet).toHaveBeenCalledTimes(1));
    const [plan, connection] = importSheet.mock.calls[0] as unknown as [{ income: unknown[]; transactions: unknown[] }, { access: string }];
    expect(plan.income).toHaveLength(0); expect(plan.transactions.length).toBeGreaterThan(0); expect(connection.access).toBe("link");
    expect(await screen.findByText(/^Done\./)).toBeInTheDocument();
  });

  it("explains a private sheet, offers Google, and carries on after the return", async () => {
    const readSheet = vi.fn(async (_id: string, access: string) => { if (access === "link") throw new SheetAccessError("This sheet is private."); return ownSheet(); });
    const connectGoogleSheets = vi.fn(async () => { throw new Error("Redirecting to Google to authorize Drive access."); });
    const first = openSettings("Google Sheet", { firebase: { readSheet, connectGoogleSheets, googleSheetsConnected: false } });
    fireEvent.change(screen.getByLabelText(/^(Or )?paste the link/i), { target: { value: LINK } });
    fireEvent.click(screen.getByRole("button", { name: "Read this sheet" }));
    expect(await screen.findByText(/This sheet is private/)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Connect Google" })[0]);
    await waitFor(() => expect(connectGoogleSheets).toHaveBeenCalled());
    first.unmount();
    renderWithProviders(<App />, { firebase: { readSheet, googleSheetsConnected: true } });
    expect(await screen.findByRole("heading", { name: "Check before importing" })).toBeInTheDocument();
    expect(readSheet).toHaveBeenLastCalledWith("1AbCdEfGhIjKlMnOpQrStUvWxYz012345", "google");
  });

  it("names the connected sheet before the first check, with a way to use another one", async () => {
    const readSheet = vi.fn(async () => ({ ...ownSheet(), title: "[RETIRED] Example budget" }));
    const seed = { googleSheetsConfig: { spreadsheetId: "sheet-retired", spreadsheetTitle: "[RETIRED] Example budget" } };
    const first = renderWithProviders(<App />, { route: "/settings/google-sheet?review", seed, firebase: { readSheet, googleSheetsConnected: true } });
    expect(screen.getByText("[RETIRED] Example budget")).toBeInTheDocument(); expect(readSheet).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Check my sheet" }));
    // The review says it again, also above a question.
    expect(await screen.findByText("Your sheet")).toBeInTheDocument(); expect(screen.getByText("[RETIRED] Example budget")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Use a different sheet" }));
    expect(screen.getByLabelText(/paste the link/i)).toBeInTheDocument();
    first.unmount();
    renderWithProviders(<App />, { route: "/settings/google-sheet", seed, firebase: { readSheet, googleSheetsConnected: true } });
    fireEvent.click(screen.getByRole("button", { name: "Use a different sheet" }));
    expect(screen.getByLabelText(/paste the link/i)).toBeInTheDocument();
  });

  it("offers to remove unused starting categories, off by default and by name", async () => {
    const importSheet = vi.fn(async () => undefined);
    openSettings("Google Sheet", { seed: { transactions: [], expenseCategories: [{ id: "a", name: "Alcohol", target_amount: 0 }, { id: "g", name: "Groceries", target_amount: 0 }] }, firebase: { readSheet: async () => ownSheet(), importSheet } });
    fireEvent.change(screen.getByLabelText(/^(Or )?paste the link/i), { target: { value: LINK } }); fireEvent.click(screen.getByRole("button", { name: "Read this sheet" }));
    const option = await screen.findByRole("switch", { name: "Remove unused starting categories" });
    expect(option).toHaveAttribute("aria-checked", "false"); expect(screen.getByText(/not in this sheet: .*Alcohol/)).toBeInTheDocument();
    fireEvent.click(option); fireEvent.click(screen.getByRole("button", { name: /^(Import|Apply)/ }));
    await waitFor(() => expect(importSheet).toHaveBeenCalled());
    const [plan, connection] = importSheet.mock.calls[0] as unknown as [{ deleteCategories: { expense: Array<{ id: string }> } }, object];
    expect(plan.deleteCategories.expense.map((item) => item.id)).toEqual(["a"]); expect(connection).not.toHaveProperty("removeUnused");
  });

  it("refuses something that is not a sheet link", async () => {
    openSettings("Google Sheet");
    fireEvent.change(screen.getByLabelText(/^(Or )?paste the link/i), { target: { value: "https://example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Read this sheet" }));
    expect(await screen.findByText(/not a Google Sheets link/)).toBeInTheDocument();
  });

  it("keeps the review open when the import fails", async () => {
    openSettings("Google Sheet", { firebase: { readSheet: async () => ownSheet(), importSheet: async () => { throw new Error("Nothing was imported. Check your connection."); } } });
    fireEvent.change(screen.getByLabelText(/^(Or )?paste the link/i), { target: { value: LINK } });
    fireEvent.click(screen.getByRole("button", { name: "Read this sheet" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Import/ }));
    expect(await screen.findByText(/Nothing was imported/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Import/ })).toBeEnabled();
  });
});

describe("the refresh review", () => {
  const book = (rows: Array<[string, string, number, string]>) => { const workbook = ownersLayout({ expenses: rows.map(([date, shop, amount, category]) => [null, day(date), shop, amount, category, ""]) }); return { ...workbook, id: "sheet-one" }; };
  const before = book([["2026-01-02", "Corner Shop", 20, "Groceries"], ["2026-01-03", "Old Shop", 5, "Groceries"], ["2026-01-04", "Bean Bar", 4, "Coffee"]]);
  /** The app as it is after the first import. */
  const connected = () => {
    const connection = { ...getConnection({ spreadsheetId: "sheet-one", spreadsheetTitle: "Example budget" })!, currency: "CAD" };
    const reading = readWorkbook(before);
    const plan = planImport({ reading, budget: { transactions: [], income: [], expenseCategories: [], incomeCategories: [] }, switches: connection.switches, addLookalikes: false, source: "google_sheet", connection, normalizeName: normalizeCategoryName });
    return { transactions: plan.transactions, income: plan.income, expenseCategories: [...plan.newCategories.expense], incomeCategories: [...plan.newCategories.income], googleSheetsConfig: { connection: nextConnection(connection, reading, plan) } };
  };
  const review = async (after: ReturnType<typeof book>, importSheet = vi.fn(async () => undefined)) => {
    openSettings("Google Sheet", { seed: connected(), firebase: { readSheet: async () => after, importSheet } });
    fireEvent.click(screen.getByRole("button", { name: "Change what is imported" }));
    await screen.findByRole("heading", { name: "What changed" });
    return importSheet;
  };

  it("leads with new, edited and removed rows, with old and new values", async () => {
    const importSheet = await review(book([["2026-01-02", "Corner Shop", 25, "Groceries"], ["2026-01-04", "Bean Bar", 4, "Coffee"], ["2026-01-09", "New Shop", 1, "Coffee"]]));
    expect(screen.getByRole("heading", { name: "1 edited" }).parentElement).toHaveTextContent("Corner Shop");
    expect(screen.getByText("CA$20.00").tagName).toBe("DEL"); expect(screen.getByText("CA$25.00", { selector: "ins" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "1 new" }).parentElement).toHaveTextContent("New Shop");
    expect(screen.getByRole("heading", { name: "1 removed" }).parentElement).toHaveTextContent("Old Shop");
    expect(screen.getByText("Everything in this sheet").closest("details")).not.toHaveAttribute("open");
    fireEvent.click(screen.getByRole("button", { name: "Apply 3 changes" }));
    await waitFor(() => expect(importSheet).toHaveBeenCalled());
  });

  it("says so when nothing changed, and offers nothing to import", async () => {
    await review(before);
    expect(screen.getByText("Already up to date.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^(Import|Apply|Save)/ })).toBeNull();
    // Switching a group off is worth saving, even when no entry changes.
    fireEvent.click(screen.getByRole("switch", { name: /monthly target/, hidden: true }));
    expect(screen.getByRole("button", { name: "Save my choices" })).toBeInTheDocument();
  });
});

describe("questions before an import", () => {
  const start = async (workbook: SheetWorkbook) => {
    openSettings("Google Sheet", { firebase: { readSheet: async () => workbook } });
    fireEvent.change(screen.getByLabelText(/^(Or )?paste the link/i), { target: { value: LINK } });
    fireEvent.click(screen.getByRole("button", { name: "Read this sheet" }));
  };
  it("shows only the unclear one, with rows from the sheet, then the next", async () => {
    await start({ ...makeBook([tab("Expenses", [["Date", "Shop", "Amount"], ["03/04/2026", "Corner Shop", 20], ["05/04/2026", "Bean Bar", 4]])]), locale: undefined });
    expect(await screen.findByRole("heading", { name: "Which day is 03/04/2026?" })).toBeInTheDocument();
    expect(within(screen.getByRole("table")).getByText("Corner Shop")).toBeInTheDocument();
    expect(screen.queryByText(/Found in your sheet/)).toBeNull(); expect(screen.queryByRole("button", { name: /^Import/ })).toBeNull();
    expect(screen.getByText("Check the other columns").closest("details")).not.toHaveAttribute("open");
    fireEvent.click(screen.getByRole("button", { name: /Apr\s3, 2026/i }));
    expect(await screen.findByRole("heading", { name: "Which currency is this sheet in?" })).toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox", { name: /Which currency/ }), { target: { value: "EUR" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByRole("button", { name: "Import 2 entries" })).toBeEnabled();
    expect(screen.getByText("€20.00")).toBeInTheDocument();
  });
  it("never suggests sharing a private sheet by link", () => {
    openSettings("Google Sheet", { firebase: { googleSheetsConnected: false } });
    expect(screen.getByText(/Anyone who has that link can read the whole sheet/)).toBeInTheDocument();
  });
});

describe("importing a file", () => {
  it("reads a CSV and shows the same review", async () => {
    const importSheet = vi.fn(async () => undefined);
    openSettings("Import a file", { firebase: { importSheet } });
    const file = new File(["Date,Vendor,Amount,Category\n2026-05-01,Corner Market,12.50,Groceries\n2026-05-02,Bus,3,Travel\n"], "expenses.csv", { type: "text/csv" });
    fireEvent.change(screen.getByLabelText("Choose a file"), { target: { files: [file] } });
    expect(await screen.findByText("2 expenses")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Import 2 entries" }));
    await waitFor(() => expect(importSheet).toHaveBeenCalledWith(expect.objectContaining({ added: 2 }), undefined));
  });
});

describe("things that cannot be undone", () => {
  it("says what clearing expenses loses and needs the typed word", async () => {
    const wipeData = vi.fn(async () => undefined);
    openSettings("Clear data", { seed: { transactions: [makeTransaction()] }, firebase: { wipeData } });
    fireEvent.click(screen.getByRole("button", { name: /Clear all expenses/ }));
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByText(/1 expense is removed/)).toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "Clear all expenses" })).toBeDisabled();
    fireEvent.change(dialog.getByRole("textbox"), { target: { value: "DELETE" } });
    fireEvent.click(dialog.getByRole("button", { name: "Clear all expenses" }));
    await waitFor(() => expect(wipeData).toHaveBeenCalledWith("expenses"));
    expect(await screen.findByText("1 expense cleared.")).toBeInTheDocument();
  });

  it("tells what happened to the categories", async () => {
    const wipeData = vi.fn(async () => undefined);
    openSettings("Clear data", { seed: { transactions: [makeTransaction()], income: [] }, firebase: { wipeData } });
    const go = async (label: string, said: RegExp, type: string, done: RegExp) => {
      fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${label}`) }));
      const dialog = within(screen.getByRole("dialog")); expect(dialog.getByText(said)).toBeInTheDocument();
      fireEvent.change(dialog.getByRole("textbox"), { target: { value: "DELETE" } }); fireEvent.click(dialog.getByRole("button", { name: label }));
      expect(await screen.findByText(done)).toBeInTheDocument(); expect(wipeData).toHaveBeenLastCalledWith(type);
    };
    await go("Delete all expense categories", /1 expense still uses a category and moves to “Misc.”/, "deleteExpenseCategories", /deleted\. 1 expense moved to “Misc.”\./);
    await go("Delete all income categories", /none are left/, "deleteIncomeCategories", /deleted\. None are left\./);
    await go("Go back to the starting expense categories", /the 23 starting categories come back/, "expenseCategories", /^Done\. The 23 starting categories are back\./);
    await go("Go back to the starting income categories", /the 6 starting categories come back/, "incomeCategories", /^Done\. The 6 starting categories are back\.$/);
  });

  it("asks before deleting the account, and shows an error without closing", async () => {
    const deleteAccount = vi.fn(async () => { throw new Error("The server did not answer."); });
    openSettings("Account", { firebase: { deleteAccount } });
    fireEvent.click(screen.getByRole("button", { name: "Delete account" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    expect(deleteAccount).not.toHaveBeenCalled();
    fireEvent.change(within(screen.getByRole("dialog")).getByRole("textbox"), { target: { value: "DELETE" } });
    fireEvent.click(screen.getByRole("button", { name: "Delete for good" }));
    expect(await screen.findByText("The server did not answer.")).toBeInTheDocument();
  });

  it("adds a backup by default and replaces only after the typed word", async () => {
    const wipeData = vi.fn(async () => undefined); const commitImport = vi.fn(async () => ({ imported: 1, skipped: 0, invalid: 0 }));
    openSettings("Backup and restore", { firebase: { wipeData, commitImport } });
    const pick = () => fireEvent.change(screen.getByLabelText("Choose a backup file"), { target: { files: [new File([JSON.stringify({ transactions: [makeTransaction()], income: [], expenseCategories: [], incomeCategories: [] })], "backup.json")] } });
    pick(); fireEvent.click(await screen.findByRole("button", { name: "Restore" }));
    expect(await screen.findByText(/Restored 1 entries/)).toBeInTheDocument(); expect(wipeData).not.toHaveBeenCalled();
    pick(); fireEvent.click(await screen.findByRole("radio", { name: /Replace everything/ })); fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    fireEvent.change(within(screen.getByRole("dialog")).getByRole("textbox"), { target: { value: "REPLACE" } });
    fireEvent.click(screen.getByRole("button", { name: "Replace everything" }));
    await waitFor(() => expect(wipeData).toHaveBeenCalledTimes(4));
  });
});

describe("onboarding", () => {
  const start = (firebase: NonNullable<Options>["firebase"] = {}) => renderWithProviders(<App />, { firebase: { onboardingCompleted: false, onboardingStep: 0, ...firebase } });

  it("takes three steps", async () => {
    const completeOnboarding = vi.fn(async () => undefined);
    start({ completeOnboarding });
    expect(screen.getByText("Step 1 of 3: Currency")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(await screen.findByRole("button", { name: /By hand/ }));
    fireEvent.click(screen.getByRole("button", { name: "Skip for now" }));
    fireEvent.click(await screen.findByRole("button", { name: "Open my budget" }));
    await waitFor(() => expect(completeOnboarding).toHaveBeenCalled());
  });

  it("comes back to the sheet after connecting Google", async () => {
    rememberAfterGoogle({ screen: "google-sheet", action: "read", spreadsheetId: "abc" });
    start({ googleSheetsConnected: true, readSheet: async () => ownSheet() });
    expect(await screen.findByRole("heading", { name: "Check before importing" })).toBeInTheDocument();
  });
});
