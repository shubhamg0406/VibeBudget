import React from "react";
import { MemoryRouter } from "react-router-dom";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Bills } from "../../src/components/Bills";
import { Home } from "../../src/components/Home";
import { Reports } from "../../src/components/Reports";
import { YearlyCosts } from "../../src/components/YearlyCosts";
import { SupabaseProvider } from "../../src/testing/mockSupabase";
import { billSeed } from "../utils/bills";
import { insurance, trip } from "../utils/costs";
import { renderWithProviders } from "../utils/renderWithProviders";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 11, 18, 12)); });
afterEach(() => { vi.useRealTimers(); delete (window as any).__VIBEBUDGET_TEST_STATE__; });
/** Without a spy, saving really changes the page. */
const show = (page: React.ReactElement, preferences: object = {}, spy?: ReturnType<typeof vi.fn>, change: (seed: any) => void = () => {}) => { const seed = billSeed({ preferences }) as any; change(seed); if (spy) { renderWithProviders(page, { seed, firebase: { updatePreferences: spy } as any }); return; } (window as any).__VIBEBUDGET_TEST_STATE__ = seed; render(<MemoryRouter><SupabaseProvider>{page}</SupabaseProvider></MemoryRouter>); };
const text = () => document.body.textContent!.replace(/\u00a0/g, " ");

describe("Yearly costs", () => {
  it("counts nothing before it is chosen, then says what is set aside and that it is a plan", async () => {
    show(<YearlyCosts />); expect(text()).not.toContain("This is a plan"); expect(text()).toContain("$380 a month until Mar 3");
    fireEvent.click(screen.getByRole("button", { name: "Set aside for Northline Insurance" }));
    await waitFor(() => expect(text()).toContain("Set aside $380 a month, $380 of $1,140 so far, due Mar 3."));
    expect(text()).toContain("This is a plan. The money is still in your account, and it does not count as spent."); expect(screen.queryByRole("button", { name: "Set aside for Northline Insurance" })).toBeNull();
    // Turned off, and back.
    fireEvent.click(screen.getByRole("button", { name: /Northline Insurance/ })); fireEvent.click(screen.getByRole("button", { name: "Turn off" }));
    await waitFor(() => expect(text()).toContain("Turned off in December.")); fireEvent.click(screen.getByRole("button", { name: "Undo: Northline Insurance" }));
    await waitFor(() => expect(text()).toContain("$380 of $1,140 so far"));
  });

  it("adds a cost by hand, and says what it means before saving", async () => {
    const save = vi.fn(async () => {}); show(<YearlyCosts />, {}, save);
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
    const save = vi.fn(async () => {}); show(<YearlyCosts />, { setAside: [insurance({ start: "2026-10" }), trip()] }, save);
    fireEvent.click(screen.getByRole("button", { name: /Northline Insurance/ })); fireEvent.click(screen.getByRole("button", { name: "Change" }));
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "1300" } }); fireEvent.change(screen.getByLabelText("Next due"), { target: { value: "2027-04-03" } }); fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(save).toHaveBeenCalled()); const { setAside } = (save.mock.calls[0] as any)[0];
    expect(setAside[0]).toEqual(trip()); expect(setAside[1]).toMatchObject({ amount: 1140, changes: [{ from: "2026-12", amount: 1300, every: 12, move: ["2027-03-03", "2027-04-03"] }] });
  });

  it("takes an earlier purchase, and gives it back", async () => {
    show(<YearlyCosts />, { setAside: [trip({ category: "Health", start: "2026-08", due: "2027-02-10", amount: 700 })] });
    fireEvent.click(screen.getByRole("button", { name: /Summer trip/ })); fireEvent.click(screen.getByRole("button", { name: "Paid with another purchase" }));
    fireEvent.click(screen.getByRole("button", { name: /Paid from this: City Gym on Sep/ })); await waitFor(() => expect(text()).toContain("Paid $45 at City Gym on Sep 5"));
    fireEvent.click(screen.getByRole("button", { name: /Not from this: City Gym/ })); await waitFor(() => expect(text()).not.toContain("Paid $45 at City Gym"));
  });

  it("gives the money back for a bill that does not come this time, with a way back", async () => {
    show(<YearlyCosts />, { setAside: [insurance({ start: "2026-09", due: "2026-12-02" })] });
    fireEvent.click(screen.getByRole("button", { name: /Northline Insurance/ })); fireEvent.click(screen.getByRole("button", { name: "Not this time" }));
    await waitFor(() => expect(text()).toContain("due Dec 2, 2027")); fireEvent.click(screen.getByRole("button", { name: /Undo/ })); await waitFor(() => expect(text()).toContain("$1,140 of $1,140 set aside, due Dec 2."));
  });

  it("says the same amount came back here and on Home, without the money from before", async () => {
    const plan = { setAside: [insurance({ saved: 900, start: "2026-09", due: "2026-12-10", off: "2026-12" })] };
    show(<><YearlyCosts /><Home /></>, plan); expect(text()).toContain("$240 went back to what you can spend. The $900 you already had is not added there."); expect(text()).toContain("$240 came back from Northline Insurance: turned off.");
  });

  it("says when it was not saved", async () => {
    show(<YearlyCosts />, {}, vi.fn(async () => { throw new Error("offline"); })); fireEvent.click(screen.getByRole("button", { name: "Set aside for Northline Insurance" }));
    expect((await screen.findByRole("alert")).textContent).toBe("That was not saved. Please try again.");
  });
});

describe("Set aside on the other pages", () => {
  const plan = { setAside: [insurance()] };
  it("is one line on Home that opens the list, and lowers what is left to spend", () => {
    show(<Home />, plan); expect(screen.getByRole("link", { name: "$380 set aside this month" }).getAttribute("href")).toBe("/reports/yearly-costs"); expect(text()).not.toContain("Not taken off");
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
  it("has a card in Reports", () => { show(<Reports />, plan); expect(screen.getByRole("link", { name: /Yearly costs/ }).textContent).toContain("$380 set aside this month"); });
  it("stops with a bill that is marked as not a subscription", async () => {
    const save = vi.fn(async () => {}); show(<Bills />, plan, save); fireEvent.click(screen.getByRole("button", { name: /Northline Insurance/ })); expect(text()).toContain("You set money aside for it");
    fireEvent.click(screen.getByRole("button", { name: "Not a subscription" })); await waitFor(() => expect(save).toHaveBeenCalled());
    expect((save.mock.calls[0] as any)[0]).toMatchObject({ notRegular: ["spent|northline insurance"], setAside: [{ id: "ins", off: "2026-12" }] });
  });
});
