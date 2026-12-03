// features/milestone-8-graph-first-front-page.feature (stranger/garbled beacon retired)
import { expect, test } from "./support/tracker";
import { assertStateDelta, satisfying } from "./support/state-delta";
import { chooseLens, chooseScale, fallingFortnight, plotted, rowsOf, rowText } from "./support/pages";

const TODAY = "2026-07-24";

test.beforeEach(async ({ tracker }) => {
  await tracker.setToday(TODAY);
});

test("The morning opens on the whole picture", async ({ tracker }) => {
  await tracker.seed(fallingFortnight(TODAY));
  await tracker.openEntryScreen();
  const graph = tracker.page.locator("#home-graph");
  await expect(graph).toHaveAttribute("data-view", "trend");
  await expect(graph).toHaveAttribute("data-scale", "3M");
  expect(await graph.evaluate((g) => g.compareDocumentPosition(document.querySelector("form")!) & Node.DOCUMENT_POSITION_FOLLOWING)).toBeTruthy();
  await expect(graph.locator("#view-toggle button")).toHaveCount(2);
  await expect(graph.locator("#scale-picker button")).toHaveCount(6);
  await expect(graph.locator("#scale-picker button[data-window=ALL]")).toHaveText("All");
  await expect(graph.locator("#chart canvas")).toBeVisible();
  await expect(tracker.page.locator("#weight")).toBeFocused();
});

test("An ambient morning never counts as deliberate study", async ({ tracker }) => {
  await tracker.seed(fallingFortnight(TODAY));
  await tracker.openEntryScreen();
  await tracker.log("82.2");
  const report = await tracker.kpiReport();
  expect(report.trend_study_this_week).toBe(0);
  expect(report.home_graph_shown_this_week).toBe(1);
});

test("Choosing a lens or scale is deliberate study", async ({ tracker }) => {
  await tracker.seed(fallingFortnight(TODAY));
  await tracker.openEntryScreen();
  await chooseScale(tracker.page, "1Y");
  await chooseLens(tracker.page, "raw");
  expect((await tracker.kpiReport()).trend_study_this_week).toBe(2);
});

test("Saving repaints the morning picture in place", async ({ tracker }) => {
  await tracker.seed(fallingFortnight(TODAY));
  await tracker.openEntryScreen();
  expect((await plotted(tracker.page, "#home-graph")).days.at(-1)).toBe("2026-07-23");
  const studyBefore = (await tracker.kpiReport()).trend_study_this_week;
  await tracker.log("82.2");
  await expect(tracker.feedback()).toHaveText("Saved: 82.2 kg — Fri 24 Jul");
  expect((await rowsOf(tracker.page, "recent-entries"))[0]).toMatchObject({ day: "Fri 24 Jul", raw: "82.2" });
  expect((await plotted(tracker.page, "#home-graph")).days.at(-1)).toBe(TODAY);
  expect((await tracker.kpiReport()).trend_study_this_week).toBe(studyBefore);
});

test("A graph hiccup never blocks the log", async ({ tracker }) => {
  await tracker.seed(fallingFortnight(TODAY));
  await tracker.breakPicture();
  await tracker.openEntryScreen();
  await expect(tracker.page.locator("#weight")).toBeFocused();
  await tracker.log("82.2");
  await expect(tracker.feedback()).toHaveText("Saved: 82.2 kg — Fri 24 Jul");
  expect(await tracker.entriesOn(TODAY)).toMatchObject([{ weight_kg: 82.2 }]);
  await expect(tracker.page.locator("#trend-glance")).toHaveCount(0);
  expect((await tracker.kpiReport()).home_graph_shown_this_week).toBe(1);
});

test("An empty record keeps the front page simple", async ({ tracker }) => {
  await tracker.openEntryScreen();
  await expect(tracker.page.locator("#home-graph")).toHaveCount(0);
  await expect(tracker.page.locator("#recent-entries")).toHaveCount(0);
  await expect(tracker.page.locator("#weight")).toBeFocused();
});

test("The graph never taxes the entry", async ({ tracker }) => {
  await tracker.seed(fallingFortnight(TODAY));
  const started = Date.now();
  await tracker.openEntryScreen();
  await expect(tracker.page.locator("#home-graph #chart canvas")).toBeVisible();
  expect(Date.now() - started).toBeLessThan(2000);
  await expect(tracker.page.locator("#weight")).toBeFocused();
});

test("The last week of numbers is one look away", async ({ tracker }) => {
  await tracker.seed([
    { day: "2026-07-17", kg: 82.3 }, { day: "2026-07-18", kg: 82.5 }, { day: "2026-07-20", kg: 82.7 },
    { day: "2026-07-21", kg: 82.4 }, { day: "2026-07-22", kg: 82.6 }, { day: "2026-07-23", kg: 82.4 },
  ]);
  await tracker.openEntryScreen();
  await tracker.log("82.2");
  await tracker.openEntryScreen();
  const rows = await rowsOf(tracker.page, "recent-entries");
  expect(rows.map(rowText)).toEqual([
    "Fri 24 Jul — 82.2 kg", "Thu 23 Jul — 82.4 kg", "Wed 22 Jul — 82.6 kg", "Tue 21 Jul — 82.4 kg",
    "Mon 20 Jul — 82.7 kg", "Sat 18 Jul — 82.5 kg", "Fri 17 Jul — 82.3 kg",
  ]);
});

test("Today's save goes straight to the top", async ({ tracker }) => {
  await tracker.seed([{ day: "2026-07-23", kg: 82.4 }]);
  await tracker.openEntryScreen();
  expect(rowText((await rowsOf(tracker.page, "recent-entries"))[0]!)).toBe("Thu 23 Jul — 82.4 kg");
  await tracker.log("82.2");
  expect(rowText((await rowsOf(tracker.page, "recent-entries"))[0]!)).toBe("Fri 24 Jul — 82.2 kg");
});

test("A young record shows what it has", async ({ tracker }) => {
  await tracker.seed([{ day: "2026-07-21", kg: 82.5 }, { day: "2026-07-22", kg: 82.4 }, { day: "2026-07-23", kg: 82.3 }]);
  await tracker.openEntryScreen();
  expect((await rowsOf(tracker.page, "recent-entries")).map(rowText)).toEqual(["Thu 23 Jul — 82.3 kg", "Wed 22 Jul — 82.4 kg", "Tue 21 Jul — 82.5 kg"]);
});

test("Looking is not touching", async ({ tracker }) => {
  await tracker.seedEveryDay("2026-07-14", "2026-07-23");
  await tracker.openEntryScreen();
  await expect(tracker.page.locator("#recent-entries a, #recent-entries button, #recent-entries input, #recent-entries form, #recent-entries select, #recent-entries textarea")).toHaveCount(0);
  const stored = new Map((await tracker.recordEntries()).map((e) => [e.day, e.weight_kg]));
  const rows = await rowsOf(tracker.page, "recent-entries");
  const newest = [...stored.keys()].sort().reverse().slice(0, 7);
  expect(rows.map((r) => r.raw)).toEqual(newest.map((d) => stored.get(d)!.toFixed(1)));
});

test("A study signal that speaks no known word leaves no mark", async ({ tracker }) => {
  await tracker.seed(fallingFortnight(TODAY));
  await tracker.openEntryScreen();
  const before = await tracker.captureUniverse();
  await tracker.page.locator('#scale-picker button[data-window="1Y"]').evaluate((b: HTMLElement) => {
    b.dataset["window"] = "forever";
    b.click();
  });
  assertStateDelta(before, await tracker.captureUniverse(), {
    report: satisfying((after) => expect(after.trend_study_this_week).toBe(before.report.trend_study_this_week)),
  });
});
