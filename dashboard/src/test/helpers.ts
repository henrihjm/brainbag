import type { Entity } from "@/lib/store";

/** Minimal valid Entity for component tests; overrides per test. */
export function makeEntity(overrides: Partial<Entity> = {}): Entity {
  return {
    path: "notes/example.md",
    title: "Example Note",
    type: "note",
    tags: [],
    permalink: "example",
    folder: "notes",
    updatedAt: "2026-09-24T10:00:00.000Z",
    observations: [],
    relations: [],
    backlinks: [],
    content: "",
    raw: "---\ntitle: Example Note\ntype: note\n---\n\n",
    fingerprint: { mtimeMs: 1727162400000, size: 64 },
    ...overrides,
  };
}
