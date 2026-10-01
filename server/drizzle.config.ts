// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'sqlite',
  schema: './src/db/schema.ts',
  out: './drizzle',
  dbCredentials: {
    url: process.env.DATABASE_URL ?? './data/brainbag.db',
  },
});
