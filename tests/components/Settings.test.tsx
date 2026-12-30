import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "../../src/App";
import { screenFromSlug } from "../../src/components/settings/screens";
import { SheetAccessError } from "../../src/sheets/load";
import { rememberAfterGoogle } from "../../src/utils/afterGoogle";
import { makeTransaction } from "../utils/fixtures";
import { renderWithProviders } from "../utils/renderWithProviders";
import { ownersLayout } from "../utils/sheetFixtures";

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
    expect(screen.getByText("Advanced").closest("details")).not.toHaveAttribute("open");
  });

  it.each([["Categories and targets", "Categories and targets"], ["Currency", "Currency"], ["Google Sheet", "Google Sheet"], ["Bank", "Bank"], ["Import a file", "Import a file"], ["Export", "Export"], ["Backup and restore", "Backup and restore"], ["Delete account", "Delete account"], ["AI assistant", "AI assistant"], ["Clear data", "Clear data"]])("opens %s and goes back", (row, heading) => {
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
    const readSheet = vi.fn(async () => ownersLayout());
    openSettings("Google Sheet", { firebase: { readSheet, importSheet, googleSheetsConnected: false } });
    fireEvent.change(screen.getByLabelText("Paste the link to your sheet"), { target: { value: LINK } });
    fireEvent.click(screen.getByRole("button", { name: "Read my sheet" }));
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
    const readSheet = vi.fn(async (_id: string, access: string) => { if (access === "link") throw new SheetAccessError("This sheet can't be read with the link alone."); return ownersLayout(); });
    const connectGoogleSheets = vi.fn(async () => { throw new Error("Redirecting to Google to authorize Drive access."); });
    const first = openSettings("Google Sheet", { firebase: { readSheet, connectGoogleSheets, googleSheetsConnected: false } });
    fireEvent.change(screen.getByLabelText("Paste the link to your sheet"), { target: { value: LINK } });
    fireEvent.click(screen.getByRole("button", { name: "Read my sheet" }));
    expect(await screen.findByText(/can't be read with the link alone/)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Connect Google" })[0]);
    await waitFor(() => expect(connectGoogleSheets).toHaveBeenCalled());
    first.unmount();
    renderWithProviders(<App />, { firebase: { readSheet, googleSheetsConnected: true } });
    expect(await screen.findByRole("heading", { name: "Check before importing" })).toBeInTheDocument();
    expect(readSheet).toHaveBeenLastCalledWith("1AbCdEfGhIjKlMnOpQrStUvWxYz012345", "google");
  });

  it("refuses something that is not a sheet link", async () => {
    openSettings("Google Sheet");
    fireEvent.change(screen.getByLabelText("Paste the link to your sheet"), { target: { value: "https://example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Read my sheet" }));
    expect(await screen.findByText(/not a Google Sheets link/)).toBeInTheDocument();
  });

  it("keeps the review open when the import fails", async () => {
    openSettings("Google Sheet", { firebase: { readSheet: async () => ownersLayout(), importSheet: async () => { throw new Error("Nothing was imported. Check your connection."); } } });
    fireEvent.change(screen.getByLabelText("Paste the link to your sheet"), { target: { value: LINK } });
    fireEvent.click(screen.getByRole("button", { name: "Read my sheet" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Import/ }));
    expect(await screen.findByText(/Nothing was imported/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Import/ })).toBeEnabled();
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
    expect(dialog.getByText(/All 1 expenses are removed/)).toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "Clear all expenses" })).toBeDisabled();
    fireEvent.change(dialog.getByRole("textbox"), { target: { value: "DELETE" } });
    fireEvent.click(dialog.getByRole("button", { name: "Clear all expenses" }));
    await waitFor(() => expect(wipeData).toHaveBeenCalledWith("expenses"));
  });

  it("asks before deleting the account, and shows an error without closing", async () => {
    const deleteAccount = vi.fn(async () => { throw new Error("The server did not answer."); });
    openSettings("Delete account", { firebase: { deleteAccount } });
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
    start({ googleSheetsConnected: true, readSheet: async () => ownersLayout() });
    expect(await screen.findByRole("heading", { name: "Check before importing" })).toBeInTheDocument();
  });
});
