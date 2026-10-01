// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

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
    // server/ (service), brainbag-mcp/ (MCP server), and apps/importer-cli/
    // (brainbag-import) are standalone apps with their own Vitest setups
    // (their CI workflows run them); do not run their tests from the root
    // suite.
    exclude: [...configDefaults.exclude, 'server/**', 'brainbag-mcp/**', 'apps/importer-cli/**'],
  },
})
