// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import path from "node:path";

/**
 * Display/predicate form of a source URL's host: lowercased hostname with a
 * leading `www.` stripped. IPv6 hosts keep their brackets — cosmetic, and
 * captures never come from them in practice.
 */
export function domainFromUrl(url: string): string {
  const parsed = new URL(url);
  return parsed.hostname.toLowerCase().replace(/^www\./, "");
}

/** Permalink `web/foo` → relative vault path `web/foo.md`. */
export function permalinkToRelPath(permalink: string): string {
  return `${permalink}.md`;
}

/** Relative vault path `web/foo.md` → permalink `web/foo`. */
export function relPathToPermalink(relPath: string): string {
  return relPath.replace(/\.(md|markdown)$/i, "").split(path.sep).join("/");
}
