/**
 * JSONC-aware merge for MCP configuration files (`.vscode/mcp.json`, the user
 * `settings.json`). Pure module — no `vscode` import, unit-testable.
 *
 * Design: tokenize once, parse into a position-annotated tree, then perform a
 * surgical text insertion for missing keys. Comments and unrelated entries are
 * never re-serialized, so an `unchanged` merge is a byte-for-byte no-op (the
 * install.sh virtue) and a `updated` merge leaves every untouched byte intact.
 *
 * Deliberately tolerant like VS Code's own JSONC parser: line and block
 * comments, trailing commas, and single-quoted strings all parse. Deliberately
 * conservative on writes: malformed files and conflicting existing settings are
 * reported back, never rewritten.
 */

/** A JSONC parse failure, carrying the character offset for calm reporting. */
export class JsoncParseError extends Error {
  readonly offset: number;

  constructor(message: string, offset: number) {
    super(`${message} (at character ${offset})`);
    this.name = 'JsoncParseError';
    this.offset = offset;
  }
}

// ---------------------------------------------------------------------------
// Tokenizer
// ---------------------------------------------------------------------------

type TokenType = 'punct' | 'string' | 'comment' | 'ws' | 'literal';

interface Token {
  type: TokenType;
  /** Raw source text of the token. */
  text: string;
  /** Character offset in the source. */
  start: number;
  /** Parsed value for string tokens. */
  value?: string;
}

const PUNCT_CHARS = new Set(['{', '}', '[', ']', ':', ',']);

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const n = text.length;
  while (i < n) {
    const ch = text[i];
    if (ch === '/' && text[i + 1] === '/') {
      let end = text.indexOf('\n', i);
      if (end === -1) end = n;
      tokens.push({ type: 'comment', text: text.slice(i, end), start: i });
      i = end;
      continue;
    }
    if (ch === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      if (end === -1) throw new JsoncParseError('unterminated block comment', i);
      tokens.push({ type: 'comment', text: text.slice(i, end + 2), start: i });
      i = end + 2;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const parsed = scanString(text, i);
      tokens.push({
        type: 'string',
        text: text.slice(i, parsed.end),
        start: i,
        value: parsed.value,
      });
      i = parsed.end;
      continue;
    }
    if (PUNCT_CHARS.has(ch)) {
      tokens.push({ type: 'punct', text: ch, start: i });
      i += 1;
      continue;
    }
    if (/\s/.test(ch)) {
      let j = i;
      while (j < n && /\s/.test(text[j])) j += 1;
      tokens.push({ type: 'ws', text: text.slice(i, j), start: i });
      i = j;
      continue;
    }
    // Literal: number, true, false, null — anything else is a parse error.
    let j = i;
    while (j < n && !/[\s{}[\]:,,"'/]/.test(text[j])) j += 1;
    if (j === i) throw new JsoncParseError(`unexpected character '${ch}'`, i);
    tokens.push({ type: 'literal', text: text.slice(i, j), start: i });
    i = j;
  }
  return tokens;
}

/** Scans a double- or single-quoted string starting at `open`; returns the parsed value. */
function scanString(text: string, open: number): { end: number; value: string } {
  const quote = text[open];
  let i = open + 1;
  let out = '';
  const n = text.length;
  while (i < n && text[i] !== quote) {
    if (text[i] === '\\') {
      if (i + 1 >= n) throw new JsoncParseError('unterminated escape sequence', i);
      const esc = text[i + 1];
      switch (esc) {
        case '"':
        case "'":
        case '\\':
        case '/':
          out += esc;
          break;
        case 'n': out += '\n'; break;
        case 't': out += '\t'; break;
        case 'r': out += '\r'; break;
        case 'b': out += '\b'; break;
        case 'f': out += '\f'; break;
        case 'u': {
          const hex = text.slice(i + 2, i + 6);
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) throw new JsoncParseError('invalid \\u escape', i);
          out += String.fromCharCode(parseInt(hex, 16));
          i += 4;
          break;
        }
        default:
          throw new JsoncParseError(`invalid escape sequence '\\${esc}'`, i);
      }
      i += 2;
    } else {
      if (text[i] === '\n') throw new JsoncParseError('unterminated string', i);
      out += text[i];
      i += 1;
    }
  }
  if (i >= n) throw new JsoncParseError('unterminated string', open);
  return { end: i + 1, value: out };
}

// ---------------------------------------------------------------------------
// Parser — position-annotated tree with plain JS values attached
// ---------------------------------------------------------------------------

interface PNode {
  kind: 'object' | 'array' | 'primitive';
  /** The parsed plain JS value (objects/arrays include every child). */
  value: unknown;
  /** Token index of `{` / `[` (first token for primitives). */
  open: number;
  /** Token index of `}` / `]` (last token for primitives). */
  close: number;
  /** Entries in source order (arrays use the index as `key`). */
  entries: PEntry[];
}

interface PEntry {
  key: string;
  /** Token index of the key (arrays use the value token's index). */
  keyTok: number;
  value: PNode;
  /** Token index of the `,` after this entry, if present. */
  commaTok: number | undefined;
}

function parseTokens(tokens: Token[]): PNode {
  let pos = 0;

  const skipIgnorable = (): void => {
    while (pos < tokens.length && (tokens[pos].type === 'ws' || tokens[pos].type === 'comment')) {
      pos += 1;
    }
  };

  function fail(message: string): never {
    const at = pos < tokens.length ? tokens[pos].start : Number.NaN;
    throw new JsoncParseError(message, at);
  }

  function parseValue(): PNode {
    skipIgnorable();
    if (pos >= tokens.length) fail('unexpected end of input');
    const tok = tokens[pos];
    if (tok.type === 'punct' && tok.text === '{') return parseObject();
    if (tok.type === 'punct' && tok.text === '[') return parseArray();
    if (tok.type === 'string') {
      pos += 1;
      return { kind: 'primitive', value: tok.value, open: pos - 1, close: pos - 1, entries: [] };
    }
    if (tok.type === 'literal') {
      pos += 1;
      return { kind: 'primitive', value: literalValue(tok.text, tok.start), open: pos - 1, close: pos - 1, entries: [] };
    }
    fail(`unexpected '${tok.text}'`);
  }

  function parseObject(): PNode {
    const open = pos;
    pos += 1; // consume '{'
    const entries: PEntry[] = [];
    const record: Record<string, unknown> = {};
    for (;;) {
      skipIgnorable();
      if (pos >= tokens.length) fail("expected '}'");
      if (tokens[pos].type === 'punct' && tokens[pos].text === '}') {
        pos += 1;
        return { kind: 'object', value: record, open, close: pos - 1, entries };
      }
      if (tokens[pos].type !== 'string') fail('expected a string key');
      const keyTok = pos;
      const key = tokens[pos].value ?? '';
      pos += 1;
      skipIgnorable();
      if (pos >= tokens.length || tokens[pos].text !== ':') fail("expected ':'");
      pos += 1;
      const value = parseValue();
      skipIgnorable();
      let commaTok: number | undefined;
      if (pos < tokens.length && tokens[pos].type === 'punct' && tokens[pos].text === ',') {
        commaTok = pos;
        pos += 1; // trailing commas tolerated: the loop head re-checks for '}'
      }
      entries.push({ key, keyTok, value, commaTok });
      record[key] = value.value;
    }
  }

  function parseArray(): PNode {
    const open = pos;
    pos += 1; // consume '['
    const entries: PEntry[] = [];
    const items: unknown[] = [];
    for (;;) {
      skipIgnorable();
      if (pos >= tokens.length) fail("expected ']'");
      if (tokens[pos].type === 'punct' && tokens[pos].text === ']') {
        pos += 1;
        return { kind: 'array', value: items, open, close: pos - 1, entries };
      }
      const keyTok = pos;
      const value = parseValue();
      skipIgnorable();
      let commaTok: number | undefined;
      if (pos < tokens.length && tokens[pos].type === 'punct' && tokens[pos].text === ',') {
        commaTok = pos;
        pos += 1;
      }
      entries.push({ key: String(entries.length), keyTok, value, commaTok });
      items.push(value.value);
    }
  }

  const root = parseValue();
  skipIgnorable();
  if (pos < tokens.length) fail('unexpected trailing content');
  return root;
}

function literalValue(raw: string, at: number): unknown {
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  if (raw === 'null') return null;
  const num = Number(raw);
  if (!Number.isNaN(num)) return num;
  throw new JsoncParseError(`invalid literal '${raw}'`, at);
}

// ---------------------------------------------------------------------------
// Merge
// ---------------------------------------------------------------------------

export type MergeStatus = 'unchanged' | 'updated' | 'conflict' | 'malformed';

export interface MergeResult {
  status: MergeStatus;
  /** The merged text. Identical to the input unless status is 'updated'. */
  next: string;
  /** Human-readable explanation for 'conflict' and 'malformed'. */
  reason?: string;
}

/**
 * Ensures `path` (a chain of object keys) exists in the JSONC `text` and its
 * leaf value is `leafValue`. Insertion is surgical: everything outside the
 * inserted span — comments, formatting, unrelated keys — is preserved
 * byte-for-byte. Existing settings that already contain `leafValue` (object
 * keys are matched as a subset; arrays must match exactly) produce
 * 'unchanged' and no write.
 */
export function mergeJsoncValue(text: string, path: string[], leafValue: unknown): MergeResult {
  if (hasNoContent(text)) {
    // Whitespace- or comment-only file (including empty): render a fresh document.
    return { status: 'updated', next: renderFreshDocument(path, leafValue) };
  }

  let root: PNode;
  let tokens: Token[];
  try {
    tokens = tokenize(text);
    root = parseTokens(tokens);
  } catch (err) {
    return {
      status: 'malformed',
      reason: err instanceof Error ? err.message : String(err),
      next: text,
    };
  }

  if (root.kind !== 'object') {
    return {
      status: 'conflict',
      reason: 'the file does not start with a JSON object',
      next: text,
    };
  }

  // Walk down the path, creating nothing — insertion happens at the deepest
  // existing object; missing intermediate keys are rendered as one subtree.
  let node = root;
  for (let depth = 0; depth < path.length; depth += 1) {
    const segment = path[depth];
    if (node.kind !== 'object') {
      const parent = path[depth - 1] ?? 'the root';
      return { status: 'conflict', reason: `'${parent}' is not an object`, next: text };
    }
    const entry = node.entries.find((e) => e.key === segment);
    const atLeaf = depth === path.length - 1;
    if (!entry) {
      const subtree = atLeaf ? leafValue : nestValue(path.slice(depth + 1), leafValue);
      return insertEntry(text, tokens, node, segment, subtree);
    }
    node = entry.value;
  }

  // The full path already exists — compare semantically.
  if (valueContains(node.value, leafValue)) {
    return { status: 'unchanged', next: text };
  }
  return {
    status: 'conflict',
    reason: `'${path.join('.')}' already exists with different settings — left untouched`,
    next: text,
  };
}

/** Parses lenient JSONC (comments, trailing commas, single quotes) to a plain value. */
export function parseLoose(text: string): unknown {
  return parseTokens(tokenize(text)).value;
}

/** True when the text carries no meaningful JSON tokens (blank or comment-only). */
function hasNoContent(text: string): boolean {
  try {
    return tokenize(text).every((t) => t.type === 'ws' || t.type === 'comment');
  } catch {
    // Tokenizer errors are reported as 'malformed' by the parse step — an
    // unparseable file is content, not a blank slate to rewrite.
    return false;
  }
}

/** Builds the nested-object value implied by `remaining` keys above `leaf`. */
function nestValue(remaining: string[], leaf: unknown): unknown {
  let nested = leaf;
  for (let i = remaining.length - 1; i >= 0; i -= 1) {
    nested = { [remaining[i]]: nested };
  }
  return nested;
}

/**
 * Subset match: every key/value of `desired` must appear in `existing`
 * (recursively); arrays must match exactly. An existing entry that carries
 * extra keys the user added (e.g. `"type": "stdio"`) still counts as wired.
 */
export function valueContains(existing: unknown, desired: unknown): boolean {
  if (Array.isArray(desired)) {
    return (
      Array.isArray(existing) &&
      existing.length === desired.length &&
      desired.every((item, i) => valueContains(existing[i], item))
    );
  }
  if (desired !== null && typeof desired === 'object') {
    if (existing === null || typeof existing !== 'object' || Array.isArray(existing)) return false;
    const record = existing as Record<string, unknown>;
    return Object.entries(desired as Record<string, unknown>).every(
      ([key, value]) => key in record && valueContains(record[key], value),
    );
  }
  return existing === desired;
}

/**
 * Renders the whole document for a blank file: every key on `path` becomes a
 * nested object with `leafValue` at the bottom, pretty-printed with two-space
 * indentation and a trailing newline.
 */
export function renderFreshDocument(path: string[], leafValue: unknown): string {
  return `${JSON.stringify(nestValue(path, leafValue), null, 2)}\n`;
}

// ---------------------------------------------------------------------------
// Surgical insertion
// ---------------------------------------------------------------------------

const DEFAULT_INDENT_UNIT = '  ';

/**
 * Inserts `"key": <value>` into the object at token index `obj` of `text`.
 * Splices immediately after the object's last entry (never before the closing
 * brace's trailing whitespace, which would strand the comma on its own line),
 * reusing a trailing comma if one is already there. Keeps the file's own
 * formatting style. Callers only reach here when the key is genuinely absent.
 */
function insertEntry(text: string, tokens: Token[], obj: PNode, key: string, value: unknown): MergeResult {
  const objectIndent = indentBefore(text, tokens[obj.open].start);
  const openEnd = tokens[obj.open].start + 1;
  const closeStart = tokens[obj.close].start;
  const inline = !text.slice(openEnd, closeStart).includes('\n');

  const last = obj.entries[obj.entries.length - 1];
  let offset: number;
  let separator: string;
  if (last) {
    // After the last entry — reusing its trailing comma when present.
    offset = last.commaTok !== undefined ? tokenEnd(tokens[last.commaTok]) : tokenEnd(tokens[last.value.close]);
    separator = last.commaTok !== undefined ? '' : ',';
  } else {
    // Empty object: fill it in, keeping any comments between the braces.
    offset = openEnd;
    separator = '';
  }

  const entryIndent = last
    ? leadingIndentOf(tokens, last.keyTok) || objectIndent + DEFAULT_INDENT_UNIT
    : objectIndent + detectUnit(tokens, obj, objectIndent);
  const unit = detectUnit(tokens, obj, objectIndent);

  if (inline) {
    const glue = last ? (last.commaTok !== undefined ? ' ' : ', ') : ' ';
    return {
      status: 'updated',
      next: `${text.slice(0, offset)}${glue}${JSON.stringify(key)}: ${JSON.stringify(value)}${text.slice(offset)}`,
    };
  }

  const rendered = renderValue(value, entryIndent, unit);
  const inserted =
    last
      ? `${separator}\n${entryIndent}${JSON.stringify(key)}: ${rendered}`
      : `\n${entryIndent}${JSON.stringify(key)}: ${rendered}\n${objectIndent}`;
  return { status: 'updated', next: `${text.slice(0, offset)}${inserted}${text.slice(offset)}` };
}

function tokenEnd(token: Token): number {
  return token.start + token.text.length;
}

/**
 * Leading whitespace of the line `at` sits on — the brace's column anchor,
 * even when the brace itself falls mid-line (as `{ "servers": {` does).
 */
function indentBefore(text: string, at: number): string {
  const lineStart = text.lastIndexOf('\n', at - 1) + 1;
  const match = /^[ \t]*/.exec(text.slice(lineStart));
  return match ? match[0] : '';
}

/**
 * One indentation level as used by the object's existing entries ('  ', '\t',
 * …). Reads the whitespace token preceding the first key. Falls back to two
 * spaces when the file gives no signal.
 */
function detectUnit(tokens: Token[], obj: PNode, objectIndent: string): string {
  if (obj.entries.length > 0) {
    const entryIndent = leadingIndentOf(tokens, obj.entries[0].keyTok);
    if (entryIndent.length > objectIndent.length && entryIndent.startsWith(objectIndent)) {
      const unit = entryIndent.slice(objectIndent.length);
      if (/^[ \t]+$/.test(unit)) return unit;
    }
  }
  return DEFAULT_INDENT_UNIT;
}

/** The line indent of the token at `index`, taken from the whitespace run before it. */
function leadingIndentOf(tokens: Token[], index: number): string {
  for (let i = index - 1; i >= 0; i -= 1) {
    if (tokens[i].type === 'comment') return '';
    if (tokens[i].type !== 'ws') return '';
    const cut = tokens[i].text.lastIndexOf('\n');
    if (cut !== -1) return tokens[i].text.slice(cut + 1);
    // Whitespace without a newline keeps scanning left past further ws.
  }
  return '';
}

/** Pretty-prints `value` at `indent`, nesting further levels by `unit`. */
function renderValue(value: unknown, indent: string, unit: string): string {
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    const items = value
      .map((item) => `${indent}${unit}${renderValue(item, indent + unit, unit)}`)
      .join(',\n');
    return `[\n${items}\n${indent}]`;
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) return '{}';
    const items = entries
      .map(
        ([key, item]) =>
          `${indent}${unit}${JSON.stringify(key)}: ${renderValue(item, indent + unit, unit)}`,
      )
      .join(',\n');
    return `{\n${items}\n${indent}}`;
  }
  return JSON.stringify(value);
}
