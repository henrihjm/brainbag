// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { getEnv } from "@/lib/env";

let cached: NodePgDatabase | undefined;

/**
 * The Postgres client backing the auth core, constructed on first use —
 * module-scope construction would run during `next build`'s page-data
 * collection, and the build must stay hermetic with zero configuration.
 * The pg Pool itself connects lazily, so no connection opens until a query.
 */
export function getDb(): NodePgDatabase {
  cached ??= drizzle(new Pool({ connectionString: getEnv().DATABASE_URL }));
  return cached;
}
