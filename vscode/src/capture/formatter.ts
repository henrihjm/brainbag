/**
 * The capture body formatter — the pure core of selection capture.
 *
 * Each note body follows the spec's markdown sample:
 *
 *   ## Source
 *
 *   Captured from `server/auth.ts` L42–L58 in workspace `brainbag` on 2026-09-24.
 *
 *   [Open in editor](vscode://file/home/henri/work/brainbag/server/auth.ts:42)
 *
 *   ```ts
 *   …the selected text…
 *   ```
 *
 *   - [reference] captured from server/auth.ts L42–58
 *
 * Permalinks, observations parsing, and relations stay the server's job
 * (`write_note`) — this module only formats the body it hands over.
 */

export interface CaptureSource {
  /** Workspace-relative path as shown to the user, e.g. "server/auth.ts". */
  filePath: string
  /** 1-based inclusive bounds of the captured lines. */
  lineStart: number
  lineEnd: number
  /** Workspace name; omit when no folder is open. */
  workspaceName?: string
  /** Local capture date, YYYY-MM-DD. */
  dateISO: string
  /** vscode:// deep link to the first captured line. */
  deepLink: string
  /** Editor language id; 'plaintext' or '' renders a bare fence. */
  languageId: string
  /** The selected text. */
  selection: string
}

/**
 * A fence that survives the content's own backtick runs (CommonMark: the
 * fence must be longer than any run inside). 'plaintext' and '' render as a
 * bare fence — an unknown language in the info string reads worse than none.
 */
export function fence(text: string, languageId: string): string {
  const body = text.replace(/\n+$/, '');
  const longestRun = [...body.matchAll(/`+/g)].reduce((max, match) => Math.max(max, match[0].length), 0);
  const marks = '`'.repeat(Math.max(3, longestRun + 1));
  const info = languageId && languageId !== 'plaintext' ? languageId : '';
  return `${marks}${info}\n${body}\n${marks}`;
}

/** "L42–L58" prose form; "L42" for a single-line capture. */
export function formatLineRangeProse(lineStart: number, lineEnd: number): string {
  return lineStart === lineEnd ? `L${lineStart}` : `L${lineStart}–L${lineEnd}`;
}

/** "L42–58" compact form for the observation line; "L42" for a single line. */
export function formatLineRangeCompact(lineStart: number, lineEnd: number): string {
  return lineStart === lineEnd ? `L${lineStart}` : `L${lineStart}–${lineEnd}`;
}

/** The one observation line a capture contributes, per the spec sample. */
export function referenceObservation(filePath: string, lineStart: number, lineEnd: number): string {
  return `- [reference] captured from ${filePath} ${formatLineRangeCompact(lineStart, lineEnd)}`;
}

/**
 * The full note body for one capture. Throws on a whitespace-only selection
 * — the command guards for it first; this backstop keeps an empty fence out
 * of the store no matter who calls.
 */
export function buildCaptureBody(source: CaptureSource): string {
  if (!source.selection.trim()) {
    throw new Error('Capture needs a non-empty selection.');
  }
  const workspaceClause = source.workspaceName ? ` in workspace \`${source.workspaceName}\`` : '';
  const sourceLine =
    `Captured from \`${source.filePath}\` ${formatLineRangeProse(source.lineStart, source.lineEnd)}` +
    `${workspaceClause} on ${source.dateISO}.`;
  return [
    '## Source',
    '',
    sourceLine,
    '',
    `[Open in editor](${source.deepLink})`,
    '',
    fence(source.selection, source.languageId),
    '',
    referenceObservation(source.filePath, source.lineStart, source.lineEnd),
    '',
  ].join('\n');
}
