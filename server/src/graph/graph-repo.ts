// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { randomUUID } from 'node:crypto';

import { and, eq, inArray, or } from 'drizzle-orm';

import type { Db } from '../db';
import { entities, observations, relations } from '../db/schema';

import type {
  AddObservationsResult,
  DeleteCountResult,
  DeleteEntitiesResult,
  Entity,
  KnowledgeGraph,
  NewEntity,
  NewRelation,
  ObservationDeletion,
  ObservationInput,
  Relation,
} from './types';

/**
 * Per-user knowledge graph repository — spec §2–§3 (art_UUhsa7gz).
 *
 * Implements the official memory server's nine tool behaviors
 * (npm `@modelcontextprotocol/server-memory`), scoped to one user: every query
 * filters `user_id = ?`, and entity names are unique per user, not globally.
 * There is no unscoped path — the caller's user id is the first argument
 * after the database, so isolation is a column filter, never a file path.
 *
 * Edge behaviors mirror the official server's documented contract:
 * - `create_entities` ignores names that already exist (for this user) and
 *   returns only what was added.
 * - `create_relations` skips exact duplicates and fails when either endpoint
 *   does not exist for this user.
 * - `add_observations` fails when the entity does not exist; only contents
 *   not already present are added, and only those are reported.
 * - `delete_entities` cascades to observations and attached relations; missing
 *   names are reported, not an error.
 * - `delete_observations` / `delete_relations` report how many rows were
 *   removed; nothing matches → 0, no error.
 * - `search_nodes` matches entity names, entity types, and observation
 *   content, case-insensitively, and returns relations among matched entities.
 * - `open_nodes` silently skips unknown names and returns relations between
 *   the requested entities.
 *
 * Everything runs in one transaction per call (better-sqlite3 is synchronous,
 * so transaction callbacks must not await); the `async` signatures keep the
 * call sites honest for a future Postgres driver.
 */

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

/** A mutation or read referenced an entity name that does not exist for the caller. */
export class EntityNotFoundError extends Error {
  readonly entityName: string;

  constructor(entityName: string) {
    super(`Entity not found: ${entityName}`);
    this.name = 'EntityNotFoundError';
    this.entityName = entityName;
  }
}

interface EntityRow {
  id: string;
  name: string;
  entityType: string;
}

function findEntity(
  tx: Tx,
  userId: string,
  name: string,
): EntityRow | undefined {
  return tx
    .select({
      id: entities.id,
      name: entities.name,
      entityType: entities.entityType,
    })
    .from(entities)
    .where(and(eq(entities.userId, userId), eq(entities.name, name)))
    .get();
}

function relationKey(
  fromId: string,
  toId: string,
  relationType: string,
): string {
  return `${fromId}\u0000${toId}\u0000${relationType}`;
}

/**
 * Load the caller's whole graph in tool shape. Personal-scale by design (the
 * official server reads its full JSONL for the same operations); precise
 * queries where they matter (existence checks, mutations).
 */
function loadGraph(tx: Tx, userId: string): KnowledgeGraph {
  const entityRows = tx
    .select()
    .from(entities)
    .where(eq(entities.userId, userId))
    .all();
  const observationRows = tx
    .select({ entityId: observations.entityId, content: observations.content })
    .from(observations)
    .where(eq(observations.userId, userId))
    .all();
  const relationRows = tx
    .select()
    .from(relations)
    .where(eq(relations.userId, userId))
    .all();

  const observationsByEntityId = new Map<string, string[]>();
  for (const row of observationRows) {
    const list = observationsByEntityId.get(row.entityId) ?? [];
    list.push(row.content);
    observationsByEntityId.set(row.entityId, list);
  }

  const nameById = new Map(entityRows.map((e) => [e.id, e.name]));
  return {
    entities: entityRows.map((e) => ({
      name: e.name,
      entityType: e.entityType,
      observations: observationsByEntityId.get(e.id) ?? [],
    })),
    relations: relationRows.flatMap((r) => {
      const from = nameById.get(r.fromEntityId);
      const to = nameById.get(r.toEntityId);
      return from !== undefined && to !== undefined
        ? [{ from, to, relationType: r.relationType }]
        : [];
    }),
  };
}

async function createEntities(
  db: Db,
  userId: string,
  inputs: NewEntity[],
): Promise<Entity[]> {
  return db.transaction((tx) => {
    const created: Entity[] = [];
    for (const input of inputs) {
      // "Ignores entities with existing names" — also covers duplicates
      // within the batch, because earlier inserts are visible in this
      // transaction.
      if (findEntity(tx, userId, input.name)) continue;

      const id = randomUUID();
      const row = tx
        .insert(entities)
        .values({
          id,
          userId,
          name: input.name,
          entityType: input.entityType,
          createdAt: new Date(),
        })
        .returning()
        .get();
      if (input.observations.length > 0) {
        tx.insert(observations)
          .values(
            input.observations.map((content) => ({
              id: randomUUID(),
              userId,
              entityId: id,
              content,
            })),
          )
          .run();
      }
      created.push({
        name: row.name,
        entityType: row.entityType,
        observations: [...input.observations],
      });
    }
    return created;
  });
}

async function createRelations(
  db: Db,
  userId: string,
  inputs: NewRelation[],
): Promise<Relation[]> {
  return db.transaction((tx) => {
    // "Fails if either the source or target entity doesn't exist" — resolve
    // every endpoint before writing anything; the throw rolls the batch back.
    const idByName = new Map<string, string>();
    const resolveEndpoint = (name: string): string => {
      const cached = idByName.get(name);
      if (cached !== undefined) return cached;
      const entity = findEntity(tx, userId, name);
      if (!entity) throw new EntityNotFoundError(name);
      idByName.set(name, entity.id);
      return entity.id;
    };

    const resolved = inputs.map((input) => ({
      ...input,
      fromId: resolveEndpoint(input.from),
      toId: resolveEndpoint(input.to),
    }));

    const existing = new Set(
      tx
        .select({
          fromEntityId: relations.fromEntityId,
          toEntityId: relations.toEntityId,
          relationType: relations.relationType,
        })
        .from(relations)
        .where(eq(relations.userId, userId))
        .all()
        .map((r) => relationKey(r.fromEntityId, r.toEntityId, r.relationType)),
    );

    const created: Relation[] = [];
    const seen = new Set<string>();
    for (const { from, to, relationType, fromId, toId } of resolved) {
      const key = relationKey(fromId, toId, relationType);
      // "Skips duplicate relations" — against stored rows and within the batch.
      if (existing.has(key) || seen.has(key)) continue;
      seen.add(key);
      tx.insert(relations)
        .values({
          id: randomUUID(),
          userId,
          fromEntityId: fromId,
          toEntityId: toId,
          relationType,
        })
        .run();
      created.push({ from, to, relationType });
    }
    return created;
  });
}

async function addObservations(
  db: Db,
  userId: string,
  inputs: ObservationInput[],
): Promise<AddObservationsResult[]> {
  return db.transaction((tx) => {
    const results: AddObservationsResult[] = [];
    for (const input of inputs) {
      const entity = findEntity(tx, userId, input.entityName);
      // "Fails if entity doesn't exist" — the throw rolls the batch back.
      if (!entity) throw new EntityNotFoundError(input.entityName);

      const existing = new Set(
        tx
          .select({ content: observations.content })
          .from(observations)
          .where(eq(observations.entityId, entity.id))
          .all()
          .map((r) => r.content),
      );

      const added: string[] = [];
      const seen = new Set<string>();
      for (const content of input.contents) {
        if (existing.has(content) || seen.has(content)) continue;
        seen.add(content);
        tx.insert(observations)
          .values({ id: randomUUID(), userId, entityId: entity.id, content })
          .run();
        added.push(content);
      }
      results.push({ entityName: input.entityName, addedObservations: added });
    }
    return results;
  });
}

async function deleteEntities(
  db: Db,
  userId: string,
  entityNames: string[],
): Promise<DeleteEntitiesResult> {
  return db.transaction((tx) => {
    const notFound: string[] = [];
    for (const name of new Set(entityNames)) {
      const entity = findEntity(tx, userId, name);
      if (!entity) {
        // "No error if an entity doesn't exist; the response reports which
        // names were not found."
        notFound.push(name);
        continue;
      }
      tx.delete(observations)
        .where(
          and(
            eq(observations.userId, userId),
            eq(observations.entityId, entity.id),
          ),
        )
        .run();
      tx.delete(relations)
        .where(
          and(
            eq(relations.userId, userId),
            or(
              eq(relations.fromEntityId, entity.id),
              eq(relations.toEntityId, entity.id),
            ),
          ),
        )
        .run();
      tx.delete(entities)
        .where(and(eq(entities.userId, userId), eq(entities.id, entity.id)))
        .run();
    }
    return { notFound };
  });
}

async function deleteObservations(
  db: Db,
  userId: string,
  deletions: ObservationDeletion[],
): Promise<DeleteCountResult> {
  return db.transaction((tx) => {
    let deleted = 0;
    for (const deletion of deletions) {
      const entity = findEntity(tx, userId, deletion.entityName);
      // Unknown entity → nothing to remove; documented as no error.
      if (!entity || deletion.observations.length === 0) continue;
      const result = tx
        .delete(observations)
        .where(
          and(
            eq(observations.userId, userId),
            eq(observations.entityId, entity.id),
            inArray(observations.content, deletion.observations),
          ),
        )
        .run();
      deleted += result.changes;
    }
    return { deleted };
  });
}

async function deleteRelations(
  db: Db,
  userId: string,
  inputs: NewRelation[],
): Promise<DeleteCountResult> {
  return db.transaction((tx) => {
    let deleted = 0;
    for (const input of inputs) {
      const from = findEntity(tx, userId, input.from);
      const to = findEntity(tx, userId, input.to);
      // Unknown endpoint → the relation cannot exist for this user; no error.
      if (!from || !to) continue;
      const result = tx
        .delete(relations)
        .where(
          and(
            eq(relations.userId, userId),
            eq(relations.fromEntityId, from.id),
            eq(relations.toEntityId, to.id),
            eq(relations.relationType, input.relationType),
          ),
        )
        .run();
      deleted += result.changes;
    }
    return { deleted };
  });
}

async function readGraph(db: Db, userId: string): Promise<KnowledgeGraph> {
  return db.transaction((tx) => loadGraph(tx, userId));
}

async function searchNodes(
  db: Db,
  userId: string,
  query: string,
): Promise<KnowledgeGraph> {
  return db.transaction((tx) => {
    const graph = loadGraph(tx, userId);
    const q = query.toLowerCase();
    const matched = new Set(
      graph.entities
        .filter(
          (e) =>
            e.name.toLowerCase().includes(q) ||
            e.entityType.toLowerCase().includes(q) ||
            e.observations.some((o) => o.toLowerCase().includes(q)),
        )
        .map((e) => e.name),
    );
    return {
      entities: graph.entities.filter((e) => matched.has(e.name)),
      relations: graph.relations.filter(
        (r) => matched.has(r.from) && matched.has(r.to),
      ),
    };
  });
}

async function openNodes(
  db: Db,
  userId: string,
  names: string[],
): Promise<KnowledgeGraph> {
  return db.transaction((tx) => {
    const graph = loadGraph(tx, userId);
    const wanted = new Set(names);
    return {
      // "Silently skips non-existent nodes."
      entities: graph.entities.filter((e) => wanted.has(e.name)),
      relations: graph.relations.filter(
        (r) => wanted.has(r.from) && wanted.has(r.to),
      ),
    };
  });
}

/**
 * The graph surface the MCP endpoint and web UI build on. Every method takes
 * the database and the authenticated caller's user id — the identity layer
 * (session or Bearer token) resolves that id; this module never sees a
 * credential.
 */
export const graphRepo = {
  createEntities,
  createRelations,
  addObservations,
  deleteEntities,
  deleteObservations,
  deleteRelations,
  readGraph,
  searchNodes,
  openNodes,
} as const;

export type GraphRepo = typeof graphRepo;
