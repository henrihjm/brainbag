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
    // web/ (app shell) and server/ (service) are standalone apps with their own
    // Vitest setups (their CI workflows run them); do not run their tests from
    // the root suite.
    exclude: [...configDefaults.exclude, 'web/**', 'server/**'],
  },
})
