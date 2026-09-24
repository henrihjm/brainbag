import {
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
