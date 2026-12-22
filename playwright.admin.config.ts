import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
  outputDir: 'test-results/admin',
  testDir: "./e2e/admin",
  fullyParallel: false,
  workers: 1,
  timeout: 30000,
  use: {
    baseURL: "http://127.0.0.1:4178",
    trace: "retain-on-failure",
    serviceWorkers: "block",
    // Both projects use Chromium. Even an accidental route.continue() in a
    // scenario must never resolve the production API or use a system proxy.
    launchOptions: {
      args: ["--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"],
    },
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    {
      name: "mobile",
      use: { ...devices["iPhone 13"], defaultBrowserType: "chromium" },
    },
  ],
  webServer: {
    command: "node scripts/admin-e2e-server.mjs",
    url: "http://127.0.0.1:4178",
    reuseExistingServer: false,
    timeout: 60000,
  },
});
