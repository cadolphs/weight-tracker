// features/milestone-10-dated-entry.feature (the "phone that will not say its day" outline is moot: the device is the clock)
import { expect, test } from "./support/tracker";
import { assertStateDelta, satisfying } from "./support/state-delta";
import { plotted, rowsOf, rowText } from "./support/pages";

const TODAY = "2026-07-24";

test.beforeEach(async ({ tracker }) => {
  await tracker.setToday(TODAY);
});

const timedWeek = () => Array.from({ length: 7 }, (_, i) => ({ day: `2026-07-${17 + i}`, kg: 82.0 + i / 10, entryMs: 3000 + i * 400 }));

test("A forgotten day is backfilled from the entry screen", async ({ tracker }) => {
  await tracker.seedEveryDay("2026-07-20", "2026-07-23");
  await tracker.openEntryScreen();
  await tracker.log("82.6", "2026-07-19");
  await expect(tracker.feedback()).toHaveText("Saved: 82.6 kg — Sun 19 Jul");
  expect(await tracker.entriesOn("2026-07-19")).toMatchObject([{ weight_kg: 82.6 }]);
  expect((await rowsOf(tracker.page, "recent-entries")).map(rowText)).toContain("Sun 19 Jul — 82.6 kg");
  expect((await plotted(tracker.page, "#home-graph")).days).toContain("2026-07-19");
});

test("The morning flow never pays for the picker", async ({ tracker }) => {
  await tracker.seedEveryDay("2026-07-17", "2026-07-23");
  const started = Date.now();
  await tracker.openEntryScreen();
  await expect(tracker.page.locator("#weight")).toBeFocused();
  expect(Date.now() - started).toBeLessThan(2000);
  expect(await tracker.page.locator("#entry-date").evaluate((d) => d.compareDocumentPosition(document.getElementById("weight")!) & Node.DOCUMENT_POSITION_FOLLOWING)).toBeTruthy();
  await expect(tracker.page.locator("#entry-date")).not.toBeFocused();
});

test("The picker cannot wander off before the record began", async ({ tracker }) => {
  await tracker.seed([{ day: "2026-03-03", kg: 84.9 }, { day: "2026-07-23", kg: 82.4 }]);
  await tracker.openEntryScreen();
  await expect(tracker.page.locator("#entry-date")).toHaveAttribute("min", "2025-03-03");
});

test("The future stays closed however the phone frames its day", async ({ tracker }) => {
  await tracker.seed([{ day: "2026-07-23", kg: 82.4 }]);
  await tracker.openEntryScreen();
  const before = await tracker.captureUniverse();
  await tracker.page.locator("#entry-date").evaluate((input: HTMLInputElement) => input.removeAttribute("max"));
  await tracker.log("82.0", "2026-07-30");
  await expect(tracker.feedback()).toHaveText("Future dates cannot be logged.");
  assertStateDelta(before, await tracker.captureUniverse(), {});
});

test("The day his phone has already reached is served", async ({ tracker }) => {
  await tracker.seed([{ day: "2026-07-23", kg: 82.4 }]);
  await tracker.setToday("2026-07-25");
  await tracker.openEntryScreen();
  await tracker.log("82.0", "2026-07-25");
  await expect(tracker.feedback()).toHaveText("Saved: 82.0 kg — Sat 25 Jul");
  expect(await tracker.entriesOn("2026-07-25")).toMatchObject([{ weight_kg: 82.0 }]);
});

test("The day beyond his phone's own stays closed", async ({ tracker }) => {
  await tracker.seed([{ day: "2026-07-23", kg: 82.4 }, { day: "2026-07-25", kg: 82.0 }]);
  await tracker.setToday("2026-07-25");
  await tracker.openEntryScreen();
  const before = await tracker.captureUniverse();
  await tracker.page.locator("#entry-date").evaluate((input: HTMLInputElement) => input.removeAttribute("max"));
  await tracker.log("81.9", "2026-07-27");
  await expect(tracker.feedback()).toHaveText("Future dates cannot be logged.");
  assertStateDelta(before, await tracker.captureUniverse(), {});
});

test("A slow repair never slows the morning record", async ({ tracker }) => {
  await tracker.seed(timedWeek());
  await tracker.openEntryScreen();
  const before = await tracker.captureUniverse();
  await tracker.log("82.6", "2026-07-10");
  assertStateDelta(before, await tracker.captureUniverse(), {
    entries: satisfying((after) => expect(after.find((e) => e.day === "2026-07-10")).toMatchObject({ weight_kg: 82.6, entry_ms: null })),
    report: satisfying((after) => {
      expect(after.speed).toEqual(before.report.speed);
      expect(after.backdated_saves_this_week).toBe(before.report.backdated_saves_this_week + 1);
    }),
  });
});

test("A morning still counts as a morning", async ({ tracker }) => {
  await tracker.seed(timedWeek().slice(0, 6));
  await tracker.openEntryScreen();
  const before = await tracker.captureUniverse();
  await tracker.log("82.2");
  assertStateDelta(before, await tracker.captureUniverse(), {
    entries: satisfying((after) => expect(after.find((e) => e.day === TODAY)!.entry_ms).toBeGreaterThanOrEqual(0)),
    report: satisfying((after) => {
      expect(after.speed.sample_count).toBe(before.report.speed.sample_count + 1);
      expect(after.backdated_saves_this_week).toBe(before.report.backdated_saves_this_week);
    }),
  });
});

test("A morning from a phone already in tomorrow is still a morning", async ({ tracker }) => {
  await tracker.seed(timedWeek());
  await tracker.setToday("2026-07-25");
  await tracker.openEntryScreen();
  const before = await tracker.captureUniverse();
  await tracker.log("82.0");
  assertStateDelta(before, await tracker.captureUniverse(), {
    entries: satisfying((after) => expect(after.filter((e) => e.day === "2026-07-25")).toMatchObject([{ weight_kg: 82.0 }])),
    report: satisfying((after) => {
      expect(after.speed.sample_count).toBe(before.report.speed.sample_count + 1);
      expect(after.backdated_saves_this_week).toBe(before.report.backdated_saves_this_week);
    }),
  });
});

test("Any day of the record answers the picker", async ({ tracker }) => {
  await tracker.seed([{ day: "2026-03-03", kg: 84.9 }]);
  await tracker.seedEveryDay("2026-07-17", "2026-07-23");
  await tracker.openEntryScreen();
  await tracker.page.locator("#entry-date").fill("2026-03-03");
  await expect(tracker.page.locator("#entry-hint")).toHaveText("Editing Tue 3 Mar — was 84.9 kg");
  const stored = await tracker.recordEntries();
  for (const entry of stored) {
    await tracker.page.locator("#entry-date").fill(entry.day);
    await expect(tracker.page.locator("#entry-hint")).toContainText(`was ${entry.weight_kg.toFixed(1)} kg`);
  }
});

test("A gap is offered as a gap, never as a value", async ({ tracker }) => {
  await tracker.seed([{ day: "2026-07-20", kg: 82.5 }, { day: "2026-07-21", kg: 82.4 }]);
  await tracker.openEntryScreen();
  await tracker.page.locator("#entry-date").fill("2026-07-21");
  await expect(tracker.page.locator("#entry-hint")).toHaveText("Editing Tue 21 Jul — was 82.4 kg");
  await tracker.page.locator("#entry-date").fill("2026-07-19");
  await expect(tracker.page.locator("#entry-hint")).toHaveText("No entry for Sun 19 Jul yet");
});

test("A mistyped past day is corrected in place", async ({ tracker }) => {
  await tracker.seed([{ day: "2026-07-21", kg: 88.4 }, { day: "2026-07-22", kg: 82.5 }, { day: "2026-07-23", kg: 82.4 }]);
  await tracker.openEntryScreen();
  await tracker.log("82.4", "2026-07-21");
  await expect(tracker.feedback()).toHaveText("Saved: 82.4 kg — Tue 21 Jul");
  expect(await tracker.entriesOn("2026-07-21")).toMatchObject([{ weight_kg: 82.4 }]);
  expect((await rowsOf(tracker.page, "recent-entries")).map(rowText)).toContain("Tue 21 Jul — 82.4 kg");
  await expect(tracker.page.locator("#entry-date")).toHaveValue(TODAY);
});

test("Correcting a timed morning leaves the week's mornings intact", async ({ tracker }) => {
  await tracker.seed(timedWeek());
  await tracker.openEntryScreen();
  const before = await tracker.captureUniverse();
  await tracker.log("82.1", "2026-07-22");
  assertStateDelta(before, await tracker.captureUniverse(), {
    entries: satisfying((after) => expect(after.filter((e) => e.day === "2026-07-22")).toMatchObject([{ weight_kg: 82.1 }])),
    report: satisfying((after) => {
      expect(after.speed).toEqual(before.report.speed);
      expect(after.backdated_saves_this_week).toBe(before.report.backdated_saves_this_week + 1);
    }),
  });
});

test("One hint line serves the anchor and the repair alike", async ({ tracker }) => {
  await tracker.seed([{ day: "2026-07-23", kg: 82.4 }]);
  await tracker.openEntryScreen();
  await expect(tracker.page.locator("#entry-hint")).toHaveCount(1);
  await expect(tracker.page.locator("#entry-hint")).toHaveText("yesterday: 82.4 kg");
  await tracker.page.locator("#entry-date").fill("2026-07-23");
  await expect(tracker.page.locator("#entry-hint")).toHaveText("Editing Thu 23 Jul — was 82.4 kg");
});

test("An empty record still opens straight into typing", async ({ tracker }) => {
  await tracker.openEntryScreen();
  await expect(tracker.page.locator("#entry-date")).toHaveCount(1);
  await expect(tracker.page.locator("#entry-date")).not.toHaveAttribute("min", /.+/);
  await expect(tracker.page.locator("#weight")).toBeFocused();
  await expect(tracker.page.locator("#entry-hint")).toHaveText("");
});

test("A resumed page re-frames the date row when the device day moved on", async ({ tracker }) => {
  await tracker.seed([{ day: "2026-07-23", kg: 82.4 }]);
  await tracker.openEntryScreen();
  await expect(tracker.page.locator("#entry-date")).toHaveValue(TODAY);
  await tracker.moveOpenPageTo("2026-07-25");
  await tracker.page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(tracker.page.locator("#entry-date")).toHaveValue("2026-07-25");
  await expect(tracker.page.locator("#entry-date")).toHaveAttribute("max", "2026-07-25");
  await tracker.log("82.0");
  await expect(tracker.feedback()).toHaveText("Saved: 82.0 kg — Sat 25 Jul");
});
