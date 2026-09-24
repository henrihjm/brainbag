// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";

// Smoke test against the seeded SQLite database: CI runs
// `prisma migrate deploy && prisma db seed` before this suite, so these
// assertions pin the v1 spec's seed contract.
afterAll(async () => {
  await prisma.$disconnect();
});

describe("seeded database", () => {
  it("has one ADMIN and one STAFF user", async () => {
    const users = await prisma.user.findMany();
    expect(users).toHaveLength(2);

    const roles = users.map((u) => u.role).sort();
    expect(roles).toEqual(["ADMIN", "STAFF"]);

    // Passwords are bcrypt-hashed, never stored in plaintext.
    for (const u of users) {
      expect(u.passwordHash).toMatch(/^\$2[aby]\$/);
    }
  });

  it("has ~120 demo entries spread across the last 26 weeks", async () => {
    const entries = await prisma.knowledgeEntry.findMany({
      select: { createdAt: true },
    });
    expect(entries.length).toBeGreaterThanOrEqual(110);
    expect(entries.length).toBeLessThanOrEqual(130);

    const twentySixWeeksAgo = new Date();
    twentySixWeeksAgo.setDate(twentySixWeeksAgo.getDate() - 26 * 7 - 1);
    for (const { createdAt } of entries) {
      expect(createdAt.getTime()).toBeGreaterThanOrEqual(
        twentySixWeeksAgo.getTime(),
      );
    }
  });

  it("has tags attached via the EntryTag join table", async () => {
    const tagCount = await prisma.tag.count();
    expect(tagCount).toBeGreaterThanOrEqual(5);

    // Every entry carries at least one tag, so the join table holds at
    // least as many rows as there are entries (~120).
    const links = await prisma.entryTag.count();
    expect(links).toBeGreaterThanOrEqual(110);
  });

  it("has audit events for recent entries", async () => {
    const audits = await prisma.auditEvent.findMany({
      where: { action: "entry.create", entity: "KnowledgeEntry" },
    });
    expect(audits.length).toBeGreaterThan(0);
  });
});

