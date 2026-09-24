/**
 * Store-relative folder scoping shared by /recall (search filter) and the
 * digest builder (list filter). Paths inside the store are POSIX-style
 * relative paths ("team/incidents/deploy.md") — backslashes are normalized
 * away so a config folder and a note path compare on the same separator.
 */

/** Normalize a config folder to a clean forward-slash, store-relative prefix. */
export function normalizeFolder(folder: string): string {
  return folder.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
}

/**
 * True when notePath is inside folder. An empty or root folder ('' or '.')
 * scopes to the whole store; sibling prefixes never match ('team' does not
 * match 'teamx/note.md').
 */
export function inFolder(notePath: string, folder: string): boolean {
  const prefix = normalizeFolder(folder);
  if (prefix === '' || prefix === '.') return true;
  const normalizedPath = notePath.replace(/\\/g, '/');
  return normalizedPath === prefix || normalizedPath.startsWith(`${prefix}/`);
}
