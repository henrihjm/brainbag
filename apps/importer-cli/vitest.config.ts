// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    testTimeout: 30_000,
  },
})
