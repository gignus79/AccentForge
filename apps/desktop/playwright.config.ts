import process from "node:process";
import { defineConfig, devices } from "@playwright/test";

const PORT = 1420; // the Vite dev server (vite.config.ts): fixed, Tauri expects it too

/**
 * End-to-end tests run the real UI in a browser against a mocked engine
 * (e2e/fixtures/mockEngine.ts): no Python, no models, no microphone needed.
 */
export default defineConfig({
  testDir: "./e2e",
  outputDir: "./test-results",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: "it-IT",
    trace: "retain-on-failure",
  },
  // The app's window is a WKWebView (Tauri on macOS): WebKit is the engine that matters most.
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
  webServer: {
    command: "pnpm dev",
    url: `http://localhost:${PORT}`,
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
