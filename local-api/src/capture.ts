// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import type { CaptureRequest, CaptureResult } from "./types.js";
import { captureHash } from "./dedupe.js";
import { composeNote } from "./composer.js";
import { permalinkExists, type Vault } from "./vault.js";

// Capture: validate → dedupe (search-before-write) → compose → atomic write.
// The server owns composition and the vault; clients never pick filenames.

export class ValidationError extends Error {
  constructor(
    message: string,
    readonly field: string,
  ) {
    super(message);
    this.name = "ValidationError";
  }
}

export class VaultUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VaultUnavailableError";
  }
}

function requireString(record: Record<string, unknown>, field: string): string {
  const value = record[field];
  if (typeof value !== "string") {
    throw new ValidationError(`${field} must be a string`, field);
  }
  return value;
}

/** Normalize (trim, type-check) a capture request; throws ValidationError
 * naming the offending field on anything malformed. */
export function validateCapture(input: unknown): CaptureRequest {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new ValidationError("request body must be a JSON object", "body");
  }
  const record = input as Record<string, unknown>;

  const kind = record["kind"];
  if (kind !== "selection" && kind !== "page") {
    throw new ValidationError("kind must be 'selection' or 'page'", "kind");
  }

  const sourceUrl = requireString(record, "sourceUrl").trim();
  let protocol: string;
  try {
    protocol = new URL(sourceUrl).protocol;
  } catch {
    throw new ValidationError("sourceUrl must be an absolute http(s) URL", "sourceUrl");
  }
  if (protocol !== "http:" && protocol !== "https:") {
    throw new ValidationError("sourceUrl must be an absolute http(s) URL", "sourceUrl");
  }

  // Required by the contract but tolerated empty: the composer falls back to
  // a noun-like default when a page has no title.
  const sourceTitle = requireString(record, "sourceTitle").trim();

  const rawSelection = record["selectionText"];
  const selectionText = typeof rawSelection === "string" ? rawSelection.trim() : undefined;
  if (kind === "selection" && (selectionText === undefined || selectionText === "")) {
    throw new ValidationError("selectionText is required for selection captures", "selectionText");
  }

  const rawSummary = record["summary"];
  const summary = typeof rawSummary === "string" ? rawSummary.trim() : undefined;

  const summaryEngine = record["summaryEngine"];
  if (summaryEngine !== undefined && summaryEngine !== "extractive" && summaryEngine !== "ollama") {
    throw new ValidationError("summaryEngine must be 'extractive' or 'ollama'", "summaryEngine");
  }

  const rawTags = record["tags"];
  let tags: string[] | undefined;
  if (rawTags !== undefined) {
    if (!Array.isArray(rawTags)) {
      throw new ValidationError("tags must be an array of strings", "tags");
    }
    tags = rawTags.map((tag) => {
      if (typeof tag !== "string") {
        throw new ValidationError("tags must be an array of strings", "tags");
      }
      return tag;
    });
  }

  const rawPageText = record["pageText"];
  const pageText = typeof rawPageText === "string" ? rawPageText : undefined;

  return { kind, sourceUrl, sourceTitle, selectionText, pageText, summary, summaryEngine, tags };
}

export interface CaptureOutcome {
  status: 200 | 201;
  result: CaptureResult;
}

// Captures are serialized in-process: the dedupe scan, permalink allocation,
// and write must not interleave between two rapid captures.
let captureTail: Promise<unknown> = Promise.resolve();

function enqueueCapture<T>(task: () => Promise<T>): Promise<T> {
  const run = captureTail.then(task, task);
  // The tail must never reject — `run` still delivers the caller's real error.
  captureTail = run.catch(() => undefined);
  return run;
}

export async function captureNote(
  vault: Vault,
  request: CaptureRequest,
  now: Date = new Date(),
): Promise<CaptureOutcome> {
  return enqueueCapture(async () => {
    if (!(await vault.exists())) {
      throw new VaultUnavailableError(
        `vault directory not found: ${vault.root} — create it or pass --vault`,
      );
    }

    const hash = captureHash(
      request.sourceUrl,
      request.kind === "selection" ? request.selectionText : undefined,
    );
    const index = await vault.scanIndex();
    const existing = index.bySourceHash.get(hash);
    if (existing !== undefined) {
      return {
        status: 200,
        result: {
          action: "existing",
          permalink: existing.permalink,
          filePath: existing.absPath,
        },
      };
    }

    const composed = composeNote(request, now, (permalink) =>
      index.byPermalink.has(permalink) || permalinkExists(vault, permalink),
    );
    await vault.ensureWebDir();
    await vault.atomicWrite(composed.relPath, composed.content);
    return {
      status: 201,
      result: {
        action: "created",
        permalink: composed.permalink,
        filePath: vault.absPathFor(composed.relPath),
      },
    };
  });
}
