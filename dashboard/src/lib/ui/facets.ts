import type { Entity, GraphData } from "@/lib/store";

/**
 * Pure facet/summary computations shared by the Overview and Notes screens.
 * Everything here is derived from store results — no filesystem access.
 */

export interface FacetValue {
  value: string;
  count: number;
}

export interface Facets {
  folders: FacetValue[];
  types: FacetValue[];
  tags: FacetValue[];
}

function tally(values: string[]): FacetValue[] {
  const counts = new Map<string, number>();
  for (const value of values) {
    if (value === "") continue;
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
}

export function deriveFacets(entities: Entity[]): Facets {
  return {
    folders: tally(entities.map((e) => e.folder)),
    types: tally(entities.map((e) => e.type)),
    tags: tally(entities.flatMap((e) => e.tags)),
  };
}

/** Notes connected to nothing: no outgoing relations, nothing linking in. */
export function findOrphanPaths(graph: GraphData): string[] {
  const connected = new Set<string>();
  for (const edge of graph.edges) {
    connected.add(edge.source);
    if (edge.target) connected.add(edge.target);
  }
  return graph.nodes.filter((node) => !connected.has(node.path)).map((node) => node.path);
}
