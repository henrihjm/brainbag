// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig([
  js.configs.recommended,
  ...tseslint.configs.recommended,
  globalIgnores(["dist/**", "coverage/**", "node_modules/**"]),
  {
    rules: {
      // `_`-prefixed parameters are intentionally unused, matching the root
      // config convention.
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },
]);
