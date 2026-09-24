import { defineConfig } from "vitest/config";

// Plain Node environment — the capture pipeline is a local CLI with no DOM
// and no network in its test surface.
export default defineConfig({
  test: {
    environment: "node",
  },
});
