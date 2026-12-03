// features/milestone-6-home-trend-glance.feature
import { expect, test } from "./support/tracker";
import { assertStateDelta, satisfying } from "./support/state-delta";
import { fallingFortnight, fixed, plotted, risingFortnight, steadyFortnight } from "./support/pages";
import { quantizeRate, rateGlyph } from "../../../app/core/glance";

const TODAY = "2026-07-23";

test.beforeEach(async ({ tracker }) => {
  await tracker.setToday(TODAY);
});

const glance = (tracker: { page: import("@playwright/test").Page }) => tracker.page.locator("#trend-glance");

async function glanceAgreesWithTheLine(tracker: import("./support/tracker").Tracker): Promise<void> {
  const text = (await glance(tracker).textContent())!;
  const line = await plotted(tracker.page, "#home-graph");
  await tracker.page.locator("#scale-picker button[data-window=ALL]").click();
  const whole = await plotted(tracker.page, "#home-graph");
  expect(text.startsWith(`Trend: ${fixed(whole.values.at(-1)!, 1)} kg`)).toBe(true);
  const rate = whole.values.at(-1)! - whole.values.at(-8)!;
  const q = quantizeRate(rate);
  expect(text).toBe(`Trend: ${fixed(whole.values.at(-1)!, 1)} kg · ${rateGlyph(q)}${fixed(Math.abs(q), 2)} kg/week`);
  expect(line.view).toBe("trend");
}

test("The morning verdict arrives with the log and survives the save", async ({ tracker }) => {
  await tracker.seed(fallingFortnight(TODAY));
  await tracker.openEntryScreen();
  await expect(glance(tracker)).toBeVisible();
  await tracker.log("82.1");
  await expect(tracker.feedback()).toHaveText("Saved: 82.1 kg — Thu 23 Jul");
  await expect(glance(tracker)).toBeVisible();
  await glanceAgreesWithTheLine(tracker);
});

test("Where-am-I and which-way are answered in one glance", async ({ tracker }) => {
  await tracker.seed(fallingFortnight(TODAY));
  await tracker.openEntryScreen();
  await expect(glance(tracker)).toContainText("↓");
  await glanceAgreesWithTheLine(tracker);
});

test("A sushi-morning spike is defused at the moment of logging", async ({ tracker }) => {
  await tracker.seedSteady(82.3, "2026-07-08", "2026-07-22");
  await tracker.openEntryScreen();
  await expect(glance(tracker)).toHaveText("Trend: 82.3 kg · →0.00 kg/week");
  await tracker.log("83.6");
  await expect(tracker.feedback()).toHaveText("Saved: 83.6 kg — Thu 23 Jul");
  await glanceAgreesWithTheLine(tracker);
});

for (const [direction, record, glyph] of [["falling", fallingFortnight, "↓"], ["rising", risingFortnight, "↑"], ["steady", steadyFortnight, "→"]] as const) {
  test(`Every direction is information, never judgment: ${direction}`, async ({ tracker }) => {
    await tracker.seed(record(TODAY));
    await tracker.openEntryScreen();
    await expect(glance(tracker)).toContainText(glyph);
    expect(await glance(tracker).evaluate((p) => getComputedStyle(p).color)).toBe(
      await tracker.page.locator("h1").evaluate((h) => getComputedStyle(h).color),
    );
  });
}

test("Standing still is reported plainly", async ({ tracker }) => {
  await tracker.seedSteady(82.0, "2026-07-08", "2026-07-22");
  await tracker.openEntryScreen();
  await expect(glance(tracker)).toHaveText("Trend: 82.0 kg · →0.00 kg/week");
});

for (const [first, last, shown] of [["2026-07-20", "2026-07-23", false], ["2026-07-17", "2026-07-23", false], ["2026-07-16", "2026-07-23", true]] as const) {
  test(`A young record holds its tongue about the rate: ${first}..${last}`, async ({ tracker }) => {
    await tracker.seedEveryDay(first, last);
    await tracker.openEntryScreen();
    await expect(glance(tracker)).toContainText("Trend: ");
    if (shown) await expect(glance(tracker)).toContainText("kg/week");
    else await expect(glance(tracker)).not.toContainText("kg/week");
  });
}

test("A resting record still reports where its line ends", async ({ tracker }) => {
  await tracker.seedEveryDay("2026-07-01", "2026-07-16");
  await tracker.openEntryScreen();
  await expect(glance(tracker)).toContainText("kg/week");
  await glanceAgreesWithTheLine(tracker);
});

test("An empty record shows no trend line until the first save brings one", async ({ tracker }) => {
  await tracker.openEntryScreen();
  await expect(glance(tracker)).toHaveCount(0);
  await tracker.log("82.5");
  await expect(glance(tracker)).toHaveText("Trend: 82.5 kg");
  expect((await tracker.kpiReport()).trend_glance_shown_count).toBe(1);
});

test("The glance never taxes the entry", async ({ tracker }) => {
  await tracker.seed(fallingFortnight(TODAY));
  const started = Date.now();
  await tracker.openEntryScreen();
  await expect(glance(tracker)).toBeVisible();
  expect(Date.now() - started).toBeLessThan(2000);
  await expect(tracker.page.locator("#weight")).toBeFocused();
});

test("A trend hiccup hides the glance, not the morning", async ({ tracker }) => {
  await tracker.seed(fallingFortnight(TODAY));
  await tracker.openEntryScreen();
  await expect(glance(tracker)).toBeVisible();
  await tracker.breakPicture();
  await tracker.openEntryScreen();
  await expect(glance(tracker)).toHaveCount(0);
  await expect(tracker.page.locator("#weight")).toBeFocused();
});

test("A trend hiccup never blocks the save", async ({ tracker }) => {
  await tracker.seed(fallingFortnight(TODAY));
  await tracker.breakPicture();
  await tracker.openEntryScreen();
  await tracker.log("82.4");
  await expect(tracker.feedback()).toHaveText("Saved: 82.4 kg — Thu 23 Jul");
  expect(await tracker.entriesOn(TODAY)).toMatchObject([{ weight_kg: 82.4 }]);
  await expect(glance(tracker)).toHaveCount(0);
});

test("A rejected save leaves not even a glance behind", async ({ tracker }) => {
  await tracker.seed(fallingFortnight(TODAY));
  await tracker.openEntryScreen();
  const before = await tracker.captureUniverse();
  await tracker.log("824");
  await expect(tracker.feedback()).toHaveText("The value must be between 30.0 and 250.0 kg.");
  assertStateDelta(before, await tracker.captureUniverse(), {});
});

test("The stats page still tells deliberate study from ambient glances", async ({ tracker }) => {
  await tracker.seedEveryDay("2026-07-01", "2026-07-16");
  for (let i = 0; i < 7; i += 1) {
    await tracker.setToday(`2026-07-${17 + i}`);
    await tracker.openEntryScreen();
  }
  await tracker.openHistory();
  await tracker.openHistory();
  assertStateDelta({ report: await tracker.kpiReport() }, { report: await tracker.kpiReport() }, {
    report: satisfying((report) => {
      expect(report.trend_study_this_week).toBe(2);
      expect(report.trend_glance_shown_count).toBe(7);
    }),
  });
});
