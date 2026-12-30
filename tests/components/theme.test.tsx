import fs from "node:fs";
import { describe, expect, it } from "vitest";

const css = fs.readFileSync("src/index.css", "utf8");
const color = (name: string) => {
  const hex = css.match(new RegExp(`${name}: (#[0-9a-f]{6});`))?.[1];
  if (!hex) throw new Error(`${name} is not a plain hex colour in src/index.css`);
  return hex;
};
const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe("light theme", () => {
  it("has no other theme, and stops a dark phone from restyling it", () => {
    expect(css).toContain("color-scheme: only light");
    expect(css).not.toMatch(/data-theme|prefers-color-scheme/);
    expect(fs.readFileSync("index.html", "utf8")).toContain('content="only light"');
  });

  it("keeps every text colour readable on every panel (WCAG AA)", () => {
    const texts = ["--app-text", "--app-text-muted", ...["accent", "success", "import", "danger", "warning", "muted"].map((name) => `--color-fintech-${name}`)];
    const panels = ["--app-shell", "--app-panel", "--app-panel-muted", "--app-panel-strong", "--app-ghost", "--app-input"];
    const failures = texts.flatMap((text) => panels.filter((panel) => contrast(color(text), color(panel)) < 4.5).map((panel) => `${text} on ${panel}`));
    expect(failures).toEqual([]);
    for (const button of ["accent", "import", "danger"]) expect(contrast("#ffffff", color(`--color-fintech-${button}`))).toBeGreaterThan(4.5);
  });
});
