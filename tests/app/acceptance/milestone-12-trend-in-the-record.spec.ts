// features/milestone-12-trend-in-the-record.feature
import { expect, test } from "./support/tracker";
import { chooseScale, fallingFortnight, fixed, label, plotted, rowsOf } from "./support/pages";

const TODAY = "2026-07-24";

test.beforeEach(async ({ tracker }) => {
  await tracker.setToday(TODAY);
});

const ROW = { day: /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d{1,2} [A-Z][a-z]{2}$/, raw: /^\d+\.\d$/, trend: /^\d+\.\d\d$/ };

async function wholeTrend(tracker: import("./support/tracker").Tracker, mount: string): Promise<Map<string, number>> {
  await tracker.page.locator(`${mount} #scale-picker button[data-window=ALL]`).click();
  const line = await plotted(tracker.page, mount);
  return new Map(line.days.map((d, i) => [d, line.values[i]!]));
}

test("A noisy week reads as a steady trend, in numbers", async ({ tracker }) => {
  await tracker.seedEveryDay("2026-06-01", TODAY);
  await tracker.openEntryScreen();
  const rows = await rowsOf(tracker.page, "recent-entries");
  expect(rows).toHaveLength(7);
  for (const row of rows) expect(row).toMatchObject(ROW);
  const trend = await wholeTrend(tracker, "#home-graph");
  const stored = await tracker.recordEntries();
  for (const row of rows) {
    const entry = stored.find((e) => label(e.day) === row.day)!;
    expect(row.raw).toBe(fixed(entry.weight_kg, 1));
    expect(row.trend).toBe(fixed(trend.get(entry.day)!, 2));
  }
});

test("The newest row and the glance line agree", async ({ tracker }) => {
  await tracker.seed(fallingFortnight(TODAY));
  await tracker.openEntryScreen();
  const newest = (await rowsOf(tracker.page, "recent-entries"))[0]!;
  const glance = (await tracker.page.locator("#trend-glance").textContent())!;
  const lineEnd = (await wholeTrend(tracker, "#home-graph")).get("2026-07-23")!;
  expect(glance.startsWith(`Trend: ${fixed(lineEnd, 1)} kg`)).toBe(true);
  expect(newest.trend).toBe(fixed(lineEnd, 2));
  await tracker.openHistory();
  expect((await rowsOf(tracker.page, "history-entries"))[0]).toEqual(newest);
});

test("The whole record carries the column at every scale", async ({ tracker }) => {
  await tracker.seedEveryDay("2026-03-03", TODAY);
  await tracker.openHistory();
  const rows = await rowsOf(tracker.page, "history-entries");
  for (const row of rows) expect(row).toMatchObject(ROW);
  const trend = await wholeTrend(tracker, "#graph-page");
  const line = await plotted(tracker.page);
  expect(rows.map((r) => r.trend)).toEqual([...line.days].reverse().map((d) => fixed(trend.get(d)!, 2)));
  for (const scale of ["1W", "6M", "ALL"] as const) {
    await chooseScale(tracker.page, scale);
    expect(await rowsOf(tracker.page, "history-entries")).toEqual(rows);
  }
});

test("Missing days are absent, not empty rows", async ({ tracker }) => {
  await tracker.seedEveryDay("2026-06-01", "2026-07-09");
  await tracker.seedEveryDay("2026-07-14", TODAY);
  await tracker.openHistory();
  const rows = await rowsOf(tracker.page, "history-entries");
  for (const d of ["Fri 10 Jul", "Sat 11 Jul", "Sun 12 Jul", "Mon 13 Jul"]) expect(rows.map((r) => r.day)).not.toContain(d);
  for (const row of rows) expect(row).toMatchObject(ROW);
});

test("A backfilled day revises the rows above it, in place", async ({ tracker }) => {
  await tracker.seedEveryDay("2026-07-01", TODAY);
  await tracker.openEntryScreen();
  await tracker.log("76.8", "2026-06-26");
  const rows = await rowsOf(tracker.page, "recent-entries");
  for (const row of rows) expect(row.trend).toMatch(ROW.trend);
  const trend = await wholeTrend(tracker, "#home-graph");
  expect(rows[0]!.trend).toBe(fixed(trend.get(TODAY)!, 2));
});

test("A failing trend leaves the raw record standing", async ({ tracker }) => {
  await tracker.seedEveryDay("2026-07-01", TODAY);
  await tracker.breakPicture();
  await tracker.openEntryScreen();
  const rows = await rowsOf(tracker.page, "recent-entries");
  expect(rows).toHaveLength(7);
  for (const row of rows) {
    expect(row.day).toMatch(ROW.day);
    expect(row.raw).toMatch(ROW.raw);
    expect(row.trend).toBe("");
  }
  await expect(tracker.page.locator("#weight")).toBeFocused();
});

test("A first morning stands on its own trend", async ({ tracker }) => {
  await tracker.seed([{ day: TODAY, kg: 77.2 }]);
  await tracker.openEntryScreen();
  expect(await rowsOf(tracker.page, "recent-entries")).toEqual([{ day: "Fri 24 Jul", raw: "77.2", trend: "77.20" }]);
});

test("An empty record shows no table at all", async ({ tracker }) => {
  await tracker.openEntryScreen();
  await expect(tracker.page.locator("#recent-entries")).toHaveCount(0);
  await tracker.openHistory();
  await expect(tracker.page.locator("#history-entries")).toHaveCount(0);
});

test("Both lists speak one grammar", async ({ tracker }) => {
  await tracker.seedEveryDay("2026-06-01", TODAY);
  await tracker.openEntryScreen();
  const recent = await rowsOf(tracker.page, "recent-entries");
  await tracker.openHistory();
  expect((await rowsOf(tracker.page, "history-entries")).slice(0, 7)).toEqual(recent);
});

test("The columns are announced, not merely aligned", async ({ tracker }) => {
  await tracker.seedEveryDay("2026-07-01", TODAY);
  await tracker.openEntryScreen();
  expect(await tracker.page.locator("#recent-entries thead th[scope=col]").allTextContents()).toEqual(["Date", "Raw (kg)", "Trend (kg)"]);
  await tracker.openHistory();
  expect(await tracker.page.locator("#history-entries thead th[scope=col]").allTextContents()).toEqual(["Date", "Raw (kg)", "Trend (kg)"]);
});

test("Looking is still not touching", async ({ tracker }) => {
  await tracker.seedEveryDay("2026-07-01", TODAY);
  await tracker.openEntryScreen();
  await expect(tracker.page.locator("#recent-entries a, #recent-entries button, #recent-entries input, #recent-entries form")).toHaveCount(0);
});

test("The second column costs nothing at the door", async ({ tracker }) => {
  await tracker.seedEveryDay("2026-01-01", TODAY);
  const started = Date.now();
  await tracker.openEntryScreen();
  await expect(tracker.page.locator("#weight")).toBeFocused();
  await expect(tracker.page.locator("#recent-entries tbody tr")).toHaveCount(7);
  expect(Date.now() - started).toBeLessThan(2000);
});
