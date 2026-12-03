// features/milestone-1-log-todays-weight.feature
import { expect, test } from "./support/tracker";
import { assertStateDelta, satisfying } from "./support/state-delta";

test.beforeEach(async ({ tracker }) => {
  await tracker.setToday("2026-07-21");
  await tracker.openEntryScreen();
});

test("An implausible typo is caught before it pollutes the record", async ({ tracker }) => {
  const before = await tracker.captureUniverse();
  await tracker.log("824");
  await expect(tracker.feedback()).toHaveText("The value must be between 30.0 and 250.0 kg.");
  assertStateDelta(before, await tracker.captureUniverse(), {});
  await expect(tracker.page.locator("#weight")).toHaveValue("824");
});

for (const raw of ["29.9", "250.1", "824", "8.2"]) {
  test(`Values outside the plausible range are rejected: ${raw}`, async ({ tracker }) => {
    const before = await tracker.captureUniverse();
    await tracker.log(raw);
    await expect(tracker.feedback()).toHaveText("The value must be between 30.0 and 250.0 kg.");
    assertStateDelta(before, await tracker.captureUniverse(), {});
  });
}

for (const raw of ["30.0", "250.0"]) {
  test(`Values at the edge of plausibility are accepted: ${raw}`, async ({ tracker }) => {
    await tracker.log(raw);
    await expect(tracker.feedback()).toHaveText(`Saved: ${raw} kg — Tue 21 Jul`);
    expect(await tracker.entriesOn("2026-07-21")).toMatchObject([{ weight_kg: Number(raw) }]);
  });
}

for (const raw of ["81.234", "82.45"]) {
  test(`A finer-than-scale value is rejected rather than silently rounded: ${raw}`, async ({ tracker }) => {
    const before = await tracker.captureUniverse();
    await tracker.log(raw);
    await expect(tracker.feedback()).toHaveText("The value is finer than the 0.1 kg scale.");
    assertStateDelta(before, await tracker.captureUniverse(), {});
  });
}

test("Something that is not a weight is rejected safely", async ({ tracker }) => {
  const before = await tracker.captureUniverse();
  await tracker.log("eighty two");
  await expect(tracker.feedback()).toHaveText("That is not a weight.");
  assertStateDelta(before, await tracker.captureUniverse(), {});
});

test("Empty submit does nothing destructive", async ({ tracker }) => {
  const before = await tracker.captureUniverse();
  await tracker.log("");
  await expect(tracker.feedback()).toHaveText("A weight is required.");
  assertStateDelta(before, await tracker.captureUniverse(), {});
});

test("Re-saving today replaces rather than duplicates", async ({ tracker }) => {
  await tracker.log("82.4");
  await tracker.log("82.1");
  expect(await tracker.entriesOn("2026-07-21")).toMatchObject([{ weight_kg: 82.1 }]);
});

test("A confirmed save survives a restart", async ({ tracker }) => {
  await tracker.log("82.4");
  await tracker.reload();
  expect(await tracker.entriesOn("2026-07-21")).toMatchObject([{ weight_kg: 82.4 }]);
});

test("A log just after midnight belongs to the phone's new day", async ({ tracker }) => {
  await tracker.setToday("2026-07-22", "00:05");
  await tracker.openEntryScreen();
  const before = await tracker.captureUniverse();
  await tracker.log("82.4");
  assertStateDelta(before, await tracker.captureUniverse(), {
    entries: satisfying((after) => expect(after).toMatchObject([{ day: "2026-07-22", weight_kg: 82.4 }])),
    report: satisfying((after) => expect(after.entry_logged_count).toBe(1)),
  });
});
