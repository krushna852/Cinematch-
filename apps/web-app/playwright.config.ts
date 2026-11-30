import { defineConfig, devices } from "@playwright/test";
import path from "node:path";

// Project-controlled browser cache. Forced (not ??=) because the shell may export a global path owned by another tool.
process.env.PLAYWRIGHT_BROWSERS_PATH = path.resolve(import.meta.dirname, "../../.tools/pw-browsers");

const PORT = 3100; // dedicated CineMatch E2E port (dev server uses 3000)
const ORIGIN = `http://localhost:${PORT}`;
const STORE = `.data/e2e-${Date.now()}.sqlite`; // fresh store per run

export default defineConfig({
  testDir: "./e2e",
  outputDir: "./test-results",
  timeout: 45_000,
  expect: { timeout: 8_000 },
  fullyParallel: true,
  // One worker by default: a prior three-worker Firefox sweep exhausted laptop memory.
  // For the local Chromium-only project, --workers=2 can be used explicitly when RAM allows.
  workers: 1,
  retries: 0,
  reporter: [["list"], ["json", { outputFile: "test-results/results.json" }]],
  use: { baseURL: ORIGIN, trace: "retain-on-failure", ...devices["Desktop Chrome"] },
  projects: [
    { name: "chromium" },
    // Cross-browser compatibility: the user-journey, admin and security specs. Excluded on purpose: pwa (Chromium CDP installability),
    // accessibility (Chromium CDP checks) and security-performance (JS-budget and CLS measurements are Chromium-specific).
    { name: "firefox", use: { ...devices["Desktop Firefox"] }, testIgnore: /(pwa|accessibility|security-performance)\.spec\.ts/ },
    { name: "webkit", use: { ...devices["Desktop Safari"] }, testIgnore: /(pwa|accessibility|security-performance)\.spec\.ts/ },
  ],
  webServer: {
    // Playwright starts and stops only this process tree. Requires a prior `npm run build -w apps/web-app`.
    command: "powershell -NoProfile -ExecutionPolicy Bypass -File ..\\..\\scripts\\node24.ps1 npm run start -w apps/web-app -- -p " + PORT,
    url: `${ORIGIN}/api/health`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      APP_ENV: "development",
      APP_ORIGIN: ORIGIN,
      DATA_MODE: "dev-fixture",
      AUTH_PROVIDER: "dev-mock",
      // Explicit test-only marker: permits many local mock personas per minute during a 337-test sweep.
      // It is never present in production and does not modify real OAuth/OTP limits.
      CINEMATCH_E2E_TEST_SERVER: "1",
      DEV_STORE_PATH: STORE,
    },
  },
});
