import react from '@vitejs/plugin-react'
import { configDefaults } from 'vitest/config'
import { defineConfig } from 'vite'
import { vaultDevServer } from './vault-dev-server'

// Tauri expects a fixed dev port and no screen clearing (it hides terminal output).
export default defineConfig({
  plugins: [
    react(),
    // Read-only vault backend for plain-browser mode (same contract as Tauri IPC).
    vaultDevServer(),
  ],
  clearScreen: false,
  server: {
    port: 5173,
    strictPort: true,
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './src/setupTests.ts',
    // web/ is the standalone Next.js app with its own Vitest setup (Web CI runs it);
    // do not run its tests from the root suite.
    exclude: [...configDefaults.exclude, 'web/**'],
  },
})
