// features/walking-skeleton.feature
import { expect, test } from "./support/tracker";

test("Morning weight is captured in seconds and lands in the record", async ({ tracker }) => {
  await tracker.setToday("2026-07-21");
  await tracker.openEntryScreen();
  await tracker.log("82.4");
  await expect(tracker.feedback()).toHaveText("Saved: 82.4 kg — Tue 21 Jul");
  expect(await tracker.entriesOn("2026-07-21")).toMatchObject([{ weight_kg: 82.4 }]);
  await expect(tracker.page.locator("#recent-entries tbody tr").first()).toContainText("Tue 21 Jul");
});
