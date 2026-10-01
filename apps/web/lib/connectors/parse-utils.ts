// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import {
  learningEventId,
  LearningEventSchema,
  type LearningEvent,
} from "../events/learning-event";
import { UnsupportedImportError } from "./source-connector";
import type { ImportableFile } from "./source-connector";

/**
 * Parsing helpers shared by the export connectors. All of them are pure:
 * no clock reads, no I/O — the connectors stay trivially testable.
 *
 * Row-handling rule from the connector contract: a row either maps fully
 * into a valid LearningEvent or is skipped and counted — never half-mapped.
 */

/** Exports never legitimately predate the year 2000; smaller values are garbage. */
const MIN_VALID_MS = Date.UTC(2000, 0, 1);

/** Discriminated JSON parse so a literal `null` payload is not mistaken for failure. */
export type JsonParse = { ok: true; value: unknown } | { ok: false };

export function parseJson(text: string): JsonParse {
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false };
  }
}

/** Narrow to a plain object (excludes arrays and null). */
export function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

/** First key in `keys` whose value is a non-empty string. */
export function pickString(
  record: Record<string, unknown>,
  keys: readonly string[],
): string | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim().length > 0) {
      return value;
    }
  }
  return undefined;
}

/**
 * Normalize a native timestamp to the model's UTC ISO form.
 *
 * Accepts epoch seconds (ChatGPT's `create_time`) and ISO-like strings
 * (Claude's `created_at`); numeric strings count as epoch seconds. Returns
 * null for anything unparseable or implausible — the caller skips that row.
 */
export function toUtcIso(value: unknown): string | null {
  let ms: number;
  if (typeof value === "number") {
    // Native epoch format is seconds (floats allowed), not milliseconds.
    ms = value * 1000;
  } else if (typeof value === "string" && value.trim().length > 0) {
    const trimmed = value.trim();
    ms = /^\d+(\.\d+)?$/.test(trimmed)
      ? Number(trimmed) * 1000
      : Date.parse(trimmed);
  } else {
    return null;
  }
  if (!Number.isFinite(ms) || ms < MIN_VALID_MS) return null;
  const iso = new Date(ms).toISOString();
  return Number.isNaN(new Date(iso).getTime()) ? null : iso;
}

/**
 * FNV-1a over the input, hex — a stable, dependency-free id for rows whose
 * source export carries no native identifier. Same row, same id, so dedupe
 * still holds across re-imports.
 */
export function stableHash(input: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/**
 * Last gate before an event leaves a connector: schema-valid, dedupe id
 * built from sourceTool:nativeId. Returns null when the assembled row
 * cannot satisfy the model — callers count it as skipped.
 */
export function finalizeEvent(
  event: Omit<LearningEvent, "id">,
): LearningEvent | null {
  const withId = { ...event, id: learningEventId(event.sourceTool, event.nativeId) };
  const parsed = LearningEventSchema.safeParse(withId);
  return parsed.success ? parsed.data : null;
}

/**
 * Shared parse scaffolding: read the file's JSON or fail loudly with the
 * connector's own id — per contract, top-level mismatch never half-imports.
 */
export function readTopLevelJson(file: ImportableFile, connectorId: string): unknown {
  const parsed = parseJson(file.text);
  if (!parsed.ok) {
    throw new UnsupportedImportError(connectorId, file.name);
  }
  return parsed.value;
}
