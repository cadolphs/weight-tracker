// features/milestone-2-review-history.feature
import { expect, test } from "./support/tracker";
import { chooseLens, chooseScale, plotted } from "./support/pages";

test.beforeEach(async ({ tracker }) => {
  await tracker.setToday("2026-07-21");
});

test("History is readable at the chosen time scale", async ({ tracker }) => {
  await tracker.seedEveryDay("2026-03-03", "2026-07-21");
  await tracker.openHistory();
  await chooseLens(tracker.page, "raw");
  await chooseScale(tracker.page, "3M");
  const shown = await plotted(tracker.page);
  expect(shown.days[0]).toBe("2026-04-22");
  expect(shown.days.at(-1)).toBe("2026-07-21");
});

test("The full record is one tap away", async ({ tracker }) => {
  await tracker.seedEveryDay("2026-03-03", "2026-07-21");
  await tracker.openHistory();
  await chooseLens(tracker.page, "raw");
  await chooseScale(tracker.page, "ALL");
  const shown = await plotted(tracker.page);
  expect([shown.days[0], shown.days.at(-1)]).toEqual(["2026-03-03", "2026-07-21"]);
});

test("Missing days stay honest gaps", async ({ tracker }) => {
  await tracker.seedSteady(82.3, "2026-03-18", "2026-04-09");
  await tracker.seed([{ day: "2026-04-18", kg: 82.9 }]);
  await tracker.openHistory("?view=raw&scale=ALL");
  const shown = await plotted(tracker.page);
  for (let day = 10; day <= 17; day += 1) expect(shown.days).not.toContain(`2026-04-${day}`);
  expect(shown.days).toContain("2026-04-18");
});

for (const [scale, start] of [["1W", "2026-07-15"], ["1M", "2026-06-22"], ["3M", "2026-04-22"], ["6M", "2026-01-21"], ["1Y", "2025-07-22"]] as const) {
  test(`Each time scale reaches back exactly its window: ${scale}`, async ({ tracker }) => {
    await tracker.seedEveryDay("2025-07-01", "2026-07-21");
    await tracker.openHistory("?view=raw");
    await chooseScale(tracker.page, scale);
    const shown = await plotted(tracker.page);
    expect([shown.days[0], shown.days.at(-1)]).toEqual([start, "2026-07-21"]);
  });
}

test("An empty record invites the first log", async ({ tracker }) => {
  await tracker.openHistory("?view=raw&scale=ALL");
  await expect(tracker.page.locator("#empty-invite")).toBeVisible();
  await expect(tracker.page.locator("#empty-invite")).toHaveText("No entries yet — log your first weight.");
});

test("A single entry is still a readable record", async ({ tracker }) => {
  await tracker.seed([{ day: "2026-07-21", kg: 82.4 }]);
  await tracker.openHistory("?view=raw&scale=1W");
  expect((await plotted(tracker.page)).days).toEqual(["2026-07-21"]);
});

test("The history is ready without a wait", async ({ tracker }) => {
  await tracker.seedEveryDay("2026-05-01", "2026-07-21");
  const started = Date.now();
  await tracker.openHistory("?scale=3M");
  await plotted(tracker.page);
  expect(Date.now() - started).toBeLessThan(2000);
});
