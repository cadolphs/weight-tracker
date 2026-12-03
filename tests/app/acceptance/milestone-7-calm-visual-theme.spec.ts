// features/milestone-7-calm-visual-theme.feature (door scenarios retired)
import { expect, test } from "./support/tracker";
import { contrast, fallingFortnight, tokensOf } from "./support/pages";

const TODAY = "2026-07-23";

test.beforeEach(async ({ tracker }) => {
  await tracker.setToday(TODAY);
});

async function themeSheet(tracker: import("./support/tracker").Tracker): Promise<string> {
  const href = await tracker.page.locator("link[rel=stylesheet]").first().getAttribute("href");
  const response = await tracker.page.request.get(new URL(href!, tracker.page.url()).toString());
  return response.text();
}

test("The calm look arrives with the morning screen", async ({ tracker }) => {
  await tracker.openEntryScreen();
  const css = await themeSheet(tracker);
  expect(tokensOf(css, false)["bg"]).toBe("#FAFAF8");
  expect(css).toMatch(/prefers-color-scheme:\s*dark/);
  expect(await tracker.page.locator("body").evaluate((b) => getComputedStyle(b).backgroundColor)).toBe("rgb(250, 250, 248)");
  await expect(tracker.page.locator("#weight")).toBeFocused();
});

test("The new clothes never slow the morning down", async ({ tracker }) => {
  await tracker.seed(fallingFortnight(TODAY));
  const started = Date.now();
  await tracker.openEntryScreen();
  await expect(tracker.page.locator("#trend-glance")).toBeVisible();
  expect(Date.now() - started).toBeLessThan(2000);
  await expect(tracker.page.locator("#weight")).toBeFocused();
});

test("A save lands exactly as it always has", async ({ tracker }) => {
  await tracker.seed(fallingFortnight(TODAY));
  await tracker.openEntryScreen();
  await tracker.log("82.1");
  await expect(tracker.feedback()).toHaveText("Saved: 82.1 kg — Thu 23 Jul");
  await expect(tracker.page.locator("#trend-glance")).toBeVisible();
  expect(await tracker.entriesOn(TODAY)).toMatchObject([{ weight_kg: 82.1 }]);
});

test("A rejected save is turned away exactly as before", async ({ tracker }) => {
  await tracker.seed(fallingFortnight(TODAY));
  await tracker.openEntryScreen();
  const before = await tracker.recordEntries();
  await tracker.log("824");
  await expect(tracker.feedback()).toHaveText("The value must be between 30.0 and 250.0 kg.");
  expect(await tracker.recordEntries()).toEqual(before);
  await expect(tracker.page.locator("#weight")).toHaveValue("824");
});

test("The graph dresses from the same palette", async ({ tracker }) => {
  await tracker.seedEveryDay("2026-07-01", "2026-07-22");
  await tracker.openHistory();
  const css = await themeSheet(tracker);
  expect(css).toMatch(/\[aria-pressed="?true"?\]/);
  expect(css).toMatch(/min-height:\s*44px/);
  const pressed = tracker.page.locator("#view-toggle button[aria-pressed=true]");
  const quiet = tracker.page.locator("#view-toggle button[aria-pressed=false]");
  expect(await pressed.evaluate((b) => getComputedStyle(b).fontWeight)).toBe("700");
  expect(await quiet.evaluate((b) => getComputedStyle(b).fontWeight)).toBe("400");
  const stroke = await tracker.page.locator("#chart canvas").evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--chart-trend").trim());
  expect(stroke.toUpperCase()).toBe("#8F5B00");
});

test("Ink and surface keep their contrast promise in any light", async ({ tracker }) => {
  await tracker.openEntryScreen();
  const css = await themeSheet(tracker);
  for (const dark of [false, true]) {
    const t = tokensOf(css, dark);
    expect(contrast(t["text"]!, t["bg"]!)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t["text-muted"]!, t["bg"]!)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t["link"]!, t["bg"]!)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t["btn-text"]!, t["btn-bg"]!)).toBeGreaterThanOrEqual(4.5);
    for (const token of ["border", "chart-axis", "chart-grid", "chart-raw", "chart-trend"]) {
      expect(contrast(t[token]!, t["bg"]!), `${token} ${dark ? "dark" : "light"}`).toBeGreaterThanOrEqual(3.0);
    }
  }
});

test("Dim light is never served the daylight palette by accident", async ({ tracker }) => {
  await tracker.openEntryScreen();
  const css = await themeSheet(tracker);
  const light = tokensOf(css, false);
  const dark = tokensOf(css, true);
  for (const name of Object.keys(light)) expect(dark[name], name).toBeDefined();
});

test("The finished look costs almost nothing", async ({ tracker }) => {
  const origins = new Set<string>();
  tracker.page.on("request", (request) => origins.add(new URL(request.url()).origin));
  await tracker.openEntryScreen();
  const css = await themeSheet(tracker);
  expect(Buffer.byteLength(css)).toBeLessThanOrEqual(10 * 1024);
  expect(css).not.toMatch(/@import|url\(\s*["']?https?:/);
  expect([...origins]).toEqual([new URL(tracker.page.url()).origin]);
  const scripts = await tracker.page.locator("script[src]").evaluateAll((nodes) => nodes.map((n) => (n as HTMLScriptElement).src));
  for (const src of scripts) expect(new URL(src).origin).toBe(new URL(tracker.page.url()).origin);
});

test("A missing theme never blocks the morning weigh-in", async ({ tracker }) => {
  await tracker.context.route(/\.css(\?.*)?$/, (route) => route.abort());
  await tracker.openEntryScreen();
  await tracker.log("82.5");
  await expect(tracker.feedback()).toHaveText("Saved: 82.5 kg — Thu 23 Jul");
  expect(await tracker.entriesOn(TODAY)).toMatchObject([{ weight_kg: 82.5 }]);
  await expect(tracker.page.locator("#weight")).toBeFocused();
});
