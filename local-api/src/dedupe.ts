// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { createHash } from "node:crypto";

/**
 * Stable dedupe key for a capture: sha256 over the source URL and the quoted
 * selection. Page captures (no selection) hash over the empty selection, so
 * saving the same page twice dedupes while two different selections on one
 * page produce two notes.
 */
export function captureHash(sourceUrl: string, selectionText?: string): string {
  return createHash("sha256")
    .update(`${sourceUrl}\n${selectionText ?? ""}`, "utf8")
    .digest("hex");
}
