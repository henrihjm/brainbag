// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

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
  },
});
