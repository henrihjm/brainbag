// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import bcrypt from "bcryptjs";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "../src/generated/prisma/client";
import type { Role } from "../src/generated/prisma/enums";

// Demo seed for the brainbag admin dashboard (v1 spec seed contract):
// one ADMIN + one STAFF user with bcrypt-hashed passwords, ~120 demo
// knowledge entries spread across the last 26 weeks with tags, and a
// handful of entry.create audit events so no view is born empty.
//
// Idempotent: every record has a deterministic id and is written with
// upsert, so re-running `prisma db seed` is a no-op.
//
// Demo credentials (local development only):
//   admin@brainbag.dev  / admin-brainbag-demo  (ADMIN)
//   staff@brainbag.dev  / staff-brainbag-demo  (STAFF)

const prisma = new PrismaClient({
  adapter: new PrismaBetterSqlite3({ url: "file:./prisma/dev.db" }),
});

const SEED_USERS: Array<{
  id: string;
  email: string;
  name: string;
  role: Role;
  password: string;
}> = [
  {
    id: "user_admin",
    email: "admin@brainbag.dev",
    name: "Henri (Admin)",
    role: "ADMIN",
    password: "admin-brainbag-demo",
  },
  {
    id: "user_staff",
    email: "staff@brainbag.dev",
    name: "Staff Demo",
    role: "STAFF",
    password: "staff-brainbag-demo",
  },
];

const TAGS = [
  "research",
  "meetings",
  "ideas",
  "references",
  "interviews",
  "decisions",
  "todos",
  "insights",
] as const;

const TOPICS = [
  "onboarding flow",
  "search relevance",
  "tag taxonomy",
  "import pipeline",
  "offline sync",
  "permissions model",
  "knowledge graph",
  "digest emails",
  "mobile capture",
  "duplicate detection",
  "full-text indexing",
  "sharing controls",
] as const;

const ENTRY_KINDS = [
  "Meeting notes",
  "Research digest",
  "Idea sketch",
  "Interview summary",
  "Decision record",
] as const;

const WEEKS = 26;
const ENTRY_COUNT = 120;

// Deterministic PRNG so every seed run produces the same distribution.
function lcg(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return (state - 1) / 2147483646;
  };
}

async function seedUsers() {
  for (const u of SEED_USERS) {
    const passwordHash = await bcrypt.hash(u.password, 10);
    await prisma.user.upsert({
      where: { id: u.id },
      // Rerunning the seed must not clobber a possibly changed password.
      update: {},
      create: {
        id: u.id,
        email: u.email,
        name: u.name,
        role: u.role,
        passwordHash,
      },
    });
  }
}

async function seedTags() {
  for (const name of TAGS) {
    await prisma.tag.upsert({
      where: { name },
      update: {},
      create: { id: `tag_${name}`, name },
    });
  }
}

async function seedEntries() {
  const rand = lcg(42);
  const now = new Date();
  const staffId = SEED_USERS[1].id;
  const adminId = SEED_USERS[0].id;

  for (let i = 1; i <= ENTRY_COUNT; i++) {
    const id = `entry_${String(i).padStart(4, "0")}`;
    // Bias creation dates toward recent weeks so the heatmap tapers off
    // into the past, like a real accumulating knowledge base.
    const daysAgo = Math.floor(Math.pow(rand(), 1.4) * WEEKS * 7);
    const createdAt = new Date(now);
    createdAt.setDate(createdAt.getDate() - daysAgo);
    createdAt.setHours(8 + Math.floor(rand() * 10), Math.floor(rand() * 60), 0, 0);

    const topic = TOPICS[i % TOPICS.length];
    const kind = ENTRY_KINDS[i % ENTRY_KINDS.length];
    const title = `${kind} — ${topic} (#${i})`;
    const content = [
      `${kind} on ${topic}, captured on ${createdAt.toISOString().slice(0, 10)}.`,
      `Key points: context gathered from the team, open questions listed,`,
      `and follow-ups assigned. This is seeded demo content for entry #${i}.`,
    ].join(" ");
    const authorId = rand() < 0.7 ? staffId : adminId;
    const status = rand() < 0.1 ? "ARCHIVED" : "ACTIVE";

    await prisma.knowledgeEntry.upsert({
      where: { id },
      update: {},
      create: { id, title, content, authorId, status, createdAt, updatedAt: createdAt },
    });

    // 1–3 distinct tags per entry.
    const tagCount = 1 + Math.floor(rand() * 3);
    const picked = new Set<string>();
    while (picked.size < tagCount) {
      picked.add(TAGS[Math.floor(rand() * TAGS.length)]);
    }
    for (const tagName of picked) {
      await prisma.entryTag.upsert({
        where: { entryId_tagId: { entryId: id, tagId: `tag_${tagName}` } },
        update: {},
        create: { entryId: id, tagId: `tag_${tagName}` },
      });
    }

    // Recent entries also get an entry.create audit event so the audit
    // view demonstrates real data.
    if (daysAgo < 7) {
      await prisma.auditEvent.upsert({
        where: { id: `audit_${id}` },
        update: {},
        create: {
          id: `audit_${id}`,
          actorId: authorId,
          action: "entry.create",
          entity: "KnowledgeEntry",
          entityId: id,
          metadata: JSON.stringify({ title }),
          createdAt,
        },
      });
    }
  }
}

async function main() {
  await seedUsers();
  await seedTags();
  await seedEntries();
  const [users, entries, tags, links, audits] = await Promise.all([
    prisma.user.count(),
    prisma.knowledgeEntry.count(),
    prisma.tag.count(),
    prisma.entryTag.count(),
    prisma.auditEvent.count(),
  ]);
  console.log(
    `Seed complete: ${users} users, ${entries} entries, ${tags} tags, ${links} entry-tags, ${audits} audit events.`,
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
