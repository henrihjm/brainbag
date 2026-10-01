// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

/**
 * Per-user knowledge graph — spec §1 (art_UUhsa7gz), verbatim.
 *
 * Every knowledge row carries `user_id`; entity names are unique per user,
 * not globally. Isolation is a column filter enforced by the identity layer,
 * never a file path.
 */

export const users = sqliteTable('users', {
  id: text('id').primaryKey(), // uuid
  email: text('email').notNull().unique(), // unique, lowercased
  passwordHash: text('password_hash').notNull(), // argon2id
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
});

export const sessions = sqliteTable('sessions', {
  id: text('id').primaryKey(), // random 32-byte, hashed at rest
  userId: text('user_id')
    .notNull()
    .references(() => users.id),
  expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
});

export const apiTokens = sqliteTable('api_tokens', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id),
  name: text('name').notNull(), // "Cursor laptop", "Claude Code"
  tokenHash: text('token_hash').notNull(), // sha256 of the secret; plaintext shown once
  lastUsedAt: integer('last_used_at', { mode: 'timestamp' }),
  revokedAt: integer('revoked_at', { mode: 'timestamp' }),
});

export const entities = sqliteTable(
  'entities',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    name: text('name').notNull(),
    entityType: text('entity_type').notNull(), // "person", "project", ...
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  },
  (t) => [uniqueIndex('entities_user_name').on(t.userId, t.name)],
);

export const observations = sqliteTable('observations', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id),
  entityId: text('entity_id')
    .notNull()
    .references(() => entities.id),
  content: text('content').notNull(),
});

export const relations = sqliteTable('relations', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id),
  fromEntityId: text('from_entity_id')
    .notNull()
    .references(() => entities.id),
  toEntityId: text('to_entity_id')
    .notNull()
    .references(() => entities.id),
  relationType: text('relation_type').notNull(), // directed, active voice
});

// ---------------------------------------------------------------------------
// Optional hosted sync — spec (art_bnlQPtx5)
//
// One `bgs_` device token per device (hashed at rest, revoked individually),
// single-use email codes for sign-in, and per-file versioned metadata for the
// sync store. Every row is scoped by `user_id`, like the graph tables above;
// the sync data access layer (src/sync) is the only writer.
// ---------------------------------------------------------------------------

/** A device allowed to sync: one plaintext `bgs_` token, shown exactly once. */
export const devices = sqliteTable(
  'devices',
  {
    id: text('id').primaryKey(), // uuid
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    name: text('name').notNull(), // "studio Mac", set at sign-in, editable later
    tokenHash: text('token_hash').notNull(), // sha256 of the bgs_ token; plaintext never stored
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
    lastSeenAt: integer('last_seen_at', { mode: 'timestamp' }),
    revokedAt: integer('revoked_at', { mode: 'timestamp' }),
  },
  (t) => [uniqueIndex('devices_token_hash').on(t.tokenHash)],
);

/**
 * Single-use email sign-in codes. The plaintext code exists only in the
 * outbound email (or the SMTP-less server-log fallback); lookups go through
 * the hash. `request_ip` backs the per-IP rate limit alongside the per-email
 * one.
 */
export const oneTimeCodes = sqliteTable(
  'one_time_codes',
  {
    id: text('id').primaryKey(), // uuid
    email: text('email').notNull(), // lowercased at issue time
    codeHash: text('code_hash').notNull(), // sha256 of the code
    requestIp: text('request_ip'),
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
    expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(), // 15 minutes after issue
    consumedAt: integer('consumed_at', { mode: 'timestamp' }), // set on verify; single-use
  },
  (t) => [
    uniqueIndex('one_time_codes_code_hash').on(t.codeHash),
    index('one_time_codes_email_created').on(t.email, t.createdAt),
    index('one_time_codes_ip_created').on(t.requestIp, t.createdAt),
  ],
);

/**
 * Versioned metadata for every synced path. File bodies live as plain
 * content-addressed Markdown files under DATA_DIR (see src/sync); this table
 * is the versioned truth the manifest protocol reads. Tombstones keep the
 * row with `deleted: true` and a null hash for 90 days so other devices
 * learn of the deletion; `version` is per-file monotonic and never reused,
 * `seq` is a per-user cursor for incremental manifests.
 */
export const syncFiles = sqliteTable(
  'sync_files',
  {
    id: text('id').primaryKey(), // uuid
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    path: text('path').notNull(), // store-relative, POSIX separators
    hash: text('hash'), // sha256 of contents; null on tombstones
    version: integer('version').notNull(), // per-file, monotonic, never reused
    seq: integer('seq').notNull(), // per-user manifest cursor, monotonic
    deleted: integer('deleted', { mode: 'boolean' }).notNull().default(false),
    modifiedAt: integer('modified_at', { mode: 'timestamp' }).notNull(), // server clock
  },
  (t) => [
    uniqueIndex('sync_files_user_path_version').on(t.userId, t.path, t.version),
    uniqueIndex('sync_files_user_seq').on(t.userId, t.seq),
  ],
);
