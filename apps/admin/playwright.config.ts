import { defineConfig, devices } from "@playwright/test";

// E2E for the auth spine. The server runs the production build
// (`pnpm start`) against the seeded SQLite database — CI runs
// `pnpm build && pnpm prisma migrate deploy && pnpm prisma db seed`
// before this (see .github/workflows/admin.yml); locally run the same.
const PORT = 3100;

export default defineConfig({
  testDir: "./tests/e2e",
  workers: 1,
  fullyParallel: false,
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
  },
  webServer: {
    command: "pnpm start",
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      ...process.env,
      PORT: String(PORT),
      // Local/e2e-only fallback for the JWT signing secret; production
      // supplies a real AUTH_SECRET.
      AUTH_SECRET: process.env.AUTH_SECRET ?? "brainbag-e2e-local-secret",
      AUTH_TRUST_HOST: "true",
    },
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
