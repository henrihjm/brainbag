/**
 * URL helpers for store-relative note paths.
 *
 * Note paths carry slashes ("projects/pt-dashboard.md"), so detail links use
 * the `/notes/[...path]` catch-all with every segment percent-encoded. Decode
 * happens segment-wise to survive characters Next decodes per segment.
 */

/** `/notes/<encoded path>` — the detail-route href for a store-relative path. */
export function noteHref(notePath: string): string {
  return `/notes/${notePath.split("/").map(encodeURIComponent).join("/")}`;
}

/** Join a catch-all route's decoded segments back into a store-relative path. */
export function decodeNotePath(segments: readonly string[]): string {
  return segments.map(decodeURIComponent).join("/");
}
