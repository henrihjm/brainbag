/**
 * Pure title-prefill helpers for the capture Quick Pick. Both are free of any
 * `vscode` import so they unit-test in plain node; the command module feeds
 * them document text and provider symbols.
 */

/** Structurally shaped symbol — `vscode.DocumentSymbol` satisfies this, tests need no vscode import. */
export interface DocumentSymbolLike {
  name: string
  range: { start: { line: number }; end: { line: number } }
  children?: DocumentSymbolLike[]
}

/**
 * Nearest Markdown heading at or above the cursor — the prefill for captures
 * in .md files. Returns the heading text without the # marks, or null when
 * no heading exists above the cursor.
 */
export function nearestHeading(lines: string[], cursorLine: number): string | null {
  for (let line = Math.min(cursorLine, lines.length - 1); line >= 0; line--) {
    const match = /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(lines[line] ?? '');
    if (match) return match[1];
  }
  return null;
}

/**
 * The innermost symbol whose range contains the line — the prefill for code
 * captures. Children are searched first so a method beats its class; returns
 * null when no symbol spans the line.
 */
export function enclosingSymbolName(symbols: DocumentSymbolLike[], line: number): string | null {
  for (const symbol of symbols) {
    if (symbol.range.start.line > line || symbol.range.end.line < line) continue;
    const child = symbol.children ? enclosingSymbolName(symbol.children, line) : null;
    return child ?? symbol.name;
  }
  return null;
}
