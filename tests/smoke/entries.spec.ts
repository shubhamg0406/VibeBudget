import { expect, test, type Page } from "@playwright/test";

// Invented entries.
const categories = ["Groceries", "Eating out", "Investments", "Travel"];
const shops: Array<[string, string]> = [["Corner Market", "Groceries"], ["Noodle House", "Eating out"], ["Index fund", "Investments"], ["City Bus", "Travel"]];
const open = async (page: Page, count: number, path = "/transactions") => {
  await page.addInitScript(({ count, categories, shops }) => {
    const day = (ago: number) => { const date = new Date(); date.setDate(date.getDate() - ago); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`; };
    (window as any).__VIBEBUDGET_TEST_STATE__ = {
      user: { uid: "playwright-user", email: "playwright@vibebudget.dev", displayName: "Playwright User" }, preferences: { baseCurrency: "CAD", exchangeRates: [] },
      expenseCategories: categories.map((name) => ({ id: name, name, target_amount: 100 })), incomeCategories: [{ id: "Salary", name: "Salary", target_amount: 3000 }],
      transactions: Array.from({ length: count }, (_, index) => { const [vendor, name] = shops[index % shops.length]; return { id: `t${index}`, date: day(Math.floor(index / 4)), vendor, amount: 1 + (index % 200), currency: "CAD", category_id: name, category_name: name, notes: index % 9 ? "" : "A longer note about what this was and who came along that evening" }; }),
      income: [{ id: "i", date: day(0), source: "Example Employer", amount: 3000, currency: "CAD", category_id: "Salary", category: "Salary", notes: "" }],
    };
  }, { count, categories, shops });
  await page.goto(path);
  await expect.poll(() => page.evaluate(() => (document.querySelector("main header + div") as HTMLElement | null)?.style.opacity)).toBe("1");
};
const rows = (page: Page) => page.locator("[data-index]");
const scroll = (page: Page) => page.evaluate(() => document.querySelector("main")!.scrollTop);

test("a repeat entry takes an amount, one tap on the shop, and Save", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await open(page, 40);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByLabel("Amount")).toBeFocused(); await expect(page.getByLabel("Amount")).toHaveAttribute("inputmode", "decimal");
  await page.keyboard.type("71.20"); await page.getByRole("button", { name: "Corner Market", exact: true }).click(); await expect(page.getByRole("dialog").getByLabel("Category")).toHaveValue("Groceries");
  await page.getByRole("button", { name: "Save", exact: true }).click(); await expect(page.getByText("Added Corner Market, $71.20.")).toBeVisible(); await expect(page.getByText("42 entries", { exact: true })).toBeVisible();
});

test("Escape closes Add, and what was typed is there again", async ({ page }) => {
  await open(page, 8); const add = page.getByRole("button", { name: "Add", exact: true }); await add.click(); await page.keyboard.type("12"); await page.getByRole("combobox", { name: "Shop" }).fill("City");
  await page.keyboard.press("Escape"); await expect(page.getByRole("dialog")).toBeVisible(); await expect(page.locator('[role=option]')).toHaveCount(0); await page.keyboard.press("Escape"); await expect(page.getByRole("dialog")).toHaveCount(0); await expect(add).toBeFocused();
  await add.click(); await expect(page.getByLabel("Amount")).toHaveValue("12"); await expect(page.getByRole("combobox", { name: "Shop" })).toHaveValue("City");
});

test("10,000 entries: few rows on the page, never an empty screen, and the place is kept", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await open(page, 10_000);
  for (const part of [0.2, 0.9, 0.5]) {
    await page.evaluate((share) => { const main = document.querySelector("main")!; main.scrollTop = main.scrollHeight * share; }, part);
    await expect.poll(() => rows(page).evaluateAll((all) => { const seen = all.map((row) => row.getBoundingClientRect()).filter((box) => box.bottom > 72 && box.top < 770); return seen.length >= 6 && all.length < 60; })).toBe(true);
  }
  const place = await scroll(page); const first = await page.evaluate(() => document.elementFromPoint(100, 400)?.closest("section")?.querySelector("h3")?.textContent);
  await page.getByRole("button", { name: "Reports" }).click(); await expect(page).toHaveURL(/reports/); await page.goBack();
  await expect.poll(() => scroll(page)).toBe(place); expect(await page.evaluate(() => document.elementFromPoint(100, 400)?.closest("section")?.querySelector("h3")?.textContent)).toBe(first);
});

test("the keyboard walks through a long list, opens an entry and comes back to it", async ({ page }) => {
  await open(page, 2_000); await rows(page).first().focus();
  for (let step = 0; step < 40; step++) await page.keyboard.press("ArrowDown");
  const focused = page.locator("[data-index]:focus"); await expect(focused).toHaveAttribute("data-index", "40"); await expect(focused).toBeInViewport();
  await page.keyboard.press("Tab"); await expect(focused).toHaveAttribute("data-index", "41");
  await page.keyboard.press("Enter"); await expect(page.getByRole("dialog", { name: /Edit/ })).toBeVisible(); await page.keyboard.press("Escape"); await expect(focused).toHaveAttribute("data-index", "41");
  await page.keyboard.press("End"); await expect(focused).toHaveAttribute("data-index", "2000"); await expect(focused).toBeInViewport();
});

for (const width of [360, 390, 1280]) test(`fits, reads and can be tapped at ${width} px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 800 }); await open(page, 60, "/transactions?flow=spent&category=Eating+out&q=house");
  const check = async (where: string) => {
    const problems = await page.evaluate((root) => {
      const found: string[] = []; const scope = document.querySelector(root)!; const text = (element: Element) => (element.getAttribute("aria-label") || element.textContent || element.tagName).trim().slice(0, 40);
      if (document.documentElement.scrollWidth > innerWidth || scope.scrollWidth > scope.clientWidth + 1) found.push("scrolls sideways");
      const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
      const rgba = (color: string) => { canvas.clearRect(0, 0, 1, 1); canvas.fillStyle = color; canvas.fillRect(0, 0, 1, 1); const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data; return [r, g, b, a / 255]; };
      const light = ([r, g, b]: number[]) => { const [x, y, z] = [r, g, b].map((value) => { const part = value / 255; return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4; }); return 0.2126 * x + 0.7152 * y + 0.0722 * z; };
      const behind = (element: Element) => { const layers: number[][] = []; for (let at: Element | null = element; at; at = at.parentElement) { const color = rgba(getComputedStyle(at).backgroundColor); if (color[3] > 0) layers.push(color); if (color[3] === 1) break; } return layers.reverse().reduce((below, [r, g, b, a]) => [r, g, b].map((value, index) => value * a + below[index] * (1 - a)), [255, 255, 255]); };
      for (const element of scope.querySelectorAll("*")) {
        const box = element.getBoundingClientRect(); const style = getComputedStyle(element); if (!box.width || !box.height || style.visibility === "hidden" || element.closest(".sr-only")) continue;
        if (element.matches("button, a, select, input:not([type=checkbox]):not([type=file]), textarea, summary") && (box.height < 43.5 || box.width < 43.5)) found.push(`small target: ${text(element)} ${Math.round(box.width)}x${Math.round(box.height)}`);
        const own = [...element.childNodes].some((node) => node.nodeType === 3 && node.textContent!.trim()); if (!own && !element.matches("input:not([type=checkbox]):not([type=file]), select")) continue;
        if (parseFloat(style.fontSize) < 13) found.push(`small text: ${text(element)}`);
        if (element.closest(":disabled")) continue;
        const [a, b] = [light(rgba(style.color)), light(behind(element))].sort((x, y) => y - x); if ((a + 0.05) / (b + 0.05) < 4.5) found.push(`low contrast: ${text(element)} ${((a + 0.05) / (b + 0.05)).toFixed(2)}`);
      }
      return found;
    }, where);
    expect(problems, where).toEqual([]);
  };
  await check("main"); await page.getByRole("button", { name: "Show all" }).click(); await expect(width > 1000 ? page.getByRole("complementary", { name: "Summary of the list" }).getByText("Left over") : page.getByRole("region", { name: "Totals" })).toBeAttached(); await check("main");
  await page.getByRole("button", { name: /^More/ }).click(); await check("dialog"); await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Add", exact: true }).click(); await page.getByRole("dialog").getByRole("button", { name: /^More/ }).click(); await page.getByLabel(/Repeat monthly/).check(); await page.getByRole("button", { name: "Save", exact: true }).click(); await check("dialog"); await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Scan receipt" }).click(); await check("dialog"); await page.keyboard.press("Escape");
  await rows(page).nth(1).click(); await page.getByRole("button", { name: "Delete" }).click(); await expect(page.getByRole("button", { name: "Undo" })).toBeVisible(); await check("main");
  if (width > 1000) { await page.getByRole("button", { name: "Select" }).click(); await rows(page).first().click(); await check("main"); }
});

test("while scrolling on a phone, only the search stays in view", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await open(page, 200, "/transactions?flow=spent&min=5"); const search = page.getByLabel("Search entries");
  await expect(page.getByRole("button", { name: "Remove From $5" })).toBeInViewport(); await page.evaluate(() => { document.querySelector("main")!.scrollTop = 3000; });
  await expect(search).toBeInViewport(); await expect(page.getByLabel("Category")).not.toBeInViewport(); await expect(page.getByRole("button", { name: "Show all" })).not.toBeInViewport();
  expect(await search.evaluate((input) => { const box = input.getBoundingClientRect(); return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === input; })).toBe(true);
});

test.describe("on a touch screen", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 360, height: 740 } });
  test("small sums work without signs on the number pad", async ({ page }) => {
    await open(page, 8); await page.getByRole("button", { name: "Add", exact: true }).tap(); const amount = page.getByLabel("Amount", { exact: true });
    const plus = page.getByRole("button", { name: "Plus" }); await expect(plus).toBeHidden(); const before = await amount.boundingBox(); await page.keyboard.type("12.40"); await expect(plus).toBeVisible(); expect(await amount.boundingBox()).toEqual(before);
    const sign = (await plus.boundingBox())!; expect(before!.y - sign.y - sign.height).toBeGreaterThanOrEqual(12);
    await page.getByRole("button", { name: "Plus" }).tap(); await expect(amount).toBeFocused(); await page.keyboard.type("3.15"); await expect(page.getByText("= $15.55")).toBeVisible();
    await page.getByRole("button", { name: "City Bus", exact: true }).tap(); await page.getByRole("button", { name: "Save", exact: true }).tap(); await expect(page.getByText("Added City Bus, $15.55.")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
});
