// E2E harness config: drives the real `brainbag serve` binary (via
// e2e/serve.mjs as the webServer) against the committed fixture store.
// Gates per the spec's verification table: per-page screenshot baselines at
// 1280 px, axe-core with zero WCAG 2.1 AA violations, a keyboard-only pass,
// and graph reduced-motion / accessible-list checks.
import { defineConfig } from "@playwright/test";

const port = Number(process.env.BB_E2E_PORT ?? 7788);

export default defineConfig({
  testDir: "./e2e",
  testMatch: /.*\.spec\.ts/,
  // One worker: tests share one server + store, and the screenshot suite
  // re-normalizes the store before capturing (see screenshots.spec.ts).
  workers: 1,
  forbidOnly: !!process.env.CI,
  timeout: 30_000,
  reporter: process.env.CI
    ? [["line"], ["html", { open: "never" }]]
    : [["html", { open: "never" }]],
  outputDir: "./test-results",
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    viewport: { width: 1280, height: 720 },
    colorScheme: "light",
    timezoneId: "UTC",
    locale: "en-US",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  expect: {
    toHaveScreenshot: {
      // Tight tolerance: ~460px of a 1280x720 page (0.05%) absorbs cross-machine
      // antialiasing noise but any real text/layout change (a word of text is
      // ~1k+ px) trips the gate. Proven: a seeded low-contrast header word
      // fails this gate.
      maxDiffPixelRatio: 0.0005,
      animations: "disabled",
      caret: "hide",
    },
  },
  webServer: {
    command: "node ./e2e/serve.mjs",
    url: `http://127.0.0.1:${port}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
    stdout: "pipe",
    stderr: "pipe",
  },
});
