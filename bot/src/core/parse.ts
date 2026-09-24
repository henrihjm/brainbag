/**
 * Command parsing for raw-text surfaces — turns "/remember hello #ops" into
 * { command: 'remember', args: ['hello', '#ops'], rawText: 'hello #ops' }.
 *
 * Platforms with native slash commands (Slack Socket Mode, Discord
 * interactions) hand the core a CommandRequest directly; adapters for
 * prefix-style input (`!remember …`) or plain messages call parseCommand to
 * build one.
 */

export interface ParsedCommand {
  /** Lowercased command name, leading slash stripped. */
  command: string;
  /** Quote-aware tokenization of the text after the command word. */
  args: string[];
  /** Everything after the command word, untrimmed (empty when none). */
  rawText: string;
}

/**
 * Parse "<command> rest". The command word may carry a leading slash
 * ('/remember', 'remember', '/RECALL'). Blank input parses to null.
 */
export function parseCommand(input: string): ParsedCommand | null {
  const trimmed = input.trim();
  if (trimmed === '') return null;
  const withoutSlash = trimmed.replace(/^\/+/, '');
  const separator = withoutSlash.search(/\s/);
  const command =
    separator === -1 ? withoutSlash : withoutSlash.slice(0, separator);
  if (command === '') return null;
  const rawText = separator === -1 ? '' : withoutSlash.slice(separator + 1);
  return { command: command.toLowerCase(), args: shellSplit(rawText), rawText };
}

/**
 * Whitespace tokenization honoring double and single quotes: a quoted span
 * becomes one argument regardless of inner spaces. Forgiving on malformed
 * input — an unterminated quote closes at end of input rather than raising.
 * Quotes are a query-grouping affordance (/recall "deploy rollback"); /remember
 * consumes rawText verbatim, where quotes stay literal text.
 */
export function shellSplit(text: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  for (const char of text) {
    if (quote !== null) {
      if (char === quote) {
        quote = null;
      } else {
        current += char;
      }
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    if (/\s/.test(char)) {
      if (current !== '') tokens.push(current);
      current = '';
      continue;
    }
    current += char;
  }
  if (current !== '') tokens.push(current);
  return tokens;
}
