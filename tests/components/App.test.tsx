import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../../src/App";
import { renderWithProviders } from "../utils/renderWithProviders";
import { makeExpenseCategory, makeIncome, makeIncomeCategory, makeTransaction } from "../utils/fixtures";
import type { SheetState } from "../../src/sheets/types";
import { ALL_SWITCHES } from "../../src/sheets/plan";

beforeAll(() => {
  class MockIntersectionObserver {
    observe = vi.fn();
    disconnect = vi.fn();
    unobserve = vi.fn();
  }
  Object.defineProperty(window, "IntersectionObserver", {
    writable: true,
    configurable: true,
    value: MockIntersectionObserver,
  });
});

const connectedSheet = (lastRefreshAt: string | null = "2026-04-01T10:00:00Z"): SheetState => ({
  connection: { spreadsheetId: "mock-sheet", url: "https://docs.google.com/spreadsheets/d/mock-sheet", title: "Family budget", access: "link", corrections: {}, switches: ALL_SWITCHES, addLookalikes: false, lastRefreshAt, tabs: [], categoryMap: {}, lookalikes: 0 },
});

describe("App", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("has no theme switch and ignores a dark theme saved by an older version", () => {
    localStorage.setItem("vibebudget-theme", "dark");
    renderWithProviders(<App />);
    expect(screen.queryByRole("button", { name: /mode/i })).not.toBeInTheDocument();
    expect(document.documentElement.dataset.theme).toBeUndefined();
  });

  it("shows the signed-out home when there is no user", () => {
    renderWithProviders(<App />, {
      seed: {
        user: null,
      },
      firebase: {
        ownerEmail: null,
        budgetId: null,
        signIn: vi.fn(async () => {}),
      },
    });

    expect(screen.getByText(/Your budget. Your data. Your terms./i)).toBeInTheDocument();
    expect(screen.getAllByText(/Sign in with Google/i)[0]).toBeInTheDocument();
  });

  it("shows Docs button on the landing page for signed-out users", () => {
    renderWithProviders(<App />, {
      seed: {
        user: null,
      },
      firebase: {
        ownerEmail: null,
        budgetId: null,
        signIn: vi.fn(async () => {}),
      },
    });

    expect(screen.getAllByText("Docs")[0]).toBeInTheDocument();
  });

  it("renders Docs publicly without login when view is docs", () => {
    renderWithProviders(<App />, {
      route: "/docs",
      seed: {
        user: null,
      },
      firebase: {
        ownerEmail: null,
        budgetId: null,
        signIn: vi.fn(async () => {}),
      },
    });

    expect(screen.getByText("VibeBudget Documentation")).toBeInTheDocument();
    expect(screen.getByText("Overview")).toBeInTheDocument();
  });

  it("opens the privacy page without login, even while the database does not answer", () => {
    renderWithProviders(<App />, { route: "/privacy", seed: { user: null }, firebase: { loading: true } });

    expect(screen.getByRole("heading", { name: "Privacy" })).toBeInTheDocument();
    expect(screen.getByText(/Limited Use requirements/i)).toBeInTheDocument();
  });

  it("renders the dashboard for authenticated users and navigates between views", () => {
    renderWithProviders(<App />, {
      seed: {
        expenseCategories: [makeExpenseCategory()],
        incomeCategories: [makeIncomeCategory()],
        transactions: [makeTransaction()],
        income: [makeIncome()],
      },
    });

    expect(screen.getAllByText("Dashboard")[0]).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Settings" })[0]);
    expect(screen.getAllByText("Settings").length).toBeGreaterThan(0);
  });

  it("shows a loading spinner before data is ready", () => {
    const { container } = renderWithProviders(<App />, {
      firebase: {
        loading: true,
      },
    });

    expect(container.querySelector(".animate-spin")).not.toBeNull();
  });

  it("refreshes the Google Sheet from Transactions, and opens the review when something needs a look", async () => {
    let answer: { status: "done"; added: number; changed: number } | { status: "review" } = { status: "done", added: 2, changed: 1 };
    const refreshSheet = vi.fn(async () => answer);
    renderWithProviders(<App />, { seed: { googleSheetsConfig: connectedSheet() }, firebase: { refreshSheet } });
    fireEvent.click(screen.getAllByRole("button", { name: "Transactions" })[0]);
    fireEvent.click(screen.getByRole("button", { name: "Refresh from Google Sheet" }));
    expect(await screen.findByText("2 entries added, 1 entry updated.")).toBeInTheDocument();
    answer = { status: "review" };
    fireEvent.click(screen.getByRole("button", { name: "Refresh from Google Sheet" }));
    expect(await screen.findByRole("heading", { name: "Check before importing" })).toBeInTheDocument();
  });

  it("has no refresh button without a sheet", () => {
    renderWithProviders(<App />, { seed: {} });
    fireEvent.click(screen.getAllByRole("button", { name: "Transactions" })[0]);
    expect(screen.queryByRole("button", { name: /refresh from google sheet/i })).toBeNull();
  });
});
