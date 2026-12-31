import React from "react";
import { MemoryRouter } from "react-router-dom";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../../src/App";
import { CurrencySettings } from "../../src/components/CurrencySettings";
import { Bills } from "../../src/components/Bills";
import { Home } from "../../src/components/Home";
import { Reports } from "../../src/components/Reports";
import { MoneySetAside } from "../../src/components/MoneySetAside";
import { SupabaseProvider } from "../../src/testing/mockSupabase";
import { billSeed } from "../utils/bills";
import { insurance, laptop, trip } from "../utils/costs";
import { renderWithProviders } from "../utils/renderWithProviders";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 11, 18, 12)); });
afterEach(() => { vi.useRealTimers(); delete (window as any).__VIBEBUDGET_TEST_STATE__; });
/** Without a spy, saving really changes the page. */
const show = (page: React.ReactElement, preferences: object = {}, spy?: ReturnType<typeof vi.fn>, change: (seed: any) => void = () => {}, route?: string) => { const seed = billSeed({ preferences }) as any; change(seed); if (spy) { renderWithProviders(page, { seed, route, firebase: { updatePreferences: spy } as any }); return; } (window as any).__VIBEBUDGET_TEST_STATE__ = seed; render(<MemoryRouter><SupabaseProvider>{page}</SupabaseProvider></MemoryRouter>); };
const text = () => document.body.textContent!.replace(/\u00a0/g, " ");

describe("Yearly costs", () => {
  it("counts nothing before it is chosen, then says what is set aside and that it is a plan", async () => {
    show(<MoneySetAside />); expect(text()).not.toContain("This is a plan"); expect(text()).toContain("$380 a month until Mar 3");
    fireEvent.click(screen.getByRole("button", { name: "Set aside for Northline Insurance" }));
    await waitFor(() => expect(text()).toContain("Set aside $380 a month, $380 of $1,140 so far, due Mar 3."));
    expect(text()).toContain("This is a plan. The money is still in your account, and it does not count as spent."); expect(screen.queryByRole("button", { name: "Set aside for Northline Insurance" })).toBeNull();
    // Turned off, and back.
    fireEvent.click(screen.getByRole("button", { name: /Northline Insurance/ })); fireEvent.click(screen.getByRole("button", { name: "Turn off" }));
    await waitFor(() => expect(text()).toContain("Turned off in December.")); fireEvent.click(screen.getByRole("button", { name: "Undo: Northline Insurance" }));
    await waitFor(() => expect(text()).toContain("$380 of $1,140 so far"));
  });

  it("adds a cost by hand, and says what it means before saving", async () => {
    const save = vi.fn(async () => {}); show(<MoneySetAside />, {}, save);
    fireEvent.click(screen.getByRole("button", { name: "Add a cost" })); const dialog = within(screen.getByRole("dialog"));
    fireEvent.click(dialog.getByRole("button", { name: "Set aside for this" })); expect(dialog.getByRole("alert").textContent).toBe("Give it a name.");
    fireEvent.change(dialog.getByLabelText("Name"), { target: { value: "Gifts" } }); fireEvent.change(dialog.getByLabelText("Amount"), { target: { value: "1,200" } }); fireEvent.change(dialog.getByLabelText("Next due"), { target: { value: "2027-12-20" } });
    fireEvent.change(dialog.getByLabelText("Category"), { target: { value: "Entertainment" } }); fireEvent.click(dialog.getByLabelText(/Several purchases/));
    expect(dialog.getByRole("status").textContent).toContain("$100.00 a month"); fireEvent.click(dialog.getByRole("button", { name: "Set aside for this" }));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect((save.mock.calls[0] as any)[0].setAside[0]).toMatchObject({ name: "Gifts", amount: 1200, due: "2027-12-20", every: 12, kind: "purchases", category: "Entertainment", categoryId: "Entertainment", start: "2026-12", saved: 0 });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("changes the plan from this month on, and keeps another cost as it is", async () => {
    const save = vi.fn(async () => {}); show(<MoneySetAside />, { setAside: [insurance({ start: "2026-10" }), trip()] }, save);
    fireEvent.click(screen.getByRole("button", { name: /Northline Insurance/ })); fireEvent.click(screen.getByRole("button", { name: "Change" }));
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "1300" } }); fireEvent.change(screen.getByLabelText("Next due"), { target: { value: "2027-04-03" } }); fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(save).toHaveBeenCalled()); const { setAside } = (save.mock.calls[0] as any)[0];
    expect(setAside[0]).toEqual(trip()); expect(setAside[1]).toMatchObject({ amount: 1140, changes: [{ from: "2026-12", amount: 1300, every: 12, move: ["2027-03-03", "2027-04-03"] }] });
  });

  it("takes an earlier purchase, and gives it back", async () => {
    show(<MoneySetAside />, { setAside: [trip({ category: "Health", start: "2026-08", due: "2027-02-10", amount: 700 })] });
    fireEvent.click(screen.getByRole("button", { name: /Summer trip/ })); fireEvent.click(screen.getByRole("button", { name: "Paid with another purchase" }));
    fireEvent.click(screen.getByRole("button", { name: /Paid from this: City Gym on Sep/ })); await waitFor(() => expect(text()).toContain("Paid $45 at City Gym on Sep 5"));
    fireEvent.click(screen.getByRole("button", { name: /Not from this: City Gym/ })); await waitFor(() => expect(text()).not.toContain("Paid $45 at City Gym"));
  });

  it("gives the money back for a bill that does not come this time, with a way back", async () => {
    show(<MoneySetAside />, { setAside: [insurance({ start: "2026-09", due: "2026-12-02" })] });
    fireEvent.click(screen.getByRole("button", { name: /Northline Insurance/ })); fireEvent.click(screen.getByRole("button", { name: "Not this time" }));
    await waitFor(() => expect(text()).toContain("due Dec 2, 2027")); fireEvent.click(screen.getByRole("button", { name: /Undo/ })); await waitFor(() => expect(text()).toContain("$1,140 of $1,140 set aside, due Dec 2."));
  });

  it("says the same amount came back here and on Home, without the money from before", async () => {
    const plan = { setAside: [insurance({ saved: 900, start: "2026-09", due: "2026-12-10", off: "2026-12" })] };
    show(<><MoneySetAside /><Home /></>, plan); expect(text()).toContain("$240 went back to what you can spend. The $900 you already had is not added there."); expect(text()).toContain("$240 came back from Northline Insurance: turned off.");
  });

  it("says when it was not saved", async () => {
    show(<MoneySetAside />, {}, vi.fn(async () => { throw new Error("offline"); })); fireEvent.click(screen.getByRole("button", { name: "Set aside for Northline Insurance" }));
    expect((await screen.findByRole("alert")).textContent).toBe("That was not saved. Please try again.");
  });
});

describe("Goals", () => {
  const open = (name: RegExp) => fireEvent.click(screen.getByRole("button", { name }));
  it("adds one by a month or with a fixed amount, and says what that means", async () => {
    show(<MoneySetAside />); fireEvent.click(screen.getByRole("button", { name: "Add a goal" })); const dialog = within(screen.getByRole("dialog"));
    fireEvent.change(dialog.getByLabelText("Name"), { target: { value: "Emergency fund" } }); fireEvent.change(dialog.getByLabelText("Amount"), { target: { value: "2,400" } }); fireEvent.change(dialog.getByLabelText("Already saved"), { target: { value: "600" } });
    fireEvent.change(dialog.getByLabelText("By which month"), { target: { value: "2027-08" } }); expect(dialog.getByRole("status").textContent).toBe("That is $200.00 a month until August 2027.");
    fireEvent.click(dialog.getByLabelText("With an amount each month")); fireEvent.change(dialog.getByLabelText("Amount each month"), { target: { value: "300" } }); expect(dialog.getByRole("status").textContent).toBe("You get there in May 2027.");
    fireEvent.click(dialog.getByRole("button", { name: "Add goal" })); await waitFor(() => expect(text()).toContain("Set aside $300 a month, $900 of $2,400, you get there in May 2027."));
  });
  it("skips a month, takes another amount, and goes back to the plan", async () => {
    show(<MoneySetAside />, { setAside: [laptop()] }); expect(text()).toContain("Set aside $200 a month, $200 of $2,400, by November 2027."); open(/New laptop/); fireEvent.click(screen.getByRole("button", { name: "Skip this month" }));
    await waitFor(() => expect(text()).toContain("Skipped this month, $0 of $2,400, by November 2027. From next month $218 a month.")); fireEvent.click(screen.getByRole("button", { name: "Back to the plan this month" })); await waitFor(() => expect(text()).toContain("Set aside $200 a month"));
    fireEvent.click(screen.getByRole("button", { name: "Different amount this month" })); fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "3000" } }); fireEvent.click(screen.getByRole("button", { name: "Save" })); expect(screen.getByRole("alert").textContent).toBe("Enter an amount up to $2,400.00.");
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "100" } }); fireEvent.click(screen.getByRole("button", { name: "Save" })); await waitFor(() => expect(text()).toContain("$100 this month, $100 of $2,400"));
  });
  it("takes money out, and is used for a purchase, both with a way back", async () => {
    show(<MoneySetAside />, { setAside: [laptop({ start: "2026-08", due: "2026-12-01", amount: 1000 })] }); expect(text()).toContain("Reached. $1,000 of $1,000, and nothing more is set aside."); open(/New laptop/);
    fireEvent.click(screen.getByRole("button", { name: "Take money out" })); fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "300" } }); fireEvent.click(screen.getByRole("button", { name: "Save" })); await waitFor(() => expect(text()).toContain("$700 of $1,000"));
    fireEvent.click(screen.getByRole("button", { name: "Undo taking money out" })); await waitFor(() => expect(text()).toContain("Reached."));
    fireEvent.click(screen.getByRole("button", { name: "Mark as used" })); fireEvent.click(screen.getAllByRole("button", { name: /This one: Warehouse Club/ })[0]); await waitFor(() => expect(text()).toContain("Used in December."));
    fireEvent.click(screen.getByRole("button", { name: "Undo: New laptop" })); await waitFor(() => expect(text()).toContain("Reached."));
  });
  it("is announced once on Home, which keeps one line for everything", async () => {
    show(<Home />, { setAside: [laptop({ saved: 2400 }), insurance(), laptop({ id: "b", name: "Bike" })] }); expect(text()).toContain("You reached your goal: New laptop"); expect(screen.getAllByRole("link", { name: /set aside this month/ })).toHaveLength(1); expect(text()).toContain("$580 set aside this month");
    fireEvent.click(screen.getByRole("button", { name: "Got it: You reached your goal: New laptop" })); await waitFor(() => expect(text()).not.toContain("You reached your goal"));
  });
  it("keeps the old address, and never takes investments for a goal", () => {
    show(<App />, {}, vi.fn(), (seed) => { seed.preferences.categoryKinds = { health: { kind: "invested", by: "app" } }; }, "/reports/yearly-costs"); expect(screen.getByRole("heading", { name: "Money set aside" })).toBeTruthy(); expect(text()).toContain("Save for something");
  });
});

describe("Changing the main currency", () => {
  const change = (preferences: object) => { const save = vi.fn(async () => {}); show(<CurrencySettings />, { setAside: [insurance()], ...preferences }, save); fireEvent.change(screen.getAllByRole("combobox")[0], { target: { value: "USD" } }); fireEvent.click(screen.getByRole("button", { name: /^(Change|Save)/ })); fireEvent.click(screen.getByRole("button", { name: "Confirm Change" })); return save; };
  it("converts the plans with it", async () => { const save = change({ exchangeRates: [{ currency: "USD", rateToBase: 1.25, mode: "fixed" }] }); await waitFor(() => expect(save).toHaveBeenCalled()); expect((save.mock.calls[0] as any)[0]).toMatchObject({ baseCurrency: "USD", setAside: [{ id: "ins", amount: 912 }] }); });
  it("changes nothing without a rate", async () => { const save = change({}); await waitFor(() => expect(text()).toContain("The main currency was not changed.")); expect(save).not.toHaveBeenCalled(); });
});

describe("Set aside on the other pages", () => {
  const plan = { setAside: [insurance()] };
  it("is one line on Home that opens the list, and lowers what is left to spend", () => {
    show(<Home />, plan); expect(screen.getByRole("link", { name: "$380 set aside this month" }).getAttribute("href")).toBe("/reports/set-aside"); expect(text()).not.toContain("Not taken off");
  });
  it("says it changed no number when Home leads with the spending", () => {
    show(<Home />, plan, undefined, (seed) => { seed.expenseCategories.forEach((item: any) => { if (item.name !== "Phone") item.target_amount = 0; }); });
    expect(text()).toContain("Spent so far"); expect(text()).toContain("$380 set aside this month"); expect(text()).toContain("Not taken off the number above.");
  });
  it("shows the real number below zero, and which part is set aside", () => {
    show(<Home />, { setAside: [insurance({ due: "2027-01-03", amount: 3000 })] }); expect(text()).toMatch(/Left to spend-\$[\d,]+You set aside \$3,000 this month\. Without that, \$[\d,]+ would be left/);
  });
  it("explains money that came back", () => { show(<Home />, { setAside: [insurance({ start: "2026-09", off: "2026-12" })] }); expect(text()).toContain("$570 came back from Northline Insurance: turned off."); });
  it("does not show a planned bill as over its budget", () => {
    show(<Home />, { setAside: [insurance({ start: "2026-09", due: "2026-12-10" })] }, undefined, (seed) => { seed.transactions = [...seed.transactions.filter((item: any) => item.vendor !== "Northline Insurance"), { id: "ins", date: "2026-12-10", vendor: "Northline Insurance", amount: 1140, category_id: "Insurance", category_name: "Insurance", notes: "" }]; });
    expect(text()).toContain("$1,140 was set aside before"); expect(text()).not.toContain("over $150"); expect(text()).toContain("$1,140 of your spending was set aside before.");
  });
  it("has a card in Reports", () => { show(<Reports />, plan); expect(screen.getByRole("link", { name: /Money set aside/ }).textContent).toContain("$380 set aside this month"); });
  it("stops with a bill that is marked as not a subscription", async () => {
    const save = vi.fn(async () => {}); show(<Bills />, plan, save); fireEvent.click(screen.getByRole("button", { name: /Northline Insurance/ })); expect(text()).toContain("You set money aside for it");
    fireEvent.click(screen.getByRole("button", { name: "Not a subscription" })); await waitFor(() => expect(save).toHaveBeenCalled());
    expect((save.mock.calls[0] as any)[0]).toMatchObject({ notRegular: ["spent|northline insurance"], setAside: [{ id: "ins", off: "2026-12" }] });
  });
});
