// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import js from '@eslint/js'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import globals from 'globals'
import tseslint from 'typescript-eslint'
import { globalIgnores } from 'eslint/config'

export default tseslint.config([
  // apps/web/ (web app), apps/admin/ (admin dashboard), server/ (service),
  // brainbag-mcp/ (MCP server), local-api/ (loopback note API), bench/
  // (Python recall harness — linted by ruff, no ESLint config of its own),
  // apps/importer-cli/ (brainbag-import), and extensions/ (Raycast, Alfred)
  // are standalone apps with their own setups (their CI workflows run
  // them); linting them here crashes — root ESLint 10 resolves their
  // nested configs, whose imports don't exist in the root install.
  globalIgnores(['dist', 'src-tauri/target', 'src-tauri/gen', 'coverage', 'server', 'apps/web', 'apps/admin', 'brainbag-mcp', 'local-api', 'bench', 'apps/importer-cli', 'extensions']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    rules: {
      // `_`-prefixed parameters are intentionally unused (e.g. adapter methods
      // whose backend ignores a handler until a later PR wires it).
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
])
