import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AddEntry } from "../../src/components/entries/AddEntry";
import { StatusBar } from "../../src/components/entries/StatusBar";
import { TransactionEntry } from "../../src/components/TransactionEntry";
import { formatDate } from "../../src/utils/dateUtils";
import { addMonthsToKey } from "../../src/utils/recurring";
import { makeExpenseCategory, makeIncome, makeIncomeCategory, makePreferences, makeTransaction } from "../utils/fixtures";
import { renderWithProviders } from "../utils/renderWithProviders";

// Invented entries.
const today = formatDate(new Date());
const seed = {
  expenseCategories: [makeExpenseCategory(), makeExpenseCategory({ id: "expense-fun", name: "Fun" })], incomeCategories: [makeIncomeCategory()], preferences: makePreferences(),
  transactions: [makeTransaction({ id: "a", vendor: "Corner Market", date: today }), makeTransaction({ id: "b", vendor: "Corner Market", date: today }), makeTransaction({ id: "c", vendor: "Film House", category_name: "Fun", category_id: "expense-fun", date: "2026-01-02" })],
  income: [makeIncome()],
};
const show = (firebase = {}, props: Partial<React.ComponentProps<typeof TransactionEntry>> = {}, data: any = seed) => renderWithProviders(<TransactionEntry onSaved={vi.fn()} {...props} />, { firebase, seed: data });
const type = (label: RegExp | string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save" }));
const more = () => fireEvent.click(screen.getByRole("button", { name: /^More/ }));

beforeEach(() => localStorage.clear());

describe("adding an entry", () => {
  it("takes an amount, one tap on a shop, and Save", async () => {
    const addTransaction = vi.fn(async () => {}); const user = userEvent.setup();
    renderWithProviders(<><AddEntry isOpen onClose={() => {}} /><StatusBar /></>, { firebase: { addTransaction }, seed });
    expect(screen.getByLabelText("Amount")).toHaveFocus();
    await user.keyboard("71.20"); await user.click(screen.getByRole("button", { name: "Corner Market" })); await user.click(screen.getByRole("button", { name: "Save" }));
    expect(addTransaction).toHaveBeenCalledExactlyOnceWith({ date: today, vendor: "Corner Market", amount: 71.2, currency: "CAD", category_id: "expense-groceries", category_name: "Groceries", notes: "" });
    expect(await screen.findByText("Added Corner Market, $71.20.")).toBeInTheDocument();
    expect(localStorage).toHaveLength(0);
  });

  it("suggests the category of the shop, but never over a choice", () => {
    show(); type("Shop", "film house"); expect(screen.getByLabelText("Category")).toHaveValue("Fun");
    type("Category", "Groceries"); type("Shop", "Film House 2"); type("Shop", "Film House"); expect(screen.getByLabelText("Category")).toHaveValue("Groceries");
  });

  it("offers earlier shops while typing, by keyboard too", async () => {
    const user = userEvent.setup(); show();
    await user.type(screen.getByLabelText("Shop"), "hou"); expect(screen.getAllByRole("option", { name: /Film House/ })).toHaveLength(1);
    await user.keyboard("{ArrowDown}{Enter}"); expect(screen.getByLabelText("Shop")).toHaveValue("Film House"); expect(screen.getByLabelText("Category")).toHaveValue("Fun");
  });

  it("adds income", async () => {
    const addIncome = vi.fn(async () => {}); show({ addIncome });
    fireEvent.click(screen.getByRole("button", { name: "Income" })); type("Amount", "800"); type("From", "Side job"); type("Category", "Salary"); save();
    await waitFor(() => expect(addIncome).toHaveBeenCalledWith(expect.objectContaining({ source: "Side job", amount: 800, category_id: "income-salary", category: "Salary" })));
  });

  it("knows sums, refunds, other currencies and monthly repeats", async () => {
    const addTransaction = vi.fn(async () => {}); const createRecurringRule = vi.fn(async () => "rule"); show({ addTransaction, createRecurringRule });
    type("Amount", "=100+20"); expect(screen.getByText("= $120.00")).toBeInTheDocument(); type("Shop", "Corner Market"); more();
    type("Currency", "USD"); type("Notes", "Returned"); fireEvent.click(screen.getByLabelText(/This is a refund/)); fireEvent.click(screen.getByLabelText(/Repeat monthly/)); type("On day", "15"); save();
    await waitFor(() => expect(createRecurringRule).toHaveBeenCalledWith(expect.objectContaining({ type: "expense", vendor: "Corner Market", amount: -120, day_of_month: 15, start_date: today, last_generated_month: today.slice(0, 7) })));
    expect(addTransaction).toHaveBeenCalledWith(expect.objectContaining({ amount: -120, currency: "USD", notes: "Returned" }));
  });

  it("says what is missing and goes there", () => {
    const addTransaction = vi.fn(async () => {}); show({ addTransaction });
    save(); expect(screen.getByRole("alert")).toHaveTextContent("Type the amount."); expect(screen.getByLabelText("Amount")).toHaveFocus();
    type("Amount", "12..5"); save(); expect(screen.getByRole("alert")).toHaveTextContent("cannot be read");
    type("Amount", "5"); save(); expect(screen.getByLabelText("Shop")).toHaveFocus(); type("Shop", "New Place"); save(); expect(screen.getByRole("alert")).toHaveTextContent("Choose a category."); expect(addTransaction).not.toHaveBeenCalled();
  });

  it("works without any category", async () => {
    const addTransaction = vi.fn(async () => {}); show({ addTransaction }, {}, { expenseCategories: [], incomeCategories: [], transactions: [], income: [] });
    type("Amount", "5"); type("Shop", "Someone"); save();
    await waitFor(() => expect(addTransaction).toHaveBeenLastCalledWith(expect.objectContaining({ category_id: "", category_name: "Misc." })));
  });
});

describe("what was typed", () => {
  it("is there again after closing, for the same person only, until it is thrown away", () => {
    const first = show(); type("Amount", "42"); type("Shop", "Film House"); first.unmount();
    const other = show({}, {}, { ...seed, user: { uid: "someone-else" } }); expect(screen.getByLabelText("Amount")).toHaveValue(""); other.unmount();
    show(); expect(screen.getByLabelText("Amount")).toHaveValue("42"); expect(screen.getByLabelText("Category")).toHaveValue("Fun");
    fireEvent.click(screen.getByRole("button", { name: "Start over" })); expect(screen.getByLabelText("Amount")).toHaveValue(""); expect(localStorage).toHaveLength(0);
  });
  it("stays when switching between expense and income", () => {
    show(); type("Amount", "42"); type("Category", "Fun"); fireEvent.click(screen.getByRole("button", { name: "Income" })); fireEvent.click(screen.getByRole("button", { name: "Expense" }));
    expect(screen.getByLabelText("Amount")).toHaveValue("42"); expect(screen.getByLabelText("Category")).toHaveValue("Fun");
  });
  it("stays when saving fails, and is saved once by the next try", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const addTransaction = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(undefined); const createRecurringRule = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue("rule"); const onSaved = vi.fn();
    show({ addTransaction, createRecurringRule }, { onSaved }); type("Amount", "42"); type("Shop", "Film House"); more(); fireEvent.click(screen.getByLabelText(/Repeat monthly/));
    save(); expect(await screen.findByText(/^Not saved/)).toBeInTheDocument(); expect(screen.getByLabelText("Amount")).toHaveValue("42");
    save(); expect(await screen.findByText(/monthly repeat is not/)).toBeInTheDocument();
    save(); await waitFor(() => expect(onSaved).toHaveBeenCalledOnce()); expect(addTransaction).toHaveBeenCalledTimes(2); expect(createRecurringRule).toHaveBeenCalledTimes(2);
  });
});

describe("changing an entry", () => {
  const entry = { type: "expense" as const, raw: makeTransaction({ id: "txn-1", date: "2026-04-05", vendor: "Coffee", amount: -8, category_name: "Old name", category_id: "gone", notes: "" }) };
  it("keeps what was not touched, a refund and a category that is gone included", async () => {
    const updateTransaction = vi.fn(async () => {}); show({ updateTransaction }, { entry });
    expect(screen.getByLabelText("Amount")).toHaveValue("8"); type("Shop", "Coffee Bar"); save();
    await waitFor(() => expect(updateTransaction).toHaveBeenCalledWith("txn-1", { date: "2026-04-05", vendor: "Coffee Bar", amount: -8, currency: "CAD", category_id: "gone", category_name: "Old name", notes: "" }));
  });
  it("can make it repeat without filling in past months", async () => {
    const createRecurringRule = vi.fn(async () => "rule"); show({ createRecurringRule }, { entry }); fireEvent.click(screen.getByLabelText(/Repeat monthly/)); type("On day", "12"); save();
    await waitFor(() => expect(createRecurringRule).toHaveBeenCalledWith(expect.objectContaining({ start_date: today, day_of_month: 12, last_generated_month: addMonthsToKey(today.slice(0, 7), -1) })));
  });
  it("asks about the repeat before deleting a repeating entry", async () => {
    const onDelete = vi.fn(async () => {}); show({}, { onDelete, entry: { type: "expense", raw: { ...entry.raw, is_recurring_instance: true, recurring_rule_id: "rule" } } });
    fireEvent.click(screen.getByRole("button", { name: "Delete" })); expect(onDelete).not.toHaveBeenCalled(); fireEvent.click(screen.getByRole("button", { name: "Delete it and stop repeating" })); await waitFor(() => expect(onDelete).toHaveBeenCalledWith(true));
  });
});
