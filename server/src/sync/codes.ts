// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { randomUUID } from 'node:crypto';

import { and, eq, gt, sql } from 'drizzle-orm';

import type { Db } from '../db';
import { oneTimeCodes } from '../db/schema';

/**
 * Single-use email sign-in codes — spec (art_bnlQPtx5).
 *
 * The plaintext code exists only in the outbound email (or the SMTP-less
 * server-log fallback); this module stores and matches its sha256 hash.
 * Consumption is single-use by construction: the expiry/consumed check and
 * the consumedAt write run inside one transaction, so two verifications of
 * the same code cannot both succeed. Expiry length and rate-limit thresholds
 * are route policy; this module provides the mechanics and the counters.
 */

export interface OneTimeCodeRecord {
  id: string;
  email: string;
  requestIp: string | null;
  createdAt: Date;
  expiresAt: Date;
  consumedAt: Date | null;
}

function toRecord(
  row: typeof oneTimeCodes.$inferSelect,
  overrides: Partial<OneTimeCodeRecord> = {},
): OneTimeCodeRecord {
  return {
    id: row.id,
    email: row.email,
    requestIp: row.requestIp,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    consumedAt: row.consumedAt,
    ...overrides,
  };
}

export const codeRepo = {
  /** Record a newly issued code. Callers pass the hash, never the plaintext. */
  async issue(
    db: Db,
    input: {
      email: string;
      codeHash: string;
      requestIp?: string;
      expiresAt: Date;
    },
  ): Promise<OneTimeCodeRecord> {
    const [row] = await db
      .insert(oneTimeCodes)
      .values({
        id: randomUUID(),
        email: input.email,
        codeHash: input.codeHash,
        requestIp: input.requestIp ?? null,
        createdAt: new Date(),
        expiresAt: input.expiresAt,
      })
      .returning();
    return toRecord(row);
  },

  /**
   * Consume a code exactly once. Returns the consumed record, or null when
   * the hash is unknown, the code already consumed, or the code expired —
   * the caller cannot distinguish these, and should not have to.
   */
  async consume(
    db: Db,
    codeHash: string,
    now: Date = new Date(),
  ): Promise<OneTimeCodeRecord | null> {
    return db.transaction((tx) => {
      const [row] = tx
        .select()
        .from(oneTimeCodes)
        .where(eq(oneTimeCodes.codeHash, codeHash))
        .all();
      if (
        !row ||
        row.consumedAt !== null ||
        row.expiresAt.getTime() <= now.getTime()
      ) {
        return null;
      }
      tx.update(oneTimeCodes)
        .set({ consumedAt: now })
        .where(eq(oneTimeCodes.id, row.id))
        .run();
      return toRecord(row, { consumedAt: now });
    });
  },

  /** Codes issued for this email since `since` — the per-email rate-limit probe. */
  async countRecentByEmail(
    db: Db,
    email: string,
    since: Date,
  ): Promise<number> {
    const [row] = await db
      .select({ count: sql<number>`count(*)` })
      .from(oneTimeCodes)
      .where(
        and(eq(oneTimeCodes.email, email), gt(oneTimeCodes.createdAt, since)),
      );
    return row.count;
  },

  /** Codes issued from this IP since `since` — the per-IP rate-limit probe. */
  async countRecentByIp(
    db: Db,
    requestIp: string,
    since: Date,
  ): Promise<number> {
    const [row] = await db
      .select({ count: sql<number>`count(*)` })
      .from(oneTimeCodes)
      .where(
        and(
          eq(oneTimeCodes.requestIp, requestIp),
          gt(oneTimeCodes.createdAt, since),
        ),
      );
    return row.count;
  },
} as const;
