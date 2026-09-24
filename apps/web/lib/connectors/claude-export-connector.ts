// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import type { LearningEvent } from "../events/learning-event";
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
  toUtcIso,
} from "./parse-utils";

/**
 * Reads Claude's official data export: `conversations.json` from the ZIP
 * downloaded at Settings → Privacy → Export data.
 *
 * Native shape (verified against export-format documentation, 2026): a JSON
 * array of conversations, each with `uuid`, `name`, `summary`, and a linear
 * `chat_messages` array. Messages carry `uuid`, `sender` (`human` or
 * `assistant`), `created_at` (ISO-8601), and the text under `text` — newer
 * exports also structure it as `content` blocks alongside `text`.
 *
 * Mapping decisions:
 * - One LearningEvent per conversation, the interaction unit the dashboard
 *   ranks; all human turns pool into promptChars, assistant turns into
 *   responseChars.
 * - `text` wins when present; `content` text blocks are joined only when
 *   `text` is empty, so the two representations never double-count.
 * - `activityType` is always `conversation`; `activeMs` is 0 — the export
 *   carries no active-time estimate.
 */

const SOURCE_TOOL = "Claude";

export class ClaudeExportConnector implements SourceConnector {
  readonly id = "claude-export";
  readonly displayName = "Claude conversation export";

  canImport(file: ImportableFile): boolean {
    // Sniff failure is a "no", never an error.
    const parsed = parseJson(file.text);
    return parsed.ok && claimsClaudeShape(parsed.value);
  }

  parse(file: ImportableFile): ParseResult {
    const root = readTopLevelJson(file, this.id);
    if (!claimsClaudeShape(root)) {
      // Own sniff failed on our second look — fail loudly rather than guess.
      throw new UnsupportedImportError(this.id, file.name);
    }
    return parseConversations(root);
  }
}

/** Cheap top-level shape sniff: an array where some element has a `chat_messages` array. */
function claimsClaudeShape(value: unknown): value is unknown[] {
  if (!Array.isArray(value)) return false;
  return value.some((element) => {
    const record = asRecord(element);
    return record !== null && Array.isArray(record["chat_messages"]);
  });
}

function parseConversations(conversations: unknown[]): ParseResult {
  const events: LearningEvent[] = [];
  let skipped = 0;
  for (const element of conversations) {
    const event = parseConversation(element);
    if (event === null) skipped += 1;
    else events.push(event);
  }
  return { events, skipped };
}

function parseConversation(element: unknown): LearningEvent | null {
  const conversation = asRecord(element);
  if (conversation === null) return null;

  const nativeId = pickString(conversation, ["uuid"]);
  const occurredAt = toUtcIso(conversation["created_at"]);
  if (nativeId === undefined || occurredAt === null) return null;

  const messages = conversation["chat_messages"];
  if (!Array.isArray(messages)) return null;

  let promptChars = 0;
  let responseChars = 0;
  for (const messageElement of messages) {
    const message = asRecord(messageElement);
    if (message === null) continue;
    const text = messageText(message);
    if (message["sender"] === "human") promptChars += text.length;
    else if (message["sender"] === "assistant") responseChars += text.length;
  }

  return finalizeEvent({
    sourceTool: SOURCE_TOOL,
    activityType: "conversation",
    occurredAt,
    activeMs: 0,
    promptChars,
    responseChars,
    nativeId,
    importedVia: "claude-export",
  });
}

/**
 * Message volume: the flat `text` field when present; otherwise the text
 * blocks of the structured `content` array. Attachments and binaries are
 * not counted — v1 captures conversation text.
 */
function messageText(message: Record<string, unknown>): string {
  const text = message["text"];
  if (typeof text === "string" && text.length > 0) return text;
  const content = message["content"];
  if (!Array.isArray(content)) return "";
  return content
    .map((block) => {
      const record = asRecord(block);
      return record !== null && typeof record["text"] === "string"
        ? record["text"]
        : "";
    })
    .filter((text) => text.length > 0)
    .join("\n");
}
