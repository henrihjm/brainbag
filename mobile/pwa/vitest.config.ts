import { defineConfig } from 'vitest/config'

// Colocated tests under src/, jsdom for React Testing Library — same shape as
// the root app's vitest setup, scoped to this package. globals: true lets RTL
// auto-cleanup fire between tests; tests still import explicitly.
export default defineConfig({
  test: {
    environment: 'jsdom',
    setupFiles: './src/setupTests.ts',
    globals: true,
  },
})
