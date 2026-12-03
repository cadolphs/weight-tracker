// features/replica.feature (new under ADR-016, slice 2). Every scenario runs
// once per provider fake in PROVIDER_FAKES: the provider is a fixture option.
import { attachOn, expect, PROVIDER_FAKES, test, type Device, type ProviderFake } from "./support/replica";

const TODAY = "2026-07-21";

for (const provider of PROVIDER_FAKES) {
  test.describe(provider.name, () => {
    test.use({ provider });
    scenarios(provider);
    moreScenarios(provider);
    convergenceScenarios(provider);
    faultScenarios(provider);
  });
}

function scenarios(provider: ProviderFake): void {
  test("The permission is explained before he grants it", async ({ tracker, settings }) => {
    await tracker.openSettings();
    const explanation = settings.permission();
    await expect(explanation).toBeVisible();
    await expect(explanation).toContainText("only files this app created");
    await expect(explanation).toContainText("weight-tracker.json");
  });

  test("Attaching the replica writes the record as a visible file", async ({ tracker, settings, store }) => {
    await tracker.openEntryScreen();
    await tracker.log("82.4");
    await tracker.openSettings();
    await settings.attachButton().click();
    await expect(settings.state()).toContainText(`attached`);
    await expect(settings.state()).toContainText(provider.name);
    await expect(settings.syncState()).toContainText("succeeded");
    expect(store.file?.name).toBe("weight-tracker.json");
    expect(store.entriesOn(TODAY)).toMatchObject([{ weight_kg: 82.4 }]);
    await tracker.openEntryScreen();
    await expect(tracker.page.locator("#replica-disclosure")).toContainText(`in this browser and in your ${provider.name}`);
  });
}

function providerRequests(store: { requests: string[] }): string[] {
  return [...store.requests];
}

function moreScenarios(provider: ProviderFake): void {
  test("With no replica attached the page never speaks to a provider", async ({ tracker, store }) => {
    const origins = new Set<string>();
    tracker.page.on("request", (request) => origins.add(new URL(request.url()).origin));
    await tracker.openEntryScreen();
    await tracker.log("82.4");
    await tracker.openSettings();
    await tracker.reload();
    expect([...origins]).toEqual(["http://localhost:4173"]);
    expect(providerRequests(store)).toEqual([]);
    for (const origin of provider.origins) expect([...origins]).not.toContain(origin);
  });

  test("Sync on open brings the record from the replica", async ({ tracker, settings, store }) => {
    store.overwriteFile(
      JSON.stringify({
        format_version: 1,
        entries: [{ day: "2026-07-19", weight_kg: 82.6, saved_at: "2026-07-19T06:45:00+00:00", entry_ms: 3100 }],
        events: [{ ts: "2026-07-19T06:45:00+00:00", name: "entry.saved", payload: { date: "2026-07-19", entry_ms: 3100, backdated: false } }],
      }),
    );
    await attachOn({ tracker, settings });
    await tracker.openEntryScreen();
    await expect(tracker.page.locator("#recent-entries tbody tr").first()).toContainText("Sun 19 Jul");
    expect(await tracker.entriesOn("2026-07-19")).toMatchObject([{ weight_kg: 82.6 }]);
    expect((await tracker.kpiReport()).entry_logged_count).toBe(1);
  });

  test("Sync after a save puts the entry in the replica", async ({ tracker, settings, store }) => {
    await attachOn({ tracker, settings });
    await tracker.openEntryScreen();
    await tracker.log("82.4");
    await expect.poll(() => store.entriesOn(TODAY)).toMatchObject([{ weight_kg: 82.4 }]);
  });
}

function recentRows(device: Device) {
  return device.tracker.page.locator("#recent-entries tbody tr");
}

function convergenceScenarios(_provider: ProviderFake): void {
  test("Two devices converge on one record", async ({ tracker, settings, secondDevice }) => {
    const phone = { tracker, settings };
    const laptop = await secondDevice();
    await attachOn(phone);
    await attachOn(laptop);
    await phone.tracker.openEntryScreen();
    await phone.tracker.log("82.4");
    await laptop.tracker.openEntryScreen();
    await laptop.tracker.log("82.6", "2026-07-19");
    for (const device of [phone, laptop]) {
      await device.tracker.openEntryScreen();
      await expect(recentRows(device)).toHaveCount(2);
      await expect(recentRows(device).nth(0)).toContainText("Tue 21 Jul");
      await expect(recentRows(device).nth(1)).toContainText("Sun 19 Jul");
      expect(await device.tracker.entriesOn(TODAY)).toMatchObject([{ weight_kg: 82.4 }]);
      expect(await device.tracker.entriesOn("2026-07-19")).toMatchObject([{ weight_kg: 82.6 }]);
    }
  });

  test("The later save wins across devices", async ({ tracker, settings, secondDevice }) => {
    const phone = { tracker, settings };
    const laptop = await secondDevice();
    await attachOn(phone);
    await attachOn(laptop);
    await phone.tracker.openEntryScreen();
    await phone.tracker.log("82.4");
    await laptop.tracker.setToday(TODAY, "19:02");
    await laptop.tracker.openEntryScreen();
    await laptop.tracker.log("82.1");
    await phone.tracker.openEntryScreen();
    await expect(recentRows(phone).first()).toContainText("82.1");
    expect(await phone.tracker.entriesOn(TODAY)).toMatchObject([{ weight_kg: 82.1, saved_at: "2026-07-21T19:02:00+00:00" }]);
  });

  test("A lost upload heals itself at the next sync", async ({ tracker, settings, secondDevice, store }) => {
    const phone = { tracker, settings };
    const laptop = await secondDevice();
    await attachOn(phone);
    await attachOn(laptop);
    store.dropNextUpload = true;
    await phone.tracker.openEntryScreen();
    await phone.tracker.log("82.4");
    await expect.poll(() => store.dropNextUpload).toBe(false);
    expect(store.entriesOn(TODAY)).toEqual([]);
    await laptop.tracker.openEntryScreen();
    await laptop.tracker.log("82.6", "2026-07-19");
    await expect.poll(() => store.entriesOn("2026-07-19")).toMatchObject([{ weight_kg: 82.6 }]);
    await phone.tracker.openEntryScreen();
    await expect(recentRows(phone)).toHaveCount(2);
    await expect.poll(() => store.entriesOn(TODAY)).toMatchObject([{ weight_kg: 82.4 }]);
    expect(store.entriesOn("2026-07-19")).toMatchObject([{ weight_kg: 82.6 }]);
  });

  test("A save during a sync in flight is never lost", async ({ tracker, settings, store }) => {
    await attachOn({ tracker, settings });
    store.overwriteFile(
      JSON.stringify({
        format_version: 1,
        entries: [{ day: "2026-07-19", weight_kg: 82.6, saved_at: "2026-07-19T06:45:00+00:00", entry_ms: null }],
        events: [],
      }),
    );
    const release = store.holdReads();
    await tracker.openEntryScreen();
    await expect.poll(() => store.pendingReads).toBe(1);
    await tracker.log("82.4");
    await expect(tracker.feedback()).toHaveText("Saved: 82.4 kg — Tue 21 Jul");
    release();
    await expect.poll(() => store.entriesOn(TODAY)).toMatchObject([{ weight_kg: 82.4 }]);
    expect(store.entriesOn("2026-07-19")).toMatchObject([{ weight_kg: 82.6 }]);
    await expect(recentRows({ tracker, settings })).toHaveCount(2);
    expect(await tracker.entriesOn(TODAY)).toMatchObject([{ weight_kg: 82.4 }]);
    expect(await tracker.entriesOn("2026-07-19")).toMatchObject([{ weight_kg: 82.6 }]);
  });

  test("Sync on open reaches the History page", async ({ tracker, settings, secondDevice, store }) => {
    const phone = { tracker, settings };
    const laptop = await secondDevice();
    await attachOn(phone);
    await attachOn(laptop);
    await phone.tracker.openEntryScreen();
    await phone.tracker.log("82.4");
    await expect.poll(() => store.entriesOn(TODAY)).toMatchObject([{ weight_kg: 82.4 }]);
    await laptop.tracker.openHistory();
    await expect(laptop.tracker.page.locator("#history-entries tbody tr").first()).toContainText("Tue 21 Jul");
    await expect(laptop.tracker.page.locator("#history-entries tbody tr").first()).toContainText("82.4");
  });

  test("An offline save lands in the working copy and syncs later", async ({ tracker, settings, store, context }) => {
    await attachOn({ tracker, settings });
    const settingsTab = await context.newPage();
    await settingsTab.goto("/settings/");
    const syncState = settingsTab.locator("#sync-state");
    await tracker.openEntryScreen();
    store.reachable = false;
    await context.setOffline(true);
    await tracker.log("82.4");
    await expect(tracker.feedback()).toHaveText("Saved: 82.4 kg — Tue 21 Jul");
    await expect(syncState).toContainText("could not be reached");
    expect(store.entriesOn(TODAY)).toEqual([]);
    store.reachable = true;
    await context.setOffline(false);
    await expect.poll(() => store.entriesOn(TODAY)).toMatchObject([{ weight_kg: 82.4 }]);
    await expect(syncState).toContainText("succeeded");
  });

  test("A replica file deleted by hand is recreated from the working copy", async ({ tracker, settings, store }) => {
    await attachOn({ tracker, settings });
    await tracker.openEntryScreen();
    await tracker.log("82.4");
    await expect.poll(() => store.entriesOn(TODAY)).toMatchObject([{ weight_kg: 82.4 }]);
    store.deleteFile();
    await tracker.openEntryScreen();
    await expect.poll(() => store.file?.name).toBe("weight-tracker.json");
    expect(store.entriesOn(TODAY)).toMatchObject([{ weight_kg: 82.4 }]);
  });
}

function faultScenarios(_provider: ProviderFake): void {
  test("An unreachable provider never blocks a save", async ({ tracker, settings, store }) => {
    await attachOn({ tracker, settings });
    await tracker.openEntryScreen();
    store.reachable = false;
    await tracker.log("82.4");
    await expect(tracker.feedback()).toHaveText("Saved: 82.4 kg — Tue 21 Jul");
    expect(await tracker.entriesOn(TODAY)).toMatchObject([{ weight_kg: 82.4 }]);
    await tracker.openSettings();
    await expect(settings.syncState()).toContainText("could not be reached");
    await expect(settings.syncState()).toContainText("safe in this browser");
  });

  test("A new morning renews the session without asking", async ({ tracker, settings, store }) => {
    await attachOn({ tracker, settings });
    store.expireSession();
    const asked = store.tokenRequests.length;
    await tracker.openEntryScreen();
    await tracker.log("82.4");
    await expect.poll(() => store.entriesOn(TODAY)).toMatchObject([{ weight_kg: 82.4 }]);
    await tracker.openSettings();
    await expect(settings.syncState()).toContainText("succeeded");
    await expect(settings.signInAgainButton()).toBeHidden();
    expect(store.tokenRequests.slice(asked)).toEqual([""]);
  });

  test("An expired session asks him to sign in again without losing the entry", async ({ tracker, settings, store }) => {
    await attachOn({ tracker, settings });
    store.expireSession();
    store.silentRenewalBlocked = true;
    await tracker.openEntryScreen();
    await tracker.log("82.4");
    await expect(tracker.feedback()).toHaveText("Saved: 82.4 kg — Tue 21 Jul");
    await tracker.openSettings();
    await expect(settings.syncState()).toContainText("session has expired");
    await expect(settings.signInAgainButton()).toBeVisible();
    expect(store.entriesOn(TODAY)).toEqual([]);
    await settings.signInAgainButton().click();
    await expect(settings.syncState()).toContainText("succeeded");
    expect(store.entriesOn(TODAY)).toMatchObject([{ weight_kg: 82.4 }]);
    await expect(settings.signInAgainButton()).toBeHidden();
  });

  test("A replica file that is not a document is left alone", async ({ tracker, settings, store }) => {
    await attachOn({ tracker, settings });
    await tracker.openEntryScreen();
    await tracker.log("82.4");
    await expect.poll(() => store.entriesOn(TODAY)).toMatchObject([{ weight_kg: 82.4 }]);
    store.overwriteFile("a shopping list, not a document");
    await tracker.openEntryScreen();
    await tracker.openSettings();
    await expect(settings.syncState()).toContainText("not a weight-tracker document");
    await expect(settings.syncState()).toContainText("left untouched");
    expect(store.file?.content).toBe("a shopping list, not a document");
    expect(await tracker.entriesOn(TODAY)).toMatchObject([{ weight_kg: 82.4 }]);
  });

  test("Detaching stops the app touching his storage and keeps the working copy", async ({ tracker, settings, store }) => {
    await attachOn({ tracker, settings });
    await tracker.openEntryScreen();
    await tracker.log("82.4");
    await expect.poll(() => store.entriesOn(TODAY)).toMatchObject([{ weight_kg: 82.4 }]);
    await tracker.openSettings();
    await settings.detachButton().click();
    await expect(settings.state()).toHaveText("No replica attached.");
    await expect(settings.attachButton()).toBeVisible();
    const requestsAtDetach = store.requests.length;
    await tracker.openEntryScreen();
    await tracker.log("82.6", "2026-07-19");
    await tracker.openSettings();
    expect(await tracker.entriesOn(TODAY)).toMatchObject([{ weight_kg: 82.4 }]);
    expect(await tracker.entriesOn("2026-07-19")).toMatchObject([{ weight_kg: 82.6 }]);
    expect(store.entriesOn("2026-07-19")).toEqual([]);
    expect(store.requests.slice(requestsAtDetach)).toEqual([]);
  });
}
