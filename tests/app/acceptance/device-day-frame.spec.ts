// features/device-day-frame.feature -- the device IS the clock now, so the
// scenarios read as: the UTC day rolled over while the phone's own day has not.
import { test as base, expect } from "./support/tracker";
import { plotted } from "./support/pages";

const test = base;
test.use({ timezoneId: "America/New_York" });

test.beforeEach(async ({ tracker }) => {
  // 02:00 UTC on 22 July is still the evening of 21 July in New York.
  await tracker.setToday("2026-07-22", "02:00");
});

test("An evening at home is still today", async ({ tracker }) => {
  await tracker.seed([{ day: "2026-07-20", kg: 82.6 }, { day: "2026-07-21", kg: 81.9 }]);
  await tracker.openEntryScreen();
  await expect(tracker.page.locator("#entry-date")).toHaveValue("2026-07-21");
  await expect(tracker.page.locator("#entry-hint")).toHaveText("yesterday: 82.6 kg");
});

test("The raw week does not lose a day at dusk", async ({ tracker }) => {
  await tracker.seedEveryDay("2026-07-15", "2026-07-21");
  await tracker.openHistory("?view=raw&scale=1W");
  expect((await plotted(tracker.page)).days).toEqual(["2026-07-15", "2026-07-16", "2026-07-17", "2026-07-18", "2026-07-19", "2026-07-20", "2026-07-21"]);
});

test("The trend week does not lose a day at dusk", async ({ tracker }) => {
  await tracker.seedEveryDay("2026-07-08", "2026-07-21");
  await tracker.openHistory("?scale=1W");
  const shown = (await plotted(tracker.page)).days;
  expect([shown[0], shown.at(-1), shown.length]).toEqual(["2026-07-15", "2026-07-21", 7]);
});
