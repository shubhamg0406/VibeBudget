import { render } from "@testing-library/react";
import { ShoppingCart, Shapes, TrendingUp, PiggyBank, Banknote, CircleDollarSign, House, Car, CreditCard, HeartPulse, Shield } from "lucide-react";
import { describe, expect, it } from "vitest";
import { CategoryIcon, categoryLook } from "../../src/components/common/CategoryIcon";

describe("category icons", () => {
  it("picks an icon from the name, and a neutral one for unknown names", () => {
    const icon = (name: string, flow?: "made" | "spent" | "invested") => categoryLook(name, flow).icon;
    expect([icon("Groceries"), icon("Rent"), icon("Car fuel") === icon("Fuel"), icon("Car insurance"), icon("Car"), icon("Medical"), icon("Zyx"), icon("")]).toEqual([ShoppingCart, House, true, Shield, Car, HeartPulse, Shapes, Shapes]);
    // Parts of longer words do not count.
    expect([icon("Current things"), icon("Education fees") === icon("Education"), icon("Card fees"), icon("Barber supplies")]).toEqual([Shapes, true, CreditCard, Shapes]);
    expect([icon("Index fund", "invested"), icon("Emergency savings", "invested"), icon("Salary", "made"), icon("Other", "made")]).toEqual([TrendingUp, PiggyBank, Banknote, CircleDollarSign]);
  });

  it("has a tile of the size asked for, hidden from screen readers", () => {
    const { container } = render(<CategoryIcon name="Groceries" size={32} />); const tile = container.firstElementChild as HTMLElement;
    expect(tile).toHaveAttribute("aria-hidden", "true"); expect([tile.style.width, tile.style.height]).toEqual(["32px", "32px"]);
  });

  it("keeps icons readable on their tile", () => {
    const light = (hex: string) => { const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    for (const name of ["Fun", "Groceries", "Eating out", "Subscriptions", "Kids", "Phone", "Rent"]) { const { tile, ink } = categoryLook(name); expect((light(tile) + 0.05) / (light(ink) + 0.05)).toBeGreaterThan(4.5); }
  });
});
