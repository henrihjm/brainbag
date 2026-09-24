import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

// Standalone app pattern (see apps/web, server/, brainbag-mcp/): extension/
// owns its ESLint setup; root lint ignores this directory.
export default tseslint.config([
  { ignores: ['.output', '.wxt', 'node_modules'] },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [js.configs.recommended, tseslint.configs.recommended],
    languageOptions: {
      ecmaVersion: 2024,
      globals: { ...globals.browser, ...globals.serviceworker },
    },
    rules: {
      // `_`-prefixed parameters are intentionally unused — mirrors the root
      // ESLint convention.
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
]);
