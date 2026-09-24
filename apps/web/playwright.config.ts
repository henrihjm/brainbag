import { defineConfig, devices } from "@playwright/test";

const PORT = 3000;
const baseURL = `http://127.0.0.1:${PORT}`;
const isCI = Boolean(process.env.CI);

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 2 : 0,
  reporter: isCI ? "github" : "list",
  use: {
    baseURL,
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    // CI builds in a dedicated step; local runs build first so `npm test` is self-sufficient.
    command: isCI ? "npm run start" : "npm run build && npm run start",
    url: `${baseURL}/login`,
    reuseExistingServer: !isCI,
    timeout: 180_000,
    // Placeholder email-delivery credentials so the login surface renders the
    // magic-link method. No real infrastructure is contacted: the send request
    // itself is stubbed per test (tests/e2e/login.spec.ts).
    env: {
      ...process.env,
      RESEND_API_KEY: process.env.RESEND_API_KEY ?? "e2e-placeholder",
      EMAIL_FROM: process.env.EMAIL_FROM ?? "noreply@brainbag.dev",
    },
  },
});
