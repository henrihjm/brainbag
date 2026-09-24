/**
 * Drizzle schema for the PT knowledge graph.
 *
 * Tables arrive with the schema PR (spec: users, sessions, api_tokens,
 * entities, observations, relations — every row scoped by user_id, entity
 * names unique per user). This file is already wired into drizzle.config.ts,
 * so `npm run db:generate` produces migrations as soon as the first table
 * lands.
 */

// Module marker: drizzle-kit and the db client import this file's schema;
// real tables are added by the schema PR.
export {};
