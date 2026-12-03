// features/local-working-copy.feature (new under ADR-016)
import { expect, importOn, test } from "./support/tracker";
import { plotted, rowsOf, rowText } from "./support/pages";
import type { Document } from "../../../app/core/document";

const TODAY = "2026-07-21";

test.beforeEach(async ({ tracker }) => {
  await tracker.setToday(TODAY);
});

const otherDevice = (day: string, kg: number, savedAt: string): Document => ({
  format_version: 1,
  entries: [{ day, weight_kg: kg, saved_at: savedAt, entry_ms: 3100 }],
  events: [{ ts: savedAt, name: "entry.saved", payload: { date: day, entry_ms: 3100, backdated: false } }],
});

test("A confirmed save survives a reload", async ({ tracker }) => {
  await tracker.openEntryScreen();
  await tracker.log("82.4");
  await tracker.reload();
  expect(await tracker.entriesOn(TODAY)).toMatchObject([{ weight_kg: 82.4 }]);
  expect(rowText((await rowsOf(tracker.page, "recent-entries"))[0]!)).toBe("Tue 21 Jul — 82.4 kg");
});

test("The trail survives a reload with the record", async ({ tracker }) => {
  await tracker.openEntryScreen();
  await tracker.log("82.4");
  await tracker.reload();
  expect((await tracker.kpiReport()).entry_logged_count).toBe(1);
});

test("Persistent storage is asked for on the first save in this browser, even after an import", async ({ tracker }) => {
  await tracker.context.addInitScript(() => {
    const counting = window as Window & { __persistAsked?: number };
    counting.__persistAsked = 0;
    navigator.storage.persist = async () => {
      counting.__persistAsked = (counting.__persistAsked ?? 0) + 1;
      return true;
    };
  });
  const asked = () => tracker.page.evaluate(() => (window as Window & { __persistAsked?: number }).__persistAsked);
  await tracker.importDocument(otherDevice("2026-07-19", 82.6, "2026-07-19T06:45:00+00:00"));
  await tracker.openEntryScreen();
  await tracker.log("82.4");
  expect(await asked()).toBe(1);
  await tracker.log("82.6", "2026-07-20");
  expect(await asked()).toBe(1);
  await tracker.reload();
  await tracker.log("82.0", "2026-07-18");
  expect(await asked()).toBe(0);
});

test("The app says plainly where the record lives", async ({ tracker }) => {
  await tracker.openEntryScreen();
  const disclosure = tracker.page.locator("#replica-disclosure");
  await expect(disclosure).toBeVisible();
  await expect(disclosure).toContainText("lives only in this browser");
  await expect(disclosure).toContainText("Nothing the makers of this app operate ever holds it");
});

test("Export hands him the whole document", async ({ tracker }) => {
  await tracker.openEntryScreen();
  await tracker.log("82.4");
  await tracker.log("82.6", "2026-07-19");
  const document = await tracker.exportDocument();
  expect(document.format_version).toBe(1);
  expect(document.entries).toMatchObject([
    { day: "2026-07-19", weight_kg: 82.6, saved_at: "2026-07-21T06:45:00+00:00", entry_ms: null },
    { day: "2026-07-21", weight_kg: 82.4, saved_at: "2026-07-21T06:45:00+00:00" },
  ]);
  expect(document.entries[1]!.entry_ms).toBeGreaterThanOrEqual(0);
  expect(document.events.filter((e) => e.name === "entry.saved")).toHaveLength(2);
});

test("Import on a new device restores the record", async ({ tracker }) => {
  const feedback = await tracker.importDocument(otherDevice("2026-07-19", 82.6, "2026-07-19T06:45:00+00:00"));
  expect(feedback).toBe("Imported 1 entry; the record now holds 1 entry (1 new).");
  expect(await tracker.entriesOn("2026-07-19")).toMatchObject([{ weight_kg: 82.6 }]);
  await tracker.openHistory("?scale=ALL");
  expect(await plotted(tracker.page)).toMatchObject({ days: ["2026-07-19"], values: [82.6] });
});

test("Import merges rather than replaces", async ({ tracker }) => {
  await tracker.openEntryScreen();
  await tracker.log("82.4");
  await tracker.importDocument(otherDevice("2026-07-19", 82.6, "2026-07-19T06:45:00+00:00"));
  expect(await tracker.entriesOn(TODAY)).toMatchObject([{ weight_kg: 82.4 }]);
  expect(await tracker.entriesOn("2026-07-19")).toMatchObject([{ weight_kg: 82.6 }]);
});

test("On import, the later save wins the day", async ({ tracker }) => {
  await tracker.openEntryScreen();
  await tracker.log("82.4");
  await tracker.importDocument(otherDevice(TODAY, 82.1, "2026-07-21T19:02:00+00:00"));
  expect(await tracker.entriesOn(TODAY)).toMatchObject([{ weight_kg: 82.1 }]);
});

test("On import, an earlier save never overwrites a later one", async ({ tracker }) => {
  await tracker.openEntryScreen();
  await tracker.log("82.4");
  await tracker.importDocument(otherDevice(TODAY, 82.1, "2026-07-21T05:00:00+00:00"));
  expect(await tracker.entriesOn(TODAY)).toMatchObject([{ weight_kg: 82.4 }]);
});

test("Importing the same document twice changes nothing the second time", async ({ tracker }) => {
  const document = otherDevice("2026-07-19", 82.6, "2026-07-19T06:45:00+00:00");
  await tracker.importDocument(document);
  const before = await tracker.exportDocument();
  const feedback = await tracker.importDocument(document);
  expect(feedback).toBe("Imported 1 entry; the record now holds 1 entry (0 new).");
  expect(await tracker.exportDocument()).toEqual(before);
});

for (const [file, content, reason] of [
  ["a file that is not JSON", "not json at all {", "That file is not a weight-tracker document. Nothing was changed."],
  ["a JSON file that is not a document", { hello: "world" }, "That file is not a weight-tracker document. Nothing was changed."],
  ["a document from a newer format version", { format_version: 2, entries: [], events: [] }, "That document was written by a newer version of the app. Nothing was changed."],
  ["a document with a damaged entry", { format_version: 1, entries: [{ day: "2026-07-19", weight_kg: "heavy", saved_at: "x" }], events: [] }, "That document is damaged and cannot be read. Nothing was changed."],
] as const) {
  test(`A document the app cannot trust is refused with nothing changed: ${file}`, async ({ tracker }) => {
    await tracker.openEntryScreen();
    await tracker.log("82.4");
    const before = await tracker.exportDocument();
    expect(await tracker.importDocument(content)).toBe(reason);
    expect(await tracker.exportDocument()).toEqual(before);
  });
}

test("The settings view offers export, import and the KPI report", async ({ tracker }) => {
  await tracker.openSettings();
  await expect(tracker.page.locator("#export-document")).toBeVisible();
  await expect(tracker.page.locator("#import-document")).toBeAttached();
  await tracker.page.locator("#kpi-report-link").click();
  await expect(tracker.page).toHaveURL(/\/stats\/$/);
  await expect(tracker.page.locator("#kpi-json")).toContainText("entry_logged_count");
});

test("Import works on the settings page the person is looking at", async ({ tracker }) => {
  await tracker.openSettings();
  await expect(tracker.page.locator("#record-summary")).toHaveText("This browser holds 0 entries.");
  await importOn(tracker.page, otherDevice("2026-07-19", 82.6, "2026-07-19T06:45:00+00:00"));
  await expect(tracker.page.locator("#record-summary")).toHaveText("This browser holds 1 entry.");
});

test("The privacy and terms pages are in the bundle", async ({ tracker }) => {
  await tracker.page.goto("/privacy/");
  await expect(tracker.page.locator("main")).toContainText("Nothing the makers of this app operate ever holds your record");
  await tracker.page.goto("/terms/");
  await expect(tracker.page.locator("main")).toContainText("This app is free");
  await expect(tracker.page.locator("main")).toContainText("not medical advice");
  await expect(tracker.page.locator("main")).toContainText("No warranty");
});

test("The manifest offers the raster icons an install prompt needs", async ({ tracker }) => {
  const manifest = await tracker.page.request.get("/manifest.webmanifest");
  expect(manifest.ok()).toBe(true);
  const icons = ((await manifest.json()) as { icons: { src: string; sizes: string; type: string; purpose?: string }[] }).icons;
  expect(icons).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ sizes: "192x192", type: "image/png" }),
      expect.objectContaining({ sizes: "512x512", type: "image/png" }),
      expect.objectContaining({ sizes: "512x512", type: "image/png", purpose: "maskable" }),
    ]),
  );
  for (const icon of icons) expect((await tracker.page.request.get(`/${icon.src.replace(/^\.\//, "")}`)).ok(), icon.src).toBe(true);
});

test("The page loads nothing from anyone but its own origin", async ({ tracker }) => {
  const origins = new Set<string>();
  tracker.page.on("request", (request) => origins.add(new URL(request.url()).origin));
  await tracker.seedEveryDay("2026-07-07", "2026-07-20");
  await tracker.openEntryScreen();
  await expect(tracker.page.locator("#home-graph #chart canvas")).toBeVisible();
  expect([...origins]).toEqual(["http://localhost:4173"]);
  const csp = await tracker.page.locator("meta[http-equiv='Content-Security-Policy']").getAttribute("content");
  expect(csp).toContain("script-src 'self'");
  expect(csp).toContain("default-src 'self'");
});
