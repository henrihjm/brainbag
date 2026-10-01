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
 * Reads ChatGPT's official data export: `conversations.json` from the ZIP
 * downloaded at Settings → Data controls → Export data.
 *
 * Native shape (verified against export-format documentation, 2026): a JSON
 * array of conversations, each with `title`, `create_time` (epoch seconds),
 * `conversation_id`, and `mapping` — a tree of message nodes holding every
 * turn, including edited and regenerated branches.
 *
 * Mapping decisions:
 * - One LearningEvent per conversation: the interaction unit the dashboard
 *   ranks. All mapped turns of the conversation pool into its prompt/response
 *   volumes; edited/regenerated branches are all counted (the capture, not
 *   the visible thread, is what brainbag learns from).
 * - `activityType` is always `conversation` — the export carries nothing
 *   that would distinguish prompt-only turns.
 * - `activeMs` is 0: the export carries no active-time estimate.
 * - `system`/`tool` messages are ignored; non-text parts inside
 *   `content.parts` are skipped rather than guessed.
 */

const SOURCE_TOOL = "ChatGPT";

export class ChatGptExportConnector implements SourceConnector {
  readonly id = "chatgpt-export";
  readonly displayName = "ChatGPT conversation export";

  canImport(file: ImportableFile): boolean {
    // Sniff failure is a "no", never an error.
    const parsed = parseJson(file.text);
    return parsed.ok && claimsChatGptShape(parsed.value);
  }

  parse(file: ImportableFile): ParseResult {
    const root = readTopLevelJson(file, this.id);
    if (!claimsChatGptShape(root)) {
      // Own sniff failed on our second look — the file that claimed in
      // canImport is not actually ours. Fail loudly rather than guess.
      throw new UnsupportedImportError(this.id, file.name);
    }
    return parseConversations(root);
  }
}

/** Cheap top-level shape sniff: an array where some element has a `mapping` object. */
function claimsChatGptShape(value: unknown): value is unknown[] {
  if (!Array.isArray(value)) return false;
  return value.some((element) => {
    const record = asRecord(element);
    return record !== null && asRecord(record["mapping"]) !== null;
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

  const nativeId = pickString(conversation, ["conversation_id", "id"]);
  const occurredAt = toUtcIso(conversation["create_time"]);
  if (nativeId === undefined || occurredAt === null) return null;

  const mapping = asRecord(conversation["mapping"]);
  if (mapping === null) return null;

  let promptChars = 0;
  let responseChars = 0;
  for (const node of Object.values(mapping)) {
    const message = asRecord(asRecord(node)?.["message"]);
    if (message === null) continue;
    const role = asRecord(message["author"])?.["role"];
    if (role !== "user" && role !== "assistant") continue;
    const text = extractMessageText(asRecord(message["content"]));
    if (role === "user") promptChars += text.length;
    else responseChars += text.length;
  }

  return finalizeEvent({
    sourceTool: SOURCE_TOOL,
    activityType: "conversation",
    occurredAt,
    activeMs: 0,
    promptChars,
    responseChars,
    nativeId,
    importedVia: "chatgpt-export",
  });
}

/** Strings out of `content.parts`; `text` for code/execution content types. */
function extractMessageText(content: Record<string, unknown> | null): string {
  if (content === null) return "";
  const parts = content["parts"];
  if (Array.isArray(parts)) {
    return parts
      .filter((part): part is string => typeof part === "string")
      .filter((text) => text.length > 0)
      .join("\n");
  }
  return typeof content["text"] === "string" ? content["text"] : "";
}
