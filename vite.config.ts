import react from '@vitejs/plugin-react'
import { configDefaults } from 'vitest/config'
import { defineConfig } from 'vite'

// Tauri expects a fixed dev port and no screen clearing (it hides terminal output).
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 5173,
    strictPort: true,
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './src/setupTests.ts',
    // server/ (service) is a standalone app with its own Vitest setup (its CI
    // workflow runs it); do not run its tests from the root suite.
    exclude: [...configDefaults.exclude, 'server/**'],
  },
})
