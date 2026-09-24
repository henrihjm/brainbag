import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettierConfig from 'eslint-config-prettier';

// Flat config mirroring server/'s shape (flat .mjs, prettier last) without the
// Next.js presets — bot/ is a plain Node toolchain, not a Next app.
export default tseslint.config(
  { ignores: ['node_modules/**', 'dist/**', 'coverage/**'] },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  prettierConfig,
);
