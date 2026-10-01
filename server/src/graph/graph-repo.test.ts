// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { expect, describe, it } from 'vitest';

import { users } from '../db/schema';
import type { Db } from '../db';
import { createTestDb } from '../db/test-db';

import { EntityNotFoundError, graphRepo } from './graph-repo';
import type { NewEntity } from './types';

/**
 * Conformance + isolation suite for the per-user graph repository — spec
 * criteria 2, 3, and 5 at the layer level (art_UUhsa7gz).
 *
 * Conformance bar: the official memory server's documented edge behaviors
 * (npm `@modelcontextprotocol/server-memory`). Isolation bar: user B sees none
 * of user A's rows through any tool, even when guessing A's entity names.
 *
 * Bootstrap reuses the schema PR's workflow: `createTestDb()` migrates the
 * checked-in `drizzle/` files into an in-memory SQLite database — never a
 * schema push.
 */

function seedUser(db: Db, id: string): string {
  db.insert(users)
    .values({
      id,
      email: `${id}@example.com`,
      passwordHash: 'argon2id$m=65536,t=3,p=4$test$hash',
      createdAt: new Date('2024-09-25T18:00:00Z'),
    })
    .run();
  return id;
}

const HENRI: NewEntity = {
  name: 'Henri',
  entityType: 'person',
  observations: ['Speaks Finnish'],
};
const PT: NewEntity = {
  name: 'PT',
  entityType: 'project',
  observations: ['Hosted at pt.example.com'],
};
const CURSOR: NewEntity = {
  name: 'Cursor',
  entityType: 'tool',
  observations: ['Points at hosted graphs', 'Edits the graph'],
};

/** Seed a three-entity, two-relation graph through the repo itself. */
async function seedGraph(db: Db, userId: string): Promise<void> {
  await graphRepo.createEntities(db, userId, [HENRI, PT, CURSOR]);
  await graphRepo.createRelations(db, userId, [
    { from: 'Henri', to: 'PT', relationType: 'works_on' },
    { from: 'Cursor', to: 'PT', relationType: 'points_at' },
  ]);
}

function byName<T extends { name: string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => a.name.localeCompare(b.name));
}

function byEdge<T extends { from: string; to: string; relationType: string }>(
  rows: T[],
): T[] {
  return [...rows].sort(
    (a, b) =>
      a.from.localeCompare(b.from) ||
      a.to.localeCompare(b.to) ||
      a.relationType.localeCompare(b.relationType),
  );
}

/** Entity names as a sorted list — row order is not part of the contract. */
function names(entities: { name: string }[]): string[] {
  return entities.map((e) => e.name).sort();
}

describe('create_entities', () => {
  it('creates entities with observations and returns only what was added', async () => {
    const db = createTestDb();
    const alice = seedUser(db, 'u-alice');

    const created = await graphRepo.createEntities(db, alice, [HENRI, PT]);

    expect(created).toEqual([
      { name: 'Henri', entityType: 'person', observations: ['Speaks Finnish'] },
      {
        name: 'PT',
        entityType: 'project',
        observations: ['Hosted at pt.example.com'],
      },
    ]);
    const graph = await graphRepo.readGraph(db, alice);
    expect(graph.entities).toHaveLength(2);
  });

  it('ignores names that already exist and returns only the new ones', async () => {
    const db = createTestDb();
    const alice = seedUser(db, 'u-alice');
    await graphRepo.createEntities(db, alice, [PT]);

    const created = await graphRepo.createEntities(db, alice, [
      {
        name: 'PT',
        entityType: 'project',
        observations: ['duplicate — ignored'],
      },
      CURSOR,
    ]);

    expect(created).toEqual([
      {
        name: 'Cursor',
        entityType: 'tool',
        observations: ['Points at hosted graphs', 'Edits the graph'],
      },
    ]);
    const graph = await graphRepo.readGraph(db, alice);
    expect(byName(graph.entities)).toEqual(
      byName([
        {
          name: 'PT',
          entityType: 'project',
          observations: ['Hosted at pt.example.com'],
        },
        {
          name: 'Cursor',
          entityType: 'tool',
          observations: ['Points at hosted graphs', 'Edits the graph'],
        },
      ]),
    );
  });

  it('lets two users each create an entity named "PT" — names are unique per user, not globally', async () => {
    const db = createTestDb();
    const alice = seedUser(db, 'u-alice');
    const bob = seedUser(db, 'u-bob');

    for (const userId of [alice, bob]) {
      const created = await graphRepo.createEntities(db, userId, [PT]);
      expect(created).toHaveLength(1);
    }

    expect((await graphRepo.readGraph(db, alice)).entities).toEqual([
      {
        name: 'PT',
        entityType: 'project',
        observations: ['Hosted at pt.example.com'],
      },
    ]);
    expect((await graphRepo.readGraph(db, bob)).entities).toEqual([
      {
        name: 'PT',
        entityType: 'project',
        observations: ['Hosted at pt.example.com'],
      },
    ]);
  });
});

describe('create_relations', () => {
  it('creates directed relations and returns them', async () => {
    const db = createTestDb();
    const alice = seedUser(db, 'u-alice');
    await graphRepo.createEntities(db, alice, [HENRI, PT]);

    const created = await graphRepo.createRelations(db, alice, [
      { from: 'Henri', to: 'PT', relationType: 'works_on' },
    ]);

    expect(created).toEqual([
      { from: 'Henri', to: 'PT', relationType: 'works_on' },
    ]);
  });

  it('skips exact duplicates — stored and within the batch', async () => {
    const db = createTestDb();
    const alice = seedUser(db, 'u-alice');
    await graphRepo.createEntities(db, alice, [HENRI, PT]);
    await graphRepo.createRelations(db, alice, [
      { from: 'Henri', to: 'PT', relationType: 'works_on' },
    ]);

    const created = await graphRepo.createRelations(db, alice, [
      { from: 'Henri', to: 'PT', relationType: 'works_on' }, // stored duplicate
      { from: 'Henri', to: 'PT', relationType: 'works_on' }, // within-batch duplicate
      { from: 'PT', to: 'Henri', relationType: 'owned_by' }, // new (direction matters)
    ]);

    expect(created).toEqual([
      { from: 'PT', to: 'Henri', relationType: 'owned_by' },
    ]);
    const graph = await graphRepo.readGraph(db, alice);
    expect(byEdge(graph.relations)).toEqual(
      byEdge([
        { from: 'Henri', to: 'PT', relationType: 'works_on' },
        { from: 'PT', to: 'Henri', relationType: 'owned_by' },
      ]),
    );
  });

  it('fails when either endpoint does not exist for the user, persisting nothing', async () => {
    const db = createTestDb();
    const alice = seedUser(db, 'u-alice');
    await graphRepo.createEntities(db, alice, [HENRI]);

    await expect(
      graphRepo.createRelations(db, alice, [
        { from: 'Henri', to: 'PT', relationType: 'works_on' },
      ]),
    ).rejects.toThrow(EntityNotFoundError);

    const graph = await graphRepo.readGraph(db, alice);
    expect(graph.relations).toEqual([]);
  });
});

describe('add_observations', () => {
  it('adds contents and reports added observations per entity', async () => {
    const db = createTestDb();
    const alice = seedUser(db, 'u-alice');
    await graphRepo.createEntities(db, alice, [PT]);

    const result = await graphRepo.addObservations(db, alice, [
      { entityName: 'PT', contents: ['SQLite-backed', 'Drizzle migrations'] },
    ]);

    expect(result).toEqual([
      {
        entityName: 'PT',
        addedObservations: ['SQLite-backed', 'Drizzle migrations'],
      },
    ]);
  });

  it('does not duplicate existing contents and reports only what was added', async () => {
    const db = createTestDb();
    const alice = seedUser(db, 'u-alice');
    await graphRepo.createEntities(db, alice, [PT]);

    await graphRepo.addObservations(db, alice, [
      { entityName: 'PT', contents: ['SQLite-backed'] },
    ]);
    const result = await graphRepo.addObservations(db, alice, [
      {
        entityName: 'PT',
        contents: ['SQLite-backed', 'New fact', 'New fact'],
      },
    ]);

    expect(result).toEqual([
      { entityName: 'PT', addedObservations: ['New fact'] },
    ]);
    const graph = await graphRepo.readGraph(db, alice);
    expect(graph.entities[0]?.observations).toEqual([
      'Hosted at pt.example.com',
      'SQLite-backed',
      'New fact',
    ]);
  });

  it('fails when the entity does not exist, rolling the batch back', async () => {
    const db = createTestDb();
    const alice = seedUser(db, 'u-alice');
    await graphRepo.createEntities(db, alice, [PT]);

    await expect(
      graphRepo.addObservations(db, alice, [
        { entityName: 'PT', contents: ['should roll back'] },
        { entityName: 'Ghost', contents: ['x'] },
      ]),
    ).rejects.toThrow(EntityNotFoundError);

    const graph = await graphRepo.readGraph(db, alice);
    expect(graph.entities[0]?.observations).toEqual([
      'Hosted at pt.example.com',
    ]);
  });
});

describe('delete_entities', () => {
  it('cascades to observations and attached relations', async () => {
    const db = createTestDb();
    const alice = seedUser(db, 'u-alice');
    await seedGraph(db, alice);

    const result = await graphRepo.deleteEntities(db, alice, ['PT']);

    expect(result).toEqual({ notFound: [] });
    const graph = await graphRepo.readGraph(db, alice);
    expect(byName(graph.entities)).toEqual(
      byName([
        {
          name: 'Henri',
          entityType: 'person',
          observations: ['Speaks Finnish'],
        },
        {
          name: 'Cursor',
          entityType: 'tool',
          observations: ['Points at hosted graphs', 'Edits the graph'],
        },
      ]),
    );
    expect(graph.relations).toEqual([]);
  });

  it('reports not-found names without error and leaves everything else alone', async () => {
    const db = createTestDb();
    const alice = seedUser(db, 'u-alice');
    await seedGraph(db, alice);

    const result = await graphRepo.deleteEntities(db, alice, ['PT', 'Ghost']);

    expect(result).toEqual({ notFound: ['Ghost'] });
    const graph = await graphRepo.readGraph(db, alice);
    expect(graph.entities).toHaveLength(2);
  });
});

describe('delete_observations', () => {
  it('removes matching contents and reports how many were deleted', async () => {
    const db = createTestDb();
    const alice = seedUser(db, 'u-alice');
    await seedGraph(db, alice);

    const result = await graphRepo.deleteObservations(db, alice, [
      {
        entityName: 'Cursor',
        observations: ['Edits the graph', 'Not an observation'],
      },
    ]);

    expect(result).toEqual({ deleted: 1 });
    const graph = await graphRepo.readGraph(db, alice);
    expect(
      graph.entities.find((e) => e.name === 'Cursor')?.observations,
    ).toEqual(['Points at hosted graphs']);
  });

  it('deletes nothing without error when the entity or content is missing', async () => {
    const db = createTestDb();
    const alice = seedUser(db, 'u-alice');
    await seedGraph(db, alice);

    const result = await graphRepo.deleteObservations(db, alice, [
      { entityName: 'Ghost', observations: ['x'] },
      { entityName: 'PT', observations: ['never recorded'] },
    ]);

    expect(result).toEqual({ deleted: 0 });
  });
});

describe('delete_relations', () => {
  it('removes matching directed edges and reports how many were deleted', async () => {
    const db = createTestDb();
    const alice = seedUser(db, 'u-alice');
    await seedGraph(db, alice);

    const result = await graphRepo.deleteRelations(db, alice, [
      { from: 'Henri', to: 'PT', relationType: 'works_on' },
      { from: 'Henri', to: 'PT', relationType: 'works_on' }, // already gone
      { from: 'PT', to: 'Henri', relationType: 'works_on' }, // wrong direction
      { from: 'Ghost', to: 'PT', relationType: 'haunts' }, // missing endpoint
    ]);

    expect(result).toEqual({ deleted: 1 });
    const graph = await graphRepo.readGraph(db, alice);
    expect(graph.relations).toEqual([
      { from: 'Cursor', to: 'PT', relationType: 'points_at' },
    ]);
  });
});

describe('read_graph', () => {
  it('returns the caller’s full graph — entities with observations, name-keyed relations', async () => {
    const db = createTestDb();
    const alice = seedUser(db, 'u-alice');
    await seedGraph(db, alice);

    const graph = await graphRepo.readGraph(db, alice);

    expect(byName(graph.entities)).toEqual(
      byName([
        {
          name: 'Henri',
          entityType: 'person',
          observations: ['Speaks Finnish'],
        },
        {
          name: 'PT',
          entityType: 'project',
          observations: ['Hosted at pt.example.com'],
        },
        {
          name: 'Cursor',
          entityType: 'tool',
          observations: ['Points at hosted graphs', 'Edits the graph'],
        },
      ]),
    );
    expect(byEdge(graph.relations)).toEqual(
      byEdge([
        { from: 'Henri', to: 'PT', relationType: 'works_on' },
        { from: 'Cursor', to: 'PT', relationType: 'points_at' },
      ]),
    );
  });

  it('returns an empty graph for a user who has stored nothing', async () => {
    const db = createTestDb();
    const bob = seedUser(db, 'u-bob');

    expect(await graphRepo.readGraph(db, bob)).toEqual({
      entities: [],
      relations: [],
    });
  });
});

describe('search_nodes', () => {
  it('matches entity names, entity types, and observation content, case-insensitively', async () => {
    const db = createTestDb();
    const alice = seedUser(db, 'u-alice');
    await seedGraph(db, alice);

    const byName = await graphRepo.searchNodes(db, alice, 'henri');
    expect(byName.entities.map((e) => e.name)).toEqual(['Henri']);
    expect(byName.relations).toEqual([]);

    const byType = await graphRepo.searchNodes(db, alice, 'proj');
    expect(byType.entities.map((e) => e.name)).toEqual(['PT']);
    expect(byType.relations).toEqual([]);

    const byObservation = await graphRepo.searchNodes(db, alice, 'example.com');
    expect(byObservation.entities.map((e) => e.name)).toEqual(['PT']);
  });

  it('returns relations among the matched entities only', async () => {
    const db = createTestDb();
    const alice = seedUser(db, 'u-alice');
    await seedGraph(db, alice);

    // "hosted" matches PT (its own observation) and Cursor ("Points at hosted
    // graphs"); Henri is not matched, so works_on is excluded.
    const result = await graphRepo.searchNodes(db, alice, 'hosted');

    expect(names(result.entities)).toEqual(['Cursor', 'PT']);
    expect(result.relations).toEqual([
      { from: 'Cursor', to: 'PT', relationType: 'points_at' },
    ]);
  });
});

describe('open_nodes', () => {
  it('returns requested entities and the relations between them, skipping unknown names', async () => {
    const db = createTestDb();
    const alice = seedUser(db, 'u-alice');
    await seedGraph(db, alice);

    const both = await graphRepo.openNodes(db, alice, ['Henri', 'PT']);
    expect(names(both.entities)).toEqual(['Henri', 'PT']);
    expect(both.relations).toEqual([
      { from: 'Henri', to: 'PT', relationType: 'works_on' },
    ]);

    const single = await graphRepo.openNodes(db, alice, ['PT', 'Ghost']);
    expect(names(single.entities)).toEqual(['PT']);
    expect(single.relations).toEqual([]);
  });
});

describe('isolation — user B never sees user A rows', () => {
  it('read_graph, search_nodes, and open_nodes return none of A’s rows', async () => {
    const db = createTestDb();
    const alice = seedUser(db, 'u-alice');
    const bob = seedUser(db, 'u-bob');
    await seedGraph(db, alice);

    expect(await graphRepo.readGraph(db, bob)).toEqual({
      entities: [],
      relations: [],
    });
    expect(await graphRepo.searchNodes(db, bob, 'PT')).toEqual({
      entities: [],
      relations: [],
    });
    expect(
      await graphRepo.openNodes(db, bob, ['PT', 'Henri', 'Cursor']),
    ).toEqual({ entities: [], relations: [] });
  });

  it('B cannot create a relation over A entities by guessing names', async () => {
    const db = createTestDb();
    const alice = seedUser(db, 'u-alice');
    const bob = seedUser(db, 'u-bob');
    await seedGraph(db, alice);

    await expect(
      graphRepo.createRelations(db, bob, [
        { from: 'Henri', to: 'PT', relationType: 'works_on' },
      ]),
    ).rejects.toThrow(EntityNotFoundError);

    expect(await graphRepo.readGraph(db, bob)).toEqual({
      entities: [],
      relations: [],
    });
    const aliceRelations = (await graphRepo.readGraph(db, alice)).relations;
    expect(byEdge(aliceRelations)).toEqual(
      byEdge([
        { from: 'Henri', to: 'PT', relationType: 'works_on' },
        { from: 'Cursor', to: 'PT', relationType: 'points_at' },
      ]),
    );
  });

  it('B cannot add observations to A entities by guessing names', async () => {
    const db = createTestDb();
    const alice = seedUser(db, 'u-alice');
    const bob = seedUser(db, 'u-bob');
    await seedGraph(db, alice);

    await expect(
      graphRepo.addObservations(db, bob, [
        { entityName: 'PT', contents: ['smuggled'] },
      ]),
    ).rejects.toThrow(EntityNotFoundError);

    const aliceGraph = await graphRepo.readGraph(db, alice);
    expect(
      aliceGraph.entities.find((e) => e.name === 'PT')?.observations,
    ).toEqual(['Hosted at pt.example.com']);
  });

  it('B deleting entities by A’s names reports them not found and leaves A untouched', async () => {
    const db = createTestDb();
    const alice = seedUser(db, 'u-alice');
    const bob = seedUser(db, 'u-bob');
    await seedGraph(db, alice);

    const result = await graphRepo.deleteEntities(db, bob, ['PT', 'Henri']);

    expect(result).toEqual({ notFound: ['PT', 'Henri'] });
    const aliceGraph = await graphRepo.readGraph(db, alice);
    expect(aliceGraph.entities).toHaveLength(3);
    expect(aliceGraph.relations).toHaveLength(2);
  });
});
