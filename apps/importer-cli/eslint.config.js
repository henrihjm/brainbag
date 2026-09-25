import js from '@eslint/js'
import globals from 'globals'
import tseslint from 'typescript-eslint'

// This package is linted by its own CI workflow (importer-cli.yml); the root
// config ignores apps/importer-cli/ because this nested config's imports are
// not in the root install.
export default tseslint.config([
  { ignores: ['dist'] },
  {
    files: ['**/*.{ts,mjs}'],
    extends: [js.configs.recommended, tseslint.configs.recommended],
    languageOptions: {
      ecmaVersion: 2022,
      globals: { ...globals.node, ...globals.es2022 },
    },
    rules: {
      // `_`-prefixed parameters are intentionally unused (adapter methods,
      // generator placeholders).
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
])
