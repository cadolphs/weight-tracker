// features/milestone-3-backfill-and-correct.feature
import { expect, test } from "./support/tracker";
import { assertStateDelta, satisfying } from "./support/state-delta";

test.beforeEach(async ({ tracker }) => {
  await tracker.setToday("2026-07-21");
});

test("A forgotten day is backfilled", async ({ tracker }) => {
  await tracker.seed([{ day: "2026-07-19", kg: 82.4 }]);
  await tracker.openEntryScreen();
  await tracker.log("82.6", "2026-07-20");
  expect(await tracker.entriesOn("2026-07-20")).toMatchObject([{ weight_kg: 82.6 }]);
});

test("A typo from last week is corrected in place", async ({ tracker }) => {
  await tracker.seed([{ day: "2026-07-15", kg: 79.1 }]);
  await tracker.openEntryScreen();
  await tracker.log("82.1", "2026-07-15");
  expect(await tracker.entriesOn("2026-07-15")).toMatchObject([{ weight_kg: 82.1 }]);
});

test("The future stays closed", async ({ tracker }) => {
  await tracker.openEntryScreen();
  const before = await tracker.captureUniverse();
  await tracker.page.locator("#entry-date").evaluate((input: HTMLInputElement) => input.removeAttribute("max"));
  await tracker.log("82.0", "2026-07-25");
  await expect(tracker.feedback()).toHaveText("Future dates cannot be logged.");
  assertStateDelta(before, await tracker.captureUniverse(), {});
});

test("Past-day validation matches today's rules", async ({ tracker }) => {
  await tracker.seed([{ day: "2026-07-18", kg: 82.7 }]);
  await tracker.openEntryScreen();
  const before = await tracker.captureUniverse();
  await tracker.log("8.2", "2026-07-18");
  await expect(tracker.feedback()).toHaveText("The value must be between 30.0 and 250.0 kg.");
  assertStateDelta(before, await tracker.captureUniverse(), {});
});

test("Saving the same value again changes nothing", async ({ tracker }) => {
  await tracker.seed([{ day: "2026-07-19", kg: 82.4 }]);
  await tracker.openEntryScreen();
  const before = await tracker.captureUniverse();
  await tracker.log("82.4", "2026-07-19");
  assertStateDelta(before, await tracker.captureUniverse(), {
    entries: satisfying((after) => expect(after.map((e) => [e.day, e.weight_kg])).toEqual(before.entries.map((e) => [e.day, e.weight_kg]))),
    report: satisfying((after) => expect(after.entry_logged_count).toBe(before.report.entry_logged_count + 1)),
  });
});

test("A phone already in tomorrow may log its new day", async ({ tracker }) => {
  await tracker.setToday("2026-07-22");
  await tracker.openEntryScreen();
  await tracker.log("82.4", "2026-07-22");
  expect(await tracker.entriesOn("2026-07-22")).toMatchObject([{ weight_kg: 82.4 }]);
});

test("A date two days ahead is rejected even from a skewed phone", async ({ tracker }) => {
  await tracker.setToday("2026-07-22");
  await tracker.openEntryScreen();
  const before = await tracker.captureUniverse();
  await tracker.page.locator("#entry-date").evaluate((input: HTMLInputElement) => input.removeAttribute("max"));
  await tracker.log("82.4", "2026-07-24");
  await expect(tracker.feedback()).toHaveText("Future dates cannot be logged.");
  assertStateDelta(before, await tracker.captureUniverse(), {});
});

test("An unrecognisable date is rejected safely", async ({ tracker }) => {
  await tracker.openEntryScreen();
  const before = await tracker.captureUniverse();
  await tracker.page.locator("#entry-date").evaluate((input: HTMLInputElement) => {
    input.type = "text";
    input.value = "someday-soon";
  });
  await tracker.page.locator("#weight").fill("82.4");
  await tracker.page.locator("form button[type=submit]").click();
  await expect(tracker.feedback()).toHaveText("The date is not recognisable.");
  assertStateDelta(before, await tracker.captureUniverse(), {});
});
