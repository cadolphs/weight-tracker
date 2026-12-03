// features/milestone-5-five-second-entry.feature
import { expect, test } from "./support/tracker";

test.beforeEach(async ({ tracker }) => {
  await tracker.setToday("2026-07-21");
});

test("Launch drops him straight into typing", async ({ tracker }) => {
  await tracker.seed([{ day: "2026-07-20", kg: 82.6 }]);
  await tracker.openEntryScreen();
  await expect(tracker.page.locator("#weight")).toBeFocused();
});

test("Yesterday anchors today", async ({ tracker }) => {
  await tracker.seed([{ day: "2026-07-20", kg: 82.6 }]);
  await tracker.openEntryScreen();
  await expect(tracker.page.locator("#entry-hint")).toHaveText("yesterday: 82.6 kg");
});

test("Yesterday still anchors today in a well-kept record", async ({ tracker }) => {
  await tracker.seed([{ day: "2026-07-19", kg: 83.4 }, { day: "2026-07-20", kg: 82.6 }, { day: "2026-07-21", kg: 81.9 }]);
  await tracker.openEntryScreen();
  await expect(tracker.page.locator("#entry-hint")).toHaveText("yesterday: 82.6 kg");
});

test("The first morning has no yesterday to lean on", async ({ tracker }) => {
  await tracker.openEntryScreen();
  await expect(tracker.page.locator("#entry-hint")).toHaveText("");
  await expect(tracker.page.locator("#yesterday-reference")).toHaveCount(0);
});

test("The tracker can join the phone home screen", async ({ tracker }) => {
  await tracker.openEntryScreen();
  const manifestHref = await tracker.page.locator("link[rel=manifest]").getAttribute("href");
  expect(manifestHref).toBeTruthy();
  const manifest = await tracker.page.request.get(new URL(manifestHref!, tracker.page.url()).toString());
  expect(manifest.ok()).toBe(true);
  expect(await manifest.json()).toMatchObject({ name: "Weight Tracker", display: "standalone" });
  const sw = await tracker.page.request.get("/sw.js");
  expect(sw.ok()).toBe(true);
  expect(await sw.text()).toContain("SHELL_CACHE");
});

test("A week of timed mornings yields the speed report", async ({ tracker }) => {
  await tracker.seed(Array.from({ length: 7 }, (_, i) => ({ day: `2026-07-${15 + i}`, kg: 82.0 + i / 10, entryMs: 3000 + i * 500 })));
  const report = await tracker.kpiReport();
  expect(report.speed).toEqual({ median_ms: 4500, p90_ms: 5700, sample_count: 7 });
  await tracker.page.goto("/stats/");
  await expect(tracker.page.locator("#kpi-speed")).toContainText("Median 4500 ms, worst-case-but-one 5700 ms over 7 timed mornings.");
});

test("An untimed record makes no speed claims", async ({ tracker }) => {
  expect((await tracker.kpiReport()).speed).toEqual({ median_ms: null, p90_ms: null, sample_count: 0 });
  await tracker.page.goto("/stats/");
  await expect(tracker.page.locator("#kpi-speed")).toHaveText("No timed mornings yet.");
});
