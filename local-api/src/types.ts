// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

// Shared types for the local note API. The wire contract mirrors the
// extension-facing CaptureRequest/CaptureResult from the v1 spec.

export type CaptureKind = "selection" | "page";

export type SummaryEngine = "extractive" | "ollama";

export interface CaptureRequest {
  kind: CaptureKind;
  sourceUrl: string;
  sourceTitle: string;
  /** Quoted selection; required for `selection` captures, ignored for `page`. */
  selectionText?: string;
  /** Main-content text; page captures only. Accepted but not persisted — the
   * note records the summary, which the extension computes before sending. */
  pageText?: string;
  summary?: string;
  summaryEngine?: SummaryEngine;
  tags?: string[];
}

export interface CaptureResult {
  action: "created" | "existing";
  permalink: string;
  /** Absolute path inside the vault. */
  filePath: string;
}

export interface NoteSummary {
  permalink: string;
  title: string;
  /** Parsed from the note's provenance line, when present. */
  sourceUrl?: string;
  domain?: string;
  /** ISO timestamp; falls back to file mtime when frontmatter omits it. */
  created: string;
  snippet: string;
  /** Search relevance score; absent on the recency list. */
  score?: number;
}

export interface NoteDetail {
  permalink: string;
  title: string;
  filePath: string;
  /** Note body without frontmatter, ready for Markdown rendering. */
  markdown: string;
  sourceUrl?: string;
  domain?: string;
  created: string;
  tags: string[];
}

export interface HealthReport {
  status: "ok" | "degraded";
  version: string;
  vault: { path: string; exists: boolean };
}
