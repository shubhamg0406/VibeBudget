import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../../src/App";
import { Bills } from "../../src/components/Bills";
import { Home } from "../../src/components/Home";
import { billSeed } from "../utils/bills";
import { renderWithProviders } from "../utils/renderWithProviders";

const section = (name: string) => within(screen.getByRole("heading", { name, level: 2 }).closest("section")!);
const show = (page: React.ReactElement, route: string, updatePreferences = vi.fn(async () => {}), preferences = {}) => { renderWithProviders(page, { seed: billSeed({ preferences }) as any, route, firebase: { updatePreferences } }); return updatePreferences; };

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-18T10:00:00")); });
afterEach(() => vi.useRealTimers());

describe("Subscriptions and bills", () => {
  it("opens from Reports with the same total, and goes back", () => {
    show(<App />, "/reports"); const link = screen.getByRole("link", { name: /Subscriptions and bills/ }); expect(link).toHaveTextContent("$2,260 a month, $27,120 a year");
    fireEvent.click(link); const total = within(screen.getByRole("region", { name: "Total" })); expect(total.getByText("$2,260")).toBeInTheDocument(); expect(total.getByText("$27,120")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Reports" })[0]).toHaveAttribute("aria-current", "page");
    fireEvent.click(screen.getByRole("link", { name: "Reports" })); expect(screen.getByRole("group", { name: "Period" })).toBeInTheDocument();
  });

  it("shows each bill, a price rise and what seems to have stopped", () => {
    show(<Bills />, "/reports/subscriptions"); const rows = section("What you pay").getAllByRole("listitem"); expect(rows).toHaveLength(6);
    expect(rows[1]).toHaveTextContent(/Hydro One Westabout \$106Monthly, next Dec\s20\$1,272 a year/); expect(rows[2]).toHaveTextContent(/\$1,140\.00Yearly, next Mar\s3\$1,140 a year/);
    expect(rows[3]).toHaveTextContent("Up $7 since November, $84 more a year"); expect(rows[4]).toHaveTextContent("Every 3 months");
    const stopped = section("Seems to have stopped").getAllByRole("listitem"); expect(stopped).toHaveLength(1); expect(stopped[0]).toHaveTextContent(/City Gym\$45\.00Monthly, last paid Sep\s5$/);
    expect(document.querySelector(".text-fintech-danger")).toBeNull();
  });

  it("remembers a wrong guess, with a way back", async () => {
    const save = show(<Bills />, "/reports/subscriptions", undefined, { notRegular: ["spent|city gym", "made|someone"] });
    expect(screen.queryByText("Seems to have stopped")).toBeNull(); fireEvent.click(screen.getByRole("button", { name: /^Streamly/ }));
    expect(screen.getByRole("link", { name: "See the entries" })).toHaveAttribute("href", "/transactions?flow=spent&shop=Streamly");
    fireEvent.click(screen.getByRole("button", { name: "Not a subscription" })); await waitFor(() => expect(save).toHaveBeenCalledWith({ notRegular: ["spent|city gym", "made|someone", "spent|streamly"] }));
    fireEvent.click(screen.getByRole("button", { name: "1 payment you marked as not a subscription" })); expect(screen.getByText("City Gym")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show again" })); await waitFor(() => expect(save).toHaveBeenLastCalledWith({ notRegular: ["made|someone"] }));
  });

  it("says when saving did not work, and is calm without any bills", async () => {
    show(<Bills />, "/reports/subscriptions", vi.fn(async () => { throw new Error("offline"); })); fireEvent.click(screen.getByRole("button", { name: /^Streamly/ })); fireEvent.click(screen.getByRole("button", { name: "Not a subscription" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("That was not saved. Please try again.");
  });
  it("says so when there is nothing yet", () => { renderWithProviders(<Bills />, { seed: { ...billSeed(), transactions: [] } as any }); expect(screen.getByText(/^Nothing found yet/)).toBeInTheDocument(); expect(screen.queryByRole("region", { name: "Total" })).toBeNull(); });
});

describe("a price rise on Home", () => {
  it("is one line that opens the entries, until the person has seen it", async () => {
    const save = show(<Home />, "/", undefined, { priceRisesSeen: { "spent|old one": "2026-01-01" } }); const look = section("Needs a look");
    expect(look.getByRole("link", { name: /Citywide Mobile went up \$7 in November/ })).toHaveTextContent("Now $65, $84 more a year"); expect(look.getByRole("link", { name: /Citywide/ })).toHaveAttribute("href", "/transactions?flow=spent&shop=Citywide+Mobile");
    fireEvent.click(look.getByRole("button", { name: /^Got it/ })); await waitFor(() => expect(save).toHaveBeenCalledWith({ priceRisesSeen: { "spent|old one": "2026-01-01", "spent|citywide mobile": "2026-11-09" } }));
  });
  it("does not come back", () => { show(<Home />, "/", undefined, { priceRisesSeen: { "spent|citywide mobile": "2026-11-09" } }); expect(screen.queryByText(/went up/)).toBeNull(); expect(screen.getByRole("link", { name: "All bills" })).toHaveAttribute("href", "/reports/subscriptions"); });
});
