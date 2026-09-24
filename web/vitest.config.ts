import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    setupFiles: "./vitest.setup.ts",
    // Playwright specs under e2e/ run in CI's own job, not vitest.
    exclude: ["**/node_modules/**", "e2e/**"],
  },
});
