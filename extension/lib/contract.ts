/**
 * Typed client contract for the brainbag local API `/v1` surface (spec:
 * art_1yeXNszv). The API is built by a parallel worker against the same
 * interface — this file is the shared agreement, not a mirror of any server
 * implementation.
 */

export type CaptureKind = 'selection' | 'page';

export type SummaryEngine = 'extractive' | 'ollama';

/** Request body of `POST /v1/notes` — what the extension sends on capture. */
export interface CaptureRequest {
  kind: CaptureKind;
  /** Page URL the capture came from. */
  sourceUrl: string;
  /** Page `<title>`. */
  sourceTitle: string;
  /** Quoted selection; omitted for page captures. */
  selectionText?: string;
  /** Main-content text; page captures only. */
  pageText?: string;
  /** Extractive or Ollama-polished summary. */
  summary?: string;
  summaryEngine?: SummaryEngine;
  /** Optional user tags; the server adds the source domain. */
  tags?: string[];
}

/** 201 response of `POST /v1/notes` — the server owns composition and the vault. */
export interface CaptureResult {
  action: 'created' | 'existing';
  /** e.g. `web/pagerank` */
  permalink: string;
  /** Absolute path inside the vault. */
  filePath: string;
}

/** `GET /v1/health` — no token required; powers the panel's fix-naming banner. */
export interface HealthInfo {
  status: string;
  /** Vault path the server writes into. */
  vaultPath: string;
  /** Server version. */
  version: string;
}

/** One recall search hit from `GET /v1/notes?q=&limit=`. */
export interface NoteListItem {
  title: string;
  permalink: string;
  sourceDomain: string;
  /** ISO timestamp. */
  createdAt: string;
  snippet: string;
}
