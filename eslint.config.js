import js from '@eslint/js'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import globals from 'globals'
import tseslint from 'typescript-eslint'
import { globalIgnores } from 'eslint/config'

export default tseslint.config([
  // web/ is the standalone Next.js app with its own ESLint setup (Web CI runs it);
  // linting it here crashes — root ESLint 10 resolves web's react plugins, whose
  // context API is incompatible.
  globalIgnores(['dist', 'src-tauri/target', 'src-tauri/gen', 'coverage', 'web']),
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
