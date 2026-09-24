// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { ACTIVITY_TYPES, type ActivityType, type LearningEvent } from "../events/learning-event";
import type {
  ImportableFile,
  ParseResult,
  SourceConnector,
} from "./source-connector";
import { UnsupportedImportError } from "./source-connector";
import {
  asRecord,
  finalizeEvent,
  parseJson,
  pickString,
  readTopLevelJson,
  stableHash,
  toUtcIso,
} from "./parse-utils";

/**
 * Generic JSON fallback for AI tools without a dedicated connector.
 *
 * Accepted shapes — a JSON array of interaction records, or an object
 * holding them under `events` (optionally with a wrapper-level
 * `sourceTool` used for rows that don't name their own):
 *
 * ```json
 * {
 *   "sourceTool": "Gemini",
 *   "events": [
 *     {
 *       "sourceTool": "Gemini",            // required (or inherited from wrapper)
 *       "occurredAt": "2026-01-15T10:30:00Z",  // required; ISO string or epoch seconds
 *                                            //    aliases: timestamp, createdAt, date
 *       "activityType": "conversation",    // optional; defaults to "conversation";
 *                                          //    must be one of the model's activity types
 *       "prompt": "asked about...",        // optional string -> promptChars
 *       "response": "answered with...",    // optional string -> responseChars
 *       "text": "single-blob capture",     // optional string -> promptChars when
 *                                          //    there is no prompt/response split
 *       "activeMs": 180000,                // optional non-negative integer, default 0
 *       "nativeId": "gem-001"              // optional; a stable content hash when absent
 *     }
 *   ]
 * }
 * ```
 *
 * A row that fails a required field (no source tool, no usable timestamp)
 * or carries an invalid optional field (negative `activeMs`) is skipped and
 * counted — never thrown, never half-mapped. File-level failures (invalid
 * JSON, wrong top-level shape) throw UnsupportedImportError.
 *
 * Registered LAST in `default-connectors.ts`: it claims only files no
 * specific connector wanted.
 */

const CONNECTOR_ID = "generic-json";
const TIMESTAMP_KEYS = ["occurredAt", "timestamp", "createdAt", "date"] as const;
const TEXT_KEYS = ["text", "content", "message", "body"] as const;

export class GenericJsonConnector implements SourceConnector {
  readonly id = "generic-json";
  readonly displayName = "Generic JSON export";

  canImport(file: ImportableFile): boolean {
    // Sniff failure is a "no", never an error.
    const parsed = parseJson(file.text);
    if (!parsed.ok) return false;
    return eventRecordsIn(parsed.value) !== null;
  }

  parse(file: ImportableFile): ParseResult {
    const root = readTopLevelJson(file, this.id);
    const records = eventRecordsIn(root);
    if (records === null) {
      // Own sniff failed on our second look — fail loudly rather than guess.
      throw new UnsupportedImportError(this.id, file.name);
    }
    return parseRecords(records);
  }
}

/**
 * Accepts a bare array of rows, or `{ events: [...] }` (with an optional
 * wrapper-level `sourceTool` default). Null when the shape matches neither.
 */
function eventRecordsIn(value: unknown): {
  records: unknown[];
  defaultSourceTool?: string;
} | null {
  if (Array.isArray(value)) return { records: value };
  const record = asRecord(value);
  if (record !== null && Array.isArray(record["events"])) {
    const defaultSourceTool =
      typeof record["sourceTool"] === "string" && record["sourceTool"].trim().length > 0
        ? record["sourceTool"]
        : undefined;
    return { records: record["events"], defaultSourceTool };
  }
  return null;
}

function parseRecords(input: {
  records: unknown[];
  defaultSourceTool?: string;
}): ParseResult {
  const events: LearningEvent[] = [];
  let skipped = 0;
  for (const element of input.records) {
    const event = parseRecord(element, input.defaultSourceTool);
    if (event === null) skipped += 1;
    else events.push(event);
  }
  return { events, skipped };
}

function parseRecord(
  element: unknown,
  defaultSourceTool: string | undefined,
): LearningEvent | null {
  const record = asRecord(element);
  if (record === null) return null;

  const sourceTool = pickString(record, ["sourceTool"]) ?? defaultSourceTool;
  const occurredAt = toUtcIso(pickTimestamp(record));
  if (sourceTool === undefined || occurredAt === null) return null;

  const activityType = parseActivityType(record["activityType"]);
  const promptText = pickString(record, ["prompt"]);
  const responseText = pickString(record, ["response"]);
  const promptChars = promptText?.length ?? pickString(record, TEXT_KEYS)?.length ?? 0;
  const responseChars = responseText?.length ?? 0;

  const activeMs = record["activeMs"];
  if (activeMs !== undefined && !isNonNegativeInt(activeMs)) return null;

  const nativeId = pickString(record, ["nativeId"]) ?? stableHash(
    [sourceTool, activityType, occurredAt, promptChars, responseChars].join("|"),
  );

  return finalizeEvent({
    sourceTool,
    activityType,
    occurredAt,
    activeMs: typeof activeMs === "number" ? activeMs : 0,
    promptChars,
    responseChars,
    nativeId,
    importedVia: CONNECTOR_ID,
  });
}

/** First timestamp key with a usable value — strings and epoch-seconds numbers. */
function pickTimestamp(record: Record<string, unknown>): unknown {
  for (const key of TIMESTAMP_KEYS) {
    const value = record[key];
    if (typeof value === "number") return value;
    if (typeof value === "string" && value.trim().length > 0) return value;
  }
  return undefined;
}

/** Unrecognized values fall back to "conversation"; only known types pass. */
function parseActivityType(value: unknown): ActivityType {
  return (ACTIVITY_TYPES as readonly string[]).includes(value as string)
    ? (value as ActivityType)
    : "conversation";
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}
