// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

const raycast = require("@raycast/eslint-config");

module.exports = [
  ...raycast,
  {
    ignores: ["node_modules/**", "build/**", "dist/**", "raycast-env.d.ts"],
  },
  {
    // This file is CommonJS by necessity — require() here is not a code smell.
    files: ["eslint.config.js"],
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
];
