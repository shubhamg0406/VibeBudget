import { useState } from "react";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useLocation } from "react-router-dom";
import { BulkAddModal } from "../../src/components/BulkAddModal";
import { Duplicates, useDuplicates } from "../../src/components/entries/Duplicates";
import { forgetPositions } from "../../src/components/entries/EntryList";
import { AddEntry } from "../../src/components/entries/AddEntry";
import { clearStatus, StatusBar } from "../../src/components/entries/StatusBar";
import { TransactionsView } from "../../src/components/TransactionsView";
import { useFirebase } from "../../src/contexts/SupabaseContext";
import * as extraction from "../../src/utils/documentExtraction";
import * as api from "../../src/lib/api";
import { SupabaseProvider } from "../../src/testing/mockSupabase";
import { makeExpenseCategory, makeIncome, makeIncomeCategory, makePreferences, makeTransaction } from "../utils/fixtures";
import { renderWithProviders } from "../utils/renderWithProviders";

// Invented entries.
const spend = (id: string, vendor: string, amount: number, category = "Groceries", more = {}) => makeTransaction({ id, vendor, amount, date: "2026-06-15", category_id: category, category_name: category, notes: "", ...more });
const seed = {
  user: { uid: "u", email: "sam@example.com" }, preferences: makePreferences(), expenseCategories: ["Groceries", "Fun", "Index fund"].map((name) => makeExpenseCategory({ id: name, name })), incomeCategories: [makeIncomeCategory()],
  transactions: [spend("1", "Corner Market", 71.2), spend("2", "Film House", 20, "Fun", { date: "2026-05-03", notes: "Matinee" }), spend("3", "Fund Co", 500, "Index fund"), spend("4", "Corner Market", -12.6)], income: [makeIncome({ date: "2026-06-15" })],
};
/** Add and the status bar, as the menu has them. */
const Menu = () => { const [isAdding, setIsAdding] = useState(false); return <><button onClick={() => setIsAdding(true)}>Add</button><AddEntry isOpen={isAdding} onClose={() => setIsAdding(false)} /></>; };
const Address = () => <output data-testid="address">{useLocation().search}</output>;
const Page = () => { const { transactions, income, expenseCategories, incomeCategories } = useFirebase(); return <><TransactionsView {...{ transactions, income, expenseCategories, incomeCategories }} onRefresh={() => {}} /><Menu /><StatusBar /><Address /></>; };
/** With the sample data store, so that changes really change the list. */
const open = (route = "/transactions", data: object = {}) => { (window as any).__VIBEBUDGET_TEST_STATE__ = { ...seed, ...data }; return renderWithProviders(<SupabaseProvider><Page /></SupabaseProvider>, { route }); };
const row = (name: RegExp) => screen.getByRole("button", { name });
const address = () => screen.getByTestId("address").textContent;

beforeEach(() => { localStorage.clear(); forgetPositions(); clearStatus(); window.innerWidth = 1280; });

describe("the list", () => {
  it("shows days with their spending, and tells income, refunds and investments apart", () => {
    open(); const day = within(screen.getByRole("heading", { name: "Monday, Jun 15" }).closest("section")!);
    expect(day.getByText("$58.60 spent")).toBeInTheDocument(); expect(day.getByText("+$4,500.00")).toHaveClass("text-fintech-success"); expect(day.getByText("+$12.60")).toHaveClass("text-fintech-success");
    expect(day.getByText("$500.00")).toHaveClass("text-[var(--app-invested)]"); expect(day.getByText("Groceries, refund")).toBeInTheDocument();
  });
  it("keeps only the rows on screen on the page, with 10,000 entries", () => {
    open("/transactions", { transactions: Array.from({ length: 10_000 }, (_, index) => spend(String(index), `Shop ${index}`, 5, "Fun", { date: `20${10 + (index % 15)}-03-04` })), income: [] });
    expect(screen.getByText("10,000 entries")).toBeInTheDocument(); expect(document.querySelectorAll("[data-index]").length).toBeLessThan(60);
  });
  it("moves with the arrow keys", async () => {
    const user = userEvent.setup(); open(); const rows = () => [...document.querySelectorAll<HTMLElement>("[data-index]")];
    rows()[0].focus(); await user.keyboard("{ArrowDown}{ArrowDown}"); expect(rows()[2]).toHaveFocus(); await user.keyboard("{End}"); expect(rows().at(-1)).toHaveFocus(); await user.keyboard("{Home}"); expect(rows()[0]).toHaveFocus();
  });
  it("helps to start when there is nothing", () => { open("/transactions", { transactions: [], income: [] }); fireEvent.click(screen.getByRole("button", { name: "Add your first entry" })); expect(screen.getByRole("dialog", { name: "Add an entry" })).toBeInTheDocument(); expect(screen.getByRole("link", { name: "Import a file" })).toHaveAttribute("href", "/settings/import"); });
});

describe("search and filters", () => {
  it("search everything in one field, and put it in the address", async () => {
    open(); fireEvent.change(screen.getByLabelText("Search entries"), { target: { value: "matinee 20" } });
    await waitFor(() => expect(within(screen.getByRole("region", { name: "Shown entries" })).getByText("1 of 5 entries, $20.00")).toBeInTheDocument()); expect(screen.queryByText("Fund Co")).not.toBeInTheDocument();
    await waitFor(() => expect(address()).toBe("?q=matinee+20")); fireEvent.click(screen.getByRole("button", { name: "Show all" })); expect(address()).toBe(""); expect(screen.getByLabelText("Search entries")).toHaveValue(""); expect(await screen.findByText("Fund Co")).toBeInTheDocument();
  });
  it("read and write the address", () => {
    open("/transactions?flow=spent&category=groceries&start=2026-06-01&end=2026-06-30"); expect(screen.getByRole("button", { name: "Spending" })).toHaveAttribute("aria-pressed", "true"); expect(screen.getByLabelText("Category")).toHaveValue("Groceries"); expect(screen.getByRole("button", { name: "Remove June 2026" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Invested" })); expect(address()).toBe("?flow=invested&start=2026-06-01&end=2026-06-30"); expect(row(/Fund Co/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Period"), { target: { value: "" } }); expect(address()).toBe("?flow=invested");
  });
  it("sort and limit by amount under More", () => {
    open(); fireEvent.click(screen.getByRole("button", { name: "More" })); fireEvent.change(screen.getByLabelText("Amount from"), { target: { value: "15" } }); fireEvent.change(screen.getByLabelText("Order"), { target: { value: "smallest" } }); fireEvent.click(screen.getByRole("button", { name: "Show 4 entries" }));
    expect(address()).toBe("?min=15&sort=smallest"); expect(document.querySelector("[data-index='0']")).toHaveTextContent("Film House"); expect(document.querySelector("[data-index='0']")).toHaveTextContent("May 3, 2026"); expect(screen.getByRole("button", { name: "More (2)" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove Smallest first" })); expect(address()).toBe("?min=15"); fireEvent.click(screen.getByRole("button", { name: "Remove From $15" })); expect(address()).toBe(""); expect(screen.getByRole("button", { name: "More" })).toBeInTheDocument();
  });
  it("say in words what no control shows: a shop from a link and chosen dates", () => {
    open("/transactions?shop=corner+market&start=2026-06-10&end=2026-06-20"); expect(screen.getByText("2 of 5 entries, $58.60", { selector: "section p" })).toBeInTheDocument(); expect(screen.getByLabelText("Period")).toHaveDisplayValue("Chosen dates");
    expect(within(screen.getByRole("group", { name: "More filters" })).getAllByRole("button")).toHaveLength(2); fireEvent.click(screen.getByRole("button", { name: "Remove Jun 10 to Jun 20, 2026" })); expect(address()).toBe("?shop=corner+market"); expect(screen.getByLabelText("Category")).toHaveDisplayValue("Category");
  });
  it("say so when nothing matches", async () => { open("/transactions?q=zebra"); expect(screen.getByRole("heading", { name: "Nothing found" })).toBeInTheDocument(); });
});

describe("changes", () => {
  it("open an entry, delete it and bring it back", async () => {
    open(); fireEvent.click(row(/Film House/)); const dialog = within(screen.getByRole("dialog", { name: "Edit expense" })); expect(dialog.getByLabelText("Notes")).toHaveValue("Matinee"); fireEvent.click(dialog.getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("Deleted Film House.")).toBeInTheDocument(); expect(screen.queryByRole("dialog")).not.toBeInTheDocument(); expect(screen.getByText("4 entries")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Undo" })); expect(await screen.findByText("Film House is back.")).toBeInTheDocument(); expect(row(/Film House/)).toBeInTheDocument();
  });
  it("keep Undo after going to another page, and take it with the keyboard", async () => {
    const Pages = () => { const [isHere, setIsHere] = useState(true); return <><button onClick={() => setIsHere(!isHere)}>Switch page</button>{isHere && <Page />}</>; };
    (window as any).__VIBEBUDGET_TEST_STATE__ = seed; renderWithProviders(<SupabaseProvider><Pages /></SupabaseProvider>, { route: "/transactions" });
    fireEvent.click(row(/Film House/)); fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" })); await screen.findByText("Deleted Film House."); await waitFor(() => expect(screen.getByRole("button", { name: "Undo" })).toHaveFocus());
    fireEvent.click(screen.getByText("Switch page")); expect(screen.queryByText("Deleted Film House.")).not.toBeInTheDocument(); fireEvent.click(screen.getByText("Switch page")); expect(screen.getByRole("button", { name: "Undo" })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "z", metaKey: true }); expect(await screen.findByText("Film House is back.")).toBeInTheDocument(); expect(row(/Film House/)).toBeInTheDocument();
  });
  it("select a range, change the category of all, and undo it", async () => {
    open("/transactions?flow=spent"); fireEvent.click(screen.getByRole("button", { name: "Select" })); const boxes = screen.getAllByRole("checkbox"); fireEvent.click(boxes[0]); fireEvent.click(boxes[2], { shiftKey: true });
    const bar = within(screen.getByRole("region", { name: "Selected entries" })); expect(bar.getByText("3 entries selected")).toBeInTheDocument(); fireEvent.change(bar.getByLabelText("Change category"), { target: { value: "Fun" } });
    expect(await screen.findByText("3 entries moved to Fun.")).toBeInTheDocument(); const list = within(screen.getByRole("group", { name: "Entries" })); expect(list.queryByText("Groceries", { selector: "span" })).not.toBeInTheDocument(); fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByText("The categories are back as they were.")).toBeInTheDocument(); expect(within(screen.getByRole("group", { name: "Entries" })).getByText("Groceries", { selector: "span" })).toBeInTheDocument();
  });
  it("delete everything that is shown, and nothing else", async () => {
    open("/transactions?category=Groceries"); fireEvent.click(screen.getByRole("button", { name: "Select" })); fireEvent.click(screen.getByRole("button", { name: "Select all 2" })); fireEvent.click(within(screen.getByRole("region", { name: "Selected entries" })).getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("Deleted 2 entries.")).toBeInTheDocument(); expect(screen.getByText("0 of 3 entries", { selector: "section p" })).toBeInTheDocument();
  });
  it("do not mix expenses and income in one category", () => { open(); fireEvent.click(screen.getByRole("button", { name: "Select" })); fireEvent.click(screen.getByRole("button", { name: /^Select all/ })); expect(screen.queryByLabelText("Change category")).not.toBeInTheDocument(); expect(screen.getByText(/only expenses or only income/)).toBeInTheDocument(); });
  it("offer to show a new entry that the filter hides", async () => {
    open("/transactions?category=Groceries"); fireEvent.click(screen.getByRole("button", { name: "Add" })); fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "9" } }); fireEvent.change(screen.getByLabelText("Shop"), { target: { value: "Film House" } }); fireEvent.click(screen.getByRole("button", { name: "Save" }));
    const status = within((await screen.findByText("Added Film House, $9.00.")).parentElement!); fireEvent.click(status.getByRole("button", { name: "Show all" })); expect(address()).toBe(""); expect(screen.getAllByText("Film House")).toHaveLength(2);
  });
});

describe("quiet extras", () => {
  it("mention duplicates only when there are some, and delete the extra ones", async () => {
    const first = open(); await new Promise((done) => setTimeout(done, 350)); expect(screen.queryByText(/like a duplicate/)).not.toBeInTheDocument(); first.unmount();
    open("/transactions", { transactions: [...seed.transactions, spend("5", "Film House", 20, "Fun", { date: "2026-05-03", notes: "Matinee" })] });
    expect(await screen.findByText(/1 entry looks like a duplicate/)).toBeInTheDocument(); fireEvent.click(screen.getByRole("button", { name: "Review" })); fireEvent.click(screen.getByRole("button", { name: "Delete 1 extra" }));
    expect(await screen.findByText("Deleted Film House.")).toBeInTheDocument(); expect(screen.getAllByText("Film House")).toHaveLength(1);
  });
  it("keep the first of each duplicate, delete the others, and leave alone what is unticked", async () => {
    const copy = (id: string, vendor: string) => spend(id, vendor, 9, "Fun"); const remove = vi.fn(async () => {});
    const list = [copy("a1", "Paper Moon"), copy("b1", "Bean Bar"), copy("a2", "Paper Moon"), copy("b2", "Bean Bar"), copy("a3", "Paper Moon"), copy("c1", "Old Mill"), { ...copy("c2", "Old Mill"), notes: "Another one" }];
    const Panel = () => { const groups = useDuplicates(list); return groups.length ? <Duplicates groups={groups} baseCurrency="CAD" onClose={() => {}} onDelete={remove} /> : null; };
    renderWithProviders(<Panel />); expect(await screen.findByRole("button", { name: "Delete 3 extra" })).toBeInTheDocument(); expect(screen.queryByText("Old Mill")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Delete 3 extra" })); await waitFor(() => expect(remove).toHaveBeenLastCalledWith(["a2", "a3", "b2"]));
    fireEvent.click(await screen.findByRole("checkbox", { name: /Paper Moon/ })); fireEvent.click(screen.getByRole("button", { name: "Delete 1 extra" })); await waitFor(() => expect(remove).toHaveBeenLastCalledWith(["b2"]));
    fireEvent.click(await screen.findByRole("checkbox", { name: /Bean Bar/ })); expect(screen.getByRole("button", { name: "Delete 0 extra" })).toBeDisabled();
  });
  it("say so when duplicates could not be deleted", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {}); const twin = (id: string) => spend(id, "Paper Moon", 9, "Fun");
    renderWithProviders(<Duplicates groups={[[twin("a1"), twin("a2")]]} baseCurrency="CAD" onClose={() => {}} onDelete={async () => { throw new Error("offline"); }} />);
    fireEvent.click(screen.getByRole("button", { name: "Delete 1 extra" })); expect(await screen.findByRole("alert")).toHaveTextContent("Not deleted.");
  });
  it("sum up what is listed beside the list on a wide screen, and filter with one tap", async () => {
    open(); const summary = await screen.findByRole("complementary", { name: "Summary of the list" });
    const spent = () => within(summary).getByRole("button", { name: /^Spent/ }); const before = spent().textContent;
    expect(within(summary).getByText("Left over")).toBeInTheDocument();
    fireEvent.click(spent()); await waitFor(() => expect(spent()).toHaveAttribute("aria-pressed", "true"));
    expect(spent().textContent).toBe(before); expect(within(summary).queryByRole("button", { name: /^Income/ })).not.toBeInTheDocument(); expect(within(summary).queryByText("Left over")).not.toBeInTheDocument();
    fireEvent.click(within(summary).getByRole("button", { name: /^Groceries/ })); expect(await within(summary).findByRole("heading", { name: "Shops" })).toBeInTheDocument();
    fireEvent.click(within(summary).getByRole("button", { name: "All categories" })); expect(await within(summary).findByRole("heading", { name: "Most spent on" })).toBeInTheDocument();
    fireEvent.click(spent()); await waitFor(() => expect(spent()).toHaveAttribute("aria-pressed", "false"));
  });
  it("leave the summary out on a phone", async () => {
    window.innerWidth = 390; open(); expect(await screen.findByRole("region", { name: "Totals" })).toBeInTheDocument(); expect(screen.queryByRole("complementary", { name: "Summary of the list" })).not.toBeInTheDocument();
  });
  it("list repeating entries, to pause or stop", async () => {
    open("/transactions", { recurringRules: [{ id: "r", uid: "u", type: "expense", amount: 65, vendor: "Phone bill", day_of_month: 18, frequency: "monthly", start_date: "2026-01-18", last_generated_month: "2026-06", is_active: true, created_at: "", updated_at: "" }] });
    fireEvent.click(screen.getByRole("button", { name: "Repeating (1)" })); fireEvent.click(screen.getByRole("button", { name: "Pause Phone bill" })); expect(await screen.findByText("Paused")).toBeInTheDocument(); fireEvent.click(screen.getByRole("button", { name: "Resume Phone bill" })); expect(await screen.findByText(/Day 18 of every month/)).toBeInTheDocument();
  });
});

describe("scanning a receipt", () => {
  const candidate = (merchant: string, amount: number, date = "2026-06-20") => ({ date, merchant, amount, category: "Groceries", notes: "", confidence: 1, warnings: [], source_file: "receipt.jpg", pre_tax_amount: amount, tax_amount: 0, receipt_subtotal: 15, receipt_tax_total: 0 });
  const scan = async (props = {}, firebase = {}, candidates = [candidate("Green Grocer", 10), candidate("Bean Bar", 5, "2026-06-21")]) => {
    vi.spyOn(extraction, "extractTransactionsFromFiles").mockResolvedValue({ candidates, errors: [], summary: { filesProcessed: 1, filesFailed: 0, totalCandidates: candidates.length } });
    renderWithProviders(<BulkAddModal expenseCategories={seed.expenseCategories} incomeCategories={seed.incomeCategories} onClose={vi.fn()} onRefresh={vi.fn()} {...props} />, { seed: seed as any, firebase });
  };
  const choose = async () => { fireEvent.change(document.querySelector("input[type=file]")!, { target: { files: [new File(["x"], "receipt.jpg", { type: "image/jpeg" })] } }); fireEvent.click(screen.getByRole("button", { name: "Read 1 file" })); await screen.findByText("Green Grocer"); };
  it("adds the ticked lines, each with its own date and corrected amount", async () => {
    const post = vi.spyOn(api, "apiJson").mockResolvedValue({ imported: 2 } as any); const onRefresh = vi.fn(); await scan({ onRefresh }); await choose();
    expect(screen.getByText(/The receipt says \$15.00, the same/)).toBeInTheDocument(); fireEvent.change(screen.getAllByLabelText("Tax %")[0], { target: { value: "5" } }); fireEvent.click(screen.getByRole("button", { name: "Add 2 entries" })); await waitFor(() => expect(onRefresh).toHaveBeenCalled());
    expect(post).toHaveBeenCalledWith("/api/import/commit-ocr", { body: { mode: "individual", rows: [expect.objectContaining({ merchant: "Green Grocer", amount: 10.5, date: "2026-06-20" }), expect.objectContaining({ merchant: "Bean Bar", amount: 5, date: "2026-06-21" })] } });
  });
  it("adds income too", async () => { const addIncome = vi.fn(async () => {}); await scan({}, { addIncome }); fireEvent.change(screen.getByLabelText("Add as"), { target: { value: "income" } }); await choose(); fireEvent.click(screen.getByRole("button", { name: "Add 2 entries" })); await waitFor(() => expect(addIncome).toHaveBeenCalledTimes(2)); });
  it("asks before it throws lines away", async () => { const onClose = vi.fn(); await scan({ onClose }); await choose(); fireEvent.click(screen.getByRole("button", { name: "Close" })); expect(onClose).not.toHaveBeenCalled(); fireEvent.click(within(screen.getByRole("group", { name: "Close without adding" })).getByRole("button", { name: "Close" })); expect(onClose).toHaveBeenCalled(); });
});
