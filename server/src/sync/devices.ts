// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { randomUUID } from 'node:crypto';

import { and, desc, eq, isNull } from 'drizzle-orm';

import type { Db } from '../db';
import { devices } from '../db/schema';

/**
 * Device registry for hosted sync — spec (art_bnlQPtx5).
 *
 * One `bgs_` token per device, hashed at rest, revoked individually with no
 * grace window. Plaintext tokens never reach this module: callers hash them
 * (sha256 hex) and store or look up by hash only. Every query is scoped by
 * the caller's user id — listing or revoking another user's device is simply
 * "not found", never an effect.
 */

export interface DeviceRecord {
  id: string;
  userId: string;
  name: string;
  createdAt: Date;
  lastSeenAt: Date | null;
  revokedAt: Date | null;
}

function toRecord(row: typeof devices.$inferSelect): DeviceRecord {
  return {
    id: row.id,
    userId: row.userId,
    name: row.name,
    createdAt: row.createdAt,
    lastSeenAt: row.lastSeenAt,
    revokedAt: row.revokedAt,
  };
}

export const deviceRepo = {
  /** Mint a device row from an already-hashed token. Returns the stored record only. */
  async create(
    db: Db,
    input: { userId: string; name: string; tokenHash: string },
  ): Promise<DeviceRecord> {
    const [row] = await db
      .insert(devices)
      .values({
        id: randomUUID(),
        userId: input.userId,
        name: input.name,
        tokenHash: input.tokenHash,
        createdAt: new Date(),
      })
      .returning();
    return toRecord(row);
  },

  /** Every device registered by this user, newest first — including revoked ones. */
  async list(db: Db, userId: string): Promise<DeviceRecord[]> {
    const rows = await db
      .select()
      .from(devices)
      .where(eq(devices.userId, userId))
      .orderBy(desc(devices.createdAt));
    return rows.map(toRecord);
  },

  /**
   * Resolve a token hash to its live device. Revoked devices resolve to
   * null: the very next request after revocation is a 401 at the route
   * layer — no grace window.
   */
  async findByTokenHash(
    db: Db,
    tokenHash: string,
  ): Promise<DeviceRecord | null> {
    const [row] = await db
      .select()
      .from(devices)
      .where(eq(devices.tokenHash, tokenHash));
    if (!row || row.revokedAt !== null) return null;
    return toRecord(row);
  },

  /** Record activity on a device (lastSeenAt drives the device list in the UI). */
  async touch(db: Db, id: string): Promise<void> {
    await db
      .update(devices)
      .set({ lastSeenAt: new Date() })
      .where(eq(devices.id, id));
  },

  /**
   * Revoke one of the caller's own devices. Returns false when the id is
   * unknown, already revoked, or owned by someone else — scoping the delete
   * by `userId` is what makes cross-user revocation impossible.
   */
  async revoke(db: Db, userId: string, id: string): Promise<boolean> {
    const result = await db
      .update(devices)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(devices.id, id),
          eq(devices.userId, userId),
          isNull(devices.revokedAt),
        ),
      );
    return result.changes > 0;
  },
} as const;
