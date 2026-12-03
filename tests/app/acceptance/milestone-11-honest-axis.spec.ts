// features/milestone-11-honest-axis.feature
import { expect, test } from "./support/tracker";
import { chooseLens, chooseScale, fallingBy, hovering, plotted, type Plotted } from "./support/pages";

const TODAY = "2026-09-04";

test.beforeEach(async ({ tracker }) => {
  await tracker.setToday(TODAY);
});

const isHalf = (x: number) => Number.isInteger(x * 2);

function expectHonest(shown: Plotted): void {
  const [lo, hi] = shown.y_range!;
  expect(hi - lo).toBeGreaterThanOrEqual(2.0);
  expect(isHalf(lo) && isHalf(hi)).toBe(true);
  for (const v of shown.values) {
    expect(v).toBeGreaterThanOrEqual(lo);
    expect(v).toBeLessThanOrEqual(hi);
  }
}

async function view(tracker: import("./support/tracker").Tracker, lens: "trend" | "raw", scale: Plotted["scale"]): Promise<Plotted> {
  await tracker.openHistory(`?view=${lens}&scale=${scale}`);
  return plotted(tracker.page);
}

test("A stalled month reads flat", async ({ tracker }) => {
  await tracker.seed(hovering(77.2, "2026-08-01", TODAY));
  const shown = await view(tracker, "trend", "1M");
  expect(shown.y_range).toEqual([76.0, 78.5]);
  expectHonest(shown);
  const span = Math.max(...shown.values) - Math.min(...shown.values);
  expect(span / 2.5).toBeLessThanOrEqual(0.1);
});

test("A real month of loss still slopes", async ({ tracker }) => {
  await tracker.seed(fallingBy(0.4, 80.0, "2026-07-01", TODAY));
  const shown = await view(tracker, "trend", "1M");
  const [lo, hi] = shown.y_range!;
  expect(hi - lo).toBeGreaterThanOrEqual(2.0);
  expect(hi - lo).toBeLessThanOrEqual(3.0);
  const mid = (Math.max(...shown.values) + Math.min(...shown.values)) / 2;
  expect(Math.abs((lo + hi) / 2 - mid)).toBeLessThanOrEqual(0.25);
  expect((Math.max(...shown.values) - Math.min(...shown.values)) / (hi - lo)).toBeGreaterThanOrEqual(0.4);
});

test("A long window keeps its ordinary range, with clean edges", async ({ tracker }) => {
  await tracker.seed(fallingBy(0.2, 82.3, "2026-03-06", TODAY));
  const shown = await view(tracker, "trend", "6M");
  const lo = Math.min(...shown.values);
  const hi = Math.max(...shown.values);
  const pad = 0.1 * (hi - lo);
  expect(shown.y_range).toEqual([Math.floor(2 * (lo - pad) + 1e-9) / 2, Math.ceil(2 * (hi + pad) - 1e-9) / 2]);
  expect(isHalf(shown.y_range![0]) && isHalf(shown.y_range![1])).toBe(true);
});

test("A raw week is noise inside a band", async ({ tracker }) => {
  await tracker.seed([77.0, 77.4, 76.9, 77.3, 77.1, 76.8, 77.2].map((kg, i) => ({ day: `2026-08-${29 + i}`.replace("2026-08-32", "2026-09-01").replace("2026-08-33", "2026-09-02").replace("2026-08-34", "2026-09-03").replace("2026-08-35", "2026-09-04"), kg })));
  const shown = await view(tracker, "raw", "1W");
  expect(shown.y_range).toEqual([76.0, 78.5]);
  expectHonest(shown);
});

test("A missing day stays a gap beneath the honest axis", async ({ tracker }) => {
  await tracker.seed([
    { day: "2026-08-29", kg: 77.0 }, { day: "2026-08-30", kg: 77.4 }, { day: "2026-08-31", kg: 76.9 },
    { day: "2026-09-02", kg: 77.1 }, { day: "2026-09-03", kg: 76.8 }, { day: "2026-09-04", kg: 77.2 },
  ]);
  const shown = await view(tracker, "raw", "1W");
  expect(shown.days).not.toContain("2026-09-01");
  expect(shown.y_range).toEqual([76.0, 78.5]);
  expectHonest(shown);
});

test("Toggling lens or scale never changes the rule", async ({ tracker }) => {
  await tracker.seed(fallingBy(0.4, 84.0, "2026-03-01", "2026-05-31"));
  await tracker.seed(hovering(77.2, "2026-06-01", TODAY));
  await tracker.openHistory();
  for (const lens of ["trend", "raw"] as const) {
    await chooseLens(tracker.page, lens);
    for (const scale of ["1W", "1M", "3M", "6M", "1Y", "ALL"] as const) {
      await chooseScale(tracker.page, scale);
      const shown = await plotted(tracker.page);
      expect([shown.view, shown.scale]).toEqual([lens, scale]);
      expectHonest(shown);
    }
  }
});

test("Axis bounds are clean numbers", async ({ tracker }) => {
  await tracker.seed([{ day: "2026-09-03", kg: 77.1 }, { day: "2026-09-04", kg: 77.4 }]);
  const shown = await view(tracker, "raw", "1W");
  expect(shown.y_range).toEqual([76.0, 78.5]);
});

test("A lone entry still stands on an honest axis", async ({ tracker }) => {
  await tracker.seed([{ day: "2026-09-02", kg: 77.2 }]);
  const shown = await view(tracker, "raw", "1W");
  expect(shown.y_range).toEqual([76.0, 78.5]);
  expectHonest(shown);
});

test("A perfectly steady week is a flat line, never a zero-height axis", async ({ tracker }) => {
  await tracker.seedSteady(77.0, "2026-08-29", TODAY);
  const shown = await view(tracker, "trend", "1W");
  expect(shown.y_range).toEqual([76.0, 78.0]);
  expectHonest(shown);
});

test("An empty window offers no axis", async ({ tracker }) => {
  await tracker.seed([{ day: "2026-07-01", kg: 77.2 }]);
  const raw = await view(tracker, "raw", "1W");
  expect(raw.days).toEqual([]);
  expect(raw.y_range).toBeNull();
  const trend = await view(tracker, "trend", "1W");
  expect(trend.y_range).toBeNull();
});

test("An empty record invites, and offers no axis", async ({ tracker }) => {
  const raw = await view(tracker, "raw", "1W");
  await expect(tracker.page.locator("#empty-invite")).toBeVisible();
  expect(raw.y_range).toBeNull();
  expect((await view(tracker, "trend", "1W")).y_range).toBeNull();
});

test("Exactly two kilograms of movement is where the floor steps aside", async ({ tracker }) => {
  await tracker.seed([{ day: "2026-09-03", kg: 76.0 }, { day: "2026-09-04", kg: 78.0 }]);
  const shown = await view(tracker, "raw", "1W");
  expect(shown.y_range).toEqual([75.5, 78.5]);
});

test("The axis frames the line and never moves it", async ({ tracker }) => {
  await tracker.seed(fallingBy(0.4, 80.0, "2026-07-01", TODAY));
  const first = await view(tracker, "trend", "1M");
  const whole = await view(tracker, "trend", "ALL");
  const wholeByDay = new Map(whole.days.map((d, i) => [d, whole.values[i]!]));
  first.days.forEach((d, i) => expect(first.values[i]).toBe(wholeByDay.get(d)));
  await tracker.reload();
  expect(await plotted(tracker.page)).toEqual(whole);
});
