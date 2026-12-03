// features/replica.feature (new under ADR-016, slice 2). Every scenario runs
// once per provider fake in PROVIDER_FAKES: the provider is a fixture option.
import { expect, PROVIDER_FAKES, test, type ProviderFake } from "./support/replica";

const TODAY = "2026-07-21";

for (const provider of PROVIDER_FAKES) {
  test.describe(provider.name, () => {
    test.use({ provider });
    scenarios(provider);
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
  });
}
