// features/milestone-4-trend-through-noise.feature
import { datesBetween, expect, test } from "./support/tracker";
import { chooseLens, chooseScale, plotted } from "./support/pages";
import { addDays } from "../../../app/core/days";

test.beforeEach(async ({ tracker }) => {
  await tracker.setToday("2026-07-21");
});

const byDay = (p: { days: string[]; values: number[] }) => new Map(p.days.map((d, i) => [d, p.values[i]!]));

test("A restaurant-night spike is revealed as noise", async ({ tracker }) => {
  await tracker.seedSteady(82.3, "2026-07-07", "2026-07-21");
  await tracker.openHistory("?scale=1M");
  const calm = byDay(await plotted(tracker.page));
  await tracker.setToday("2026-07-22");
  await tracker.openEntryScreen();
  await tracker.log("83.6");
  await tracker.openHistory("?scale=1M");
  const noisy = byDay(await plotted(tracker.page));
  for (const [day, value] of calm) expect(Math.abs(noisy.get(day)! - value)).toBeLessThanOrEqual(0.3);
});

test("The trend survives a vacation gap", async ({ tracker }) => {
  await tracker.seedSteady(82.3, "2026-03-18", "2026-04-09");
  await tracker.seed([{ day: "2026-04-18", kg: 82.9 }]);
  await tracker.openHistory("?scale=ALL");
  const line = await plotted(tracker.page);
  const expectedDays: string[] = [];
  for (let d = "2026-03-18"; d <= "2026-04-18"; d = addDays(d, 1)) expectedDays.push(d);
  expect(line.days).toEqual(expectedDays);
  for (let i = 1; i < line.values.length; i += 1) expect(Math.abs(line.values[i]! - line.values[i - 1]!)).toBeLessThanOrEqual(0.3);
});

test("Real change shows up within a week", async ({ tracker }) => {
  await tracker.seedSteady(82.3, "2026-06-01", "2026-06-14");
  const decline: { day: string; kg: number }[] = [];
  for (let i = 0; i < 21; i += 1) decline.push({ day: addDays("2026-06-15", i), kg: Math.round((82.3 - 0.5 * (Math.floor(i / 7) + 1)) * 10) / 10 });
  await tracker.seed(decline);
  await tracker.openHistory("?scale=3M");
  const line = byDay(await plotted(tracker.page));
  expect(line.get("2026-06-22")!).toBeLessThan(line.get("2026-06-15")! - 0.05);
});

test("Corrections flow into the trend", async ({ tracker }) => {
  await tracker.seed(datesBetween("2026-07-08", "2026-07-21").map((day) => ({ day, kg: day === "2026-07-15" ? 79.1 : 82.3 })));
  await tracker.openHistory("?scale=1M");
  const dipped = byDay(await plotted(tracker.page));
  expect(dipped.get("2026-07-15")!).toBeLessThan(82.3 - 0.05);
  await tracker.openEntryScreen();
  await tracker.log("82.1", "2026-07-15");
  await tracker.openHistory("?scale=1M");
  const repaired = byDay(await plotted(tracker.page));
  expect(repaired.get("2026-07-15")!).toBeGreaterThan(dipped.get("2026-07-15")!);
  expect(Math.abs(repaired.get("2026-07-15")! - 82.3)).toBeLessThan(0.05);
});

test("The trend is deterministic", async ({ tracker }) => {
  await tracker.seedEveryDay("2026-05-01", "2026-07-21");
  await tracker.openHistory("?scale=3M");
  const first = await plotted(tracker.page);
  await tracker.reload();
  expect(await plotted(tracker.page)).toEqual(first);
});

test("The trend begins with the very first entry", async ({ tracker }) => {
  await tracker.seed([{ day: "2026-07-21", kg: 82.4 }]);
  await tracker.openHistory("?scale=1W");
  expect((await plotted(tracker.page)).days).toEqual(["2026-07-21"]);
});

test("Toggling preserves the time window", async ({ tracker }) => {
  await tracker.seedEveryDay("2026-05-01", "2026-07-21");
  await tracker.openHistory("?scale=3M");
  await chooseLens(tracker.page, "raw");
  await expect(tracker.page.locator("#graph-page")).toHaveAttribute("data-scale", "3M");
  expect((await plotted(tracker.page)).view).toBe("raw");
});

test("Round trip is lossless", async ({ tracker }) => {
  await tracker.seedEveryDay("2026-05-01", "2026-07-21");
  await tracker.openHistory("?view=raw&scale=3M");
  await chooseLens(tracker.page, "trend");
  const shown = await plotted(tracker.page);
  expect([shown.view, shown.scale]).toEqual(["trend", "3M"]);
});

test("The trend is the default lens", async ({ tracker }) => {
  await tracker.seedEveryDay("2026-05-01", "2026-07-21");
  await tracker.openHistory();
  await expect(tracker.page.locator("#graph-page")).toHaveAttribute("data-view", "trend");
  await expect(tracker.page.locator("#view-toggle button[data-lens=trend]")).toHaveAttribute("aria-pressed", "true");
});

test("Opening the trend counts toward engagement", async ({ tracker }) => {
  await tracker.seedEveryDay("2026-07-01", "2026-07-21");
  await tracker.openHistory("?scale=1M");
  expect((await tracker.kpiReport()).trend_study_this_week).toBe(1);
});

test("A viewing from last week no longer counts toward this week", async ({ tracker }) => {
  await tracker.seedEveryDay("2026-07-01", "2026-07-21");
  await tracker.openHistory("?scale=1M");
  await tracker.advanceDays(8);
  await tracker.openHistory("?scale=1M");
  expect((await tracker.kpiReport()).trend_study_this_week).toBe(1);
  await chooseScale(tracker.page, "1W");
  expect((await tracker.kpiReport()).trend_study_this_week).toBe(2);
});
