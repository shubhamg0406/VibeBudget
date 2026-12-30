import { screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { GettingStartedChecklist } from "../../src/components/GettingStartedChecklist";
import { renderWithProviders } from "../utils/renderWithProviders";

it.each([["Connect a Google Sheet", "google-sheet"], ["Import a file", "import"], ["Set your targets", "categories"], ["Connect a bank", "bank"], ["Set up the AI assistant", "ai"]])("opens the right screen for %s", (label, target) => {
  const onNavigate = vi.fn();
  renderWithProviders(<GettingStartedChecklist onNavigate={onNavigate} />);
  screen.getByText(label).click();
  expect(onNavigate).toHaveBeenCalledWith("settings", target);
});
