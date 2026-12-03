// features/milestone-9-whole-record-history.feature
import { expect, test } from "./support/tracker";
import { chooseLens, chooseScale, fallingFortnight, label, plotted, rowsOf } from "./support/pages";

const TODAY = "2026-07-24";

test.beforeEach(async ({ tracker }) => {
  await tracker.setToday(TODAY);
});

test("History leads to the whole record", async ({ tracker }) => {
  await tracker.seedEveryDay("2026-03-03", "2026-04-09");
  await tracker.seedEveryDay("2026-04-18", "2026-07-24");
  await tracker.openEntryScreen();
  await tracker.page.getByRole("link", { name: "History" }).click();
  await expect(tracker.page).toHaveURL(/\/graph\/$/);
  await expect(tracker.page.locator("#view-toggle button")).toHaveCount(2);
  await expect(tracker.page.locator("#scale-picker button")).toHaveCount(6);
  const rows = await rowsOf(tracker.page, "history-entries");
  expect(rows.length).toBe(38 + 98);
  expect(rows[0]!.day).toBe("Fri 24 Jul");
  expect(rows.at(-1)!.day).toBe("Tue 3 Mar");
  for (let d = 10; d <= 17; d += 1) expect(rows.map((r) => r.day)).not.toContain(label(`2026-04-${d}`));
});

test("The list and the plot tell the same story", async ({ tracker }) => {
  await tracker.seedEveryDay("2026-06-01", "2026-07-09");
  await tracker.seedEveryDay("2026-07-14", "2026-07-24");
  await tracker.openHistory();
  await chooseLens(tracker.page, "raw");
  await chooseScale(tracker.page, "ALL");
  const plot = await plotted(tracker.page);
  const rows = await rowsOf(tracker.page, "history-entries");
  expect(rows.map((r) => r.day)).toEqual([...plot.days].reverse().map(label));
  expect(rows.map((r) => r.raw)).toEqual([...plot.values].reverse().map((v) => v.toFixed(1)));
  for (let d = 10; d <= 13; d += 1) expect(rows.map((r) => r.day)).not.toContain(label(`2026-07-${d}`));
});

test("Deliberate study is counted where it happens", async ({ tracker }) => {
  await tracker.seed(fallingFortnight(TODAY));
  await tracker.openHistory();
  await tracker.openHistory();
  expect((await tracker.kpiReport()).trend_study_this_week).toBe(2);
});

test("Old bookmarks still work", async ({ tracker }) => {
  await tracker.seed(fallingFortnight(TODAY));
  await tracker.openHistory("?view=raw&scale=1Y");
  await expect(tracker.page.locator("#graph-page")).toHaveAttribute("data-view", "raw");
  await expect(tracker.page.locator("#graph-page")).toHaveAttribute("data-scale", "1Y");
  expect((await rowsOf(tracker.page, "history-entries")).length).toBe(14);
  await expect(tracker.page.getByRole("link", { name: "Back to today's entry" })).toBeVisible();
  await chooseLens(tracker.page, "trend");
  await expect(tracker.page.locator("#graph-page")).toHaveAttribute("data-scale", "1Y");
});

test("An empty record still invites", async ({ tracker }) => {
  await tracker.openHistory();
  await expect(tracker.page.locator("#empty-invite")).toBeVisible();
  await expect(tracker.page.locator("#history-entries")).toHaveCount(0);
  expect((await tracker.kpiReport()).trend_study_this_week).toBe(1);
});

test("The full record arrives without a wait", async ({ tracker }) => {
  await tracker.seedEveryDay("2025-09-01", "2026-07-24");
  const started = Date.now();
  await tracker.openHistory();
  await expect(tracker.page.locator("#history-entries tbody tr").first()).toBeVisible();
  expect(Date.now() - started).toBeLessThan(2000);
  expect((await rowsOf(tracker.page, "history-entries"))[0]!.day).toBe("Fri 24 Jul");
});
