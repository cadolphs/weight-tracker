// The acceptance driver for seam 1: the built bundle in Chromium, driven
// through its pages. The only fakes are the two doors the composition root
// offers before boot (window.__weightTrackerHooks): the clock, and a failing
// picture. IndexedDB is real and fresh per browser context.
import { test as base, expect, type BrowserContext, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { addDays } from "../../../../app/core/days";
import type { Document } from "../../../../app/core/document";
import type { KpiReport } from "../../../../app/core/trail";
import type { Entry } from "../../../../app/core/types";

export const DEFAULT_TODAY = "2026-07-21";

export interface Universe extends Record<string, unknown> {
  entries: Entry[];
  report: KpiReport;
}

export interface Seeded {
  day: string;
  kg: number;
  /** A timed morning: an entry.saved event with this duration rides along. */
  entryMs?: number;
}

export function datesBetween(first: string, last: string): string[] {
  const days: string[] = [];
  for (let day = first; day <= last; day = addDays(day, 1)) days.push(day);
  return days;
}

export class Tracker {
  private nowMs: number;

  constructor(readonly page: Page, readonly context: BrowserContext) {
    this.nowMs = Date.UTC(2026, 6, 21, 6, 45);
  }

  // ---- the clock door ------------------------------------------------------

  /** The device's day: a fixed instant at the given UTC time on that day. */
  async setToday(day: string, time = "06:45"): Promise<void> {
    this.nowMs = Date.parse(`${day}T${time}:00Z`);
    await this.installClock();
  }

  async advanceDays(days: number): Promise<void> {
    this.nowMs += days * 86_400_000;
    await this.installClock();
  }

  async installClock(): Promise<void> {
    const nowMs = this.nowMs;
    await this.context.addInitScript((fixedNow: number) => {
      const hooks = (window.__weightTrackerHooks ??= {});
      hooks.clock = { now: () => new Date(fixedNow) };
    }, nowMs);
  }

  /** Move the clock of the page already open (a resumed page on a new morning). */
  async moveOpenPageTo(day: string, time = "06:45"): Promise<void> {
    this.nowMs = Date.parse(`${day}T${time}:00Z`);
    await this.installClock();
    await this.page.evaluate((fixedNow: number) => {
      window.__weightTrackerHooks!.clock = { now: () => new Date(fixedNow) };
    }, this.nowMs);
  }

  /** ADR-014's one fault door: the picture fails from the next page open on. */
  async breakPicture(): Promise<void> {
    await this.context.addInitScript(() => {
      const hooks = (window.__weightTrackerHooks ??= {});
      hooks.pictureOf = () => {
        throw new Error("trend computation is failing");
      };
    });
  }

  // ---- pages ---------------------------------------------------------------

  async openEntryScreen(): Promise<void> {
    await this.page.goto("/");
    await this.ready(this.page);
  }

  async openHistory(query = ""): Promise<void> {
    await this.page.goto(`/graph/${query}`);
    await this.ready(this.page);
  }

  async openSettings(): Promise<void> {
    await this.page.goto("/settings/");
    await this.ready(this.page);
  }

  async reload(): Promise<void> {
    await this.page.reload();
    await this.ready(this.page);
  }

  private async ready(page: Page): Promise<void> {
    await page.locator("html[data-ready='true']").waitFor({ state: "attached" });
  }

  // ---- the entry flow ------------------------------------------------------

  /** Type a weight (and optionally pick a day) on the open entry screen and save. */
  async log(weight: string, day?: string): Promise<void> {
    if (day !== undefined) {
      await this.page.locator("#entry-date").fill(day);
      await this.page.locator("#entry-date").dispatchEvent("change");
    }
    await this.page.locator("#weight").fill(weight);
    await this.page.locator("form button[type=submit]").click();
    await this.page.locator("#save-feedback").waitFor({ state: "visible" });
  }

  feedback() {
    return this.page.locator("#save-feedback");
  }

  // ---- read-backs through the pages ----------------------------------------

  /** The document, as the person would export it. */
  async exportDocument(): Promise<Document> {
    const settings = await this.context.newPage();
    try {
      await settings.goto("/settings/");
      await this.ready(settings);
      const [download] = await Promise.all([
        settings.waitForEvent("download"),
        settings.locator("#export-document").click(),
      ]);
      const path = await download.path();
      return JSON.parse(await readFile(path!, "utf8")) as Document;
    } finally {
      await settings.close();
    }
  }

  async recordEntries(): Promise<Entry[]> {
    return (await this.exportDocument()).entries;
  }

  async entriesOn(day: string): Promise<Entry[]> {
    return (await this.recordEntries()).filter((entry) => entry.day === day);
  }

  async kpiReport(): Promise<KpiReport> {
    const stats = await this.context.newPage();
    try {
      await stats.goto("/stats/");
      await this.ready(stats);
      return JSON.parse((await stats.locator("#kpi-json").textContent()) ?? "{}") as KpiReport;
    } finally {
      await stats.close();
    }
  }

  async captureUniverse(): Promise<Universe> {
    return { entries: await this.recordEntries(), report: await this.kpiReport() };
  }

  // ---- seeding through the import flow -------------------------------------

  /** Put entries (and timed mornings) into the working copy the way a person
   * would: by importing a document on the settings page. */
  async seed(seeded: Seeded[], events: Document["events"] = []): Promise<void> {
    const document: Document = {
      format_version: 1,
      entries: seeded.map((s) => ({
        day: s.day,
        weight_kg: s.kg,
        saved_at: `${s.day}T06:45:00+00:00`,
        entry_ms: s.entryMs ?? null,
      })),
      events: [
        ...seeded
          .filter((s) => s.entryMs !== undefined)
          .map((s) => ({
            ts: `${s.day}T06:45:00+00:00`,
            name: "entry.saved",
            payload: { date: s.day, entry_ms: s.entryMs ?? null, backdated: false },
          })),
        ...events,
      ],
    };
    await this.importDocument(document);
  }

  async seedSteady(kg: number, first: string, last: string): Promise<void> {
    await this.seed(datesBetween(first, last).map((day) => ({ day, kg })));
  }

  async seedEveryDay(first: string, last: string, kgOf: (index: number) => number = (i) => 82 + ((i * 7) % 10) / 10): Promise<void> {
    await this.seed(datesBetween(first, last).map((day, i) => ({ day, kg: Math.round(kgOf(i) * 10) / 10 })));
  }

  /** Import on a separate settings page; returns the feedback line. */
  async importDocument(document: unknown, fileName = "import.json"): Promise<string> {
    const settings = await this.context.newPage();
    try {
      await settings.goto("/settings/");
      await this.ready(settings);
      return await importOn(settings, document, fileName);
    } finally {
      await settings.close();
    }
  }
}

export async function importOn(settings: Page, document: unknown, fileName = "import.json"): Promise<string> {
  const text = typeof document === "string" ? document : JSON.stringify(document);
  await settings.locator("#import-document").setInputFiles({ name: fileName, mimeType: "application/json", buffer: Buffer.from(text) });
  const feedback = settings.locator("#import-feedback");
  await feedback.waitFor({ state: "visible" });
  return (await feedback.textContent()) ?? "";
}

export const test = base.extend<{ tracker: Tracker }>({
  tracker: async ({ page, context }, use) => {
    const tracker = new Tracker(page, context);
    await tracker.setToday(DEFAULT_TODAY);
    await use(tracker);
  },
});

export { expect };
