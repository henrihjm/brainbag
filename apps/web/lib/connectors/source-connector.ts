// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import type { LearningEvent } from "../events/learning-event";

/** A file offered to the import flow: its name plus decoded text contents. */
export interface ImportableFile {
  /** File name including extension, e.g. "conversations.json". */
  name: string;
  /** Decoded text contents of the file. */
  text: string;
}

/**
 * What a connector's parse produced: the clean events plus the count of
 * malformed rows it had to drop. Malformed rows are skipped and counted,
 * never thrown — a partially bad export must not block a partially good one.
 */
export interface ParseResult {
  events: LearningEvent[];
  skipped: number;
}

/**
 * The ONLY layer that knows a specific AI tool's export format. Everything
 * downstream speaks LearningEvent.
 *
 * Contract:
 * - `canImport` answers cheaply (file name, top-level shape sniff) and has
 *   no side effects.
 * - `parse` fails loudly — throws {@link UnsupportedImportError} — when the
 *   file's top-level shape doesn't match; it never returns a partial guess.
 * - Row-level problems are skipped and counted in `skipped`, never thrown.
 * - Events leave the connector fully valid: UTC ISO timestamps, dedupe ids
 *   built with {@link learningEventId}, `sourceTool` set to the tool this
 *   connector represents, and the connector's own id in `importedVia`.
 */
export interface SourceConnector {
  /** Stable connector id — also the `importedVia` provenance on its events. */
  readonly id: string;
  /** Human name for the import UI, e.g. "ChatGPT conversation export". */
  readonly displayName: string;
  canImport(file: ImportableFile): boolean;
  parse(file: ImportableFile): ParseResult;
}

/** Thrown when parse is handed a file its connector cannot actually read. */
export class UnsupportedImportError extends Error {
  constructor(connectorId: string, fileName: string) {
    super(
      `Connector "${connectorId}" cannot parse "${fileName}": not a supported export format`,
    );
    this.name = "UnsupportedImportError";
  }
}
