import { defineConfig } from "vitest/config";

// The doctor suite is self-contained (node environment, offline fixtures only
// — spec D4), while the root vitest.config.ts pins its include to src/ for the
// Tauri app. This config scopes a separate runner to the doctor tree:
//
//   npx vitest run --config scripts/doctor/vitest.config.ts
//
// so doctor tests never depend on real tooling, a real store, or the network,
// and app tests are never slowed down by doctor fixtures.

export default defineConfig({
  test: {
    include: ["scripts/doctor/**/*.test.ts"],
    environment: "node",
  },
});
