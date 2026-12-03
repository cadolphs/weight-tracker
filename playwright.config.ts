import { defineConfig, devices } from "@playwright/test";

// Seam 1 (ADR-016 testing decisions): the BUILT bundle in a real Chromium,
// driven through its pages, with the clock injected at the composition root
// and a real IndexedDB per test context.
export default defineConfig({
  testDir: "tests/app/acceptance",
  testMatch: /.*\.spec\.ts/,
  fullyParallel: true,
  forbidOnly: !!process.env["CI"],
  retries: process.env["CI"] ? 1 : 0,
  ...(process.env["CI"] ? { workers: 2 } : {}),
  reporter: process.env["CI"] ? [["list"], ["html", { open: "never" }]] : "list",
  timeout: 30_000,
  use: {
    baseURL: "http://localhost:4173/",
    trace: "retain-on-failure",
    timezoneId: "UTC",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    // The acceptance seam stands in for the provider's network; the client
    // ids only have to be present for the attach buttons to be offered.
    command: "npm run build && npm run preview",
    env: {
      VITE_GOOGLE_CLIENT_ID: "acceptance-test-client-id.apps.googleusercontent.com",
      VITE_DROPBOX_APP_KEY: "acceptance-test-app-key",
    },
    url: "http://localhost:4173/",
    reuseExistingServer: !process.env["CI"],
    timeout: 120_000,
  },
});
