// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { defineConfig } from "vitest/config";

// The handshake test spawns `node dist/index.js` and performs a real stdio
// round-trip; give child processes room on cold CI runners.
export default defineConfig({
  test: {
    environment: "node",
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
