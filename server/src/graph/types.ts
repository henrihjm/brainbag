// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

/**
 * Tool-surface types for the per-user knowledge graph — spec §3 (art_UUhsa7gz).
 *
 * Shapes mirror the official memory server's tool I/O
 * (npm `@modelcontextprotocol/server-memory`): entities are `{name, entityType,
 * observations[]}`, relations are directed `{from, to, relationType}` — names,
 * never internal ids. The database's id columns stay behind this module.
 */

/** An entity in tool output: name-keyed, with its observation strings. */
export interface Entity {
  name: string;
  entityType: string;
  observations: string[];
}

/** A directed relation in tool output: active voice, name-keyed. */
export interface Relation {
  from: string;
  to: string;
  relationType: string;
}

/** Graph shape returned by `read_graph`, `search_nodes`, and `open_nodes`. */
export interface KnowledgeGraph {
  entities: Entity[];
  relations: Relation[];
}

/** `create_entities` input: entity to create, with initial observations. */
export interface NewEntity {
  name: string;
  entityType: string;
  observations: string[];
}

/** `create_relations` / `delete_relations` input shape. */
export interface NewRelation {
  from: string;
  to: string;
  relationType: string;
}

/** `add_observations` input: contents to append to one entity. */
export interface ObservationInput {
  entityName: string;
  contents: string[];
}

/** `delete_observations` input: contents to remove from one entity. */
export interface ObservationDeletion {
  entityName: string;
  observations: string[];
}

/** `add_observations` result: only the contents that were actually added. */
export interface AddObservationsResult {
  entityName: string;
  addedObservations: string[];
}

/** `delete_entities` result: requested names that did not exist for the user. */
export interface DeleteEntitiesResult {
  notFound: string[];
}

/** `delete_observations` / `delete_relations` result: rows removed. */
export interface DeleteCountResult {
  deleted: number;
}
