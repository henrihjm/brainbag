// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { defineConfig } from "prisma/config";

// Single-node v1 uses a local SQLite file, so the URL is a literal rather than
// env-driven. When the Postgres swap happens (named escape hatch in the spec),
// switch this to `env("DATABASE_URL")` and move the value into the environment.
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    url: "file:./prisma/dev.db",
  },
});
