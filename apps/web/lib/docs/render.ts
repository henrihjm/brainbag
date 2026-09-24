import path from "node:path";

import { Marked, type Token, type Tokens, type TokensList } from "marked";

import { rewriteHref } from "./links";
import { makeHeadingSlugger } from "./slug";

/**
 * Build-time Markdown rendering for the docs suite.
 *
 * One marked instance per page: the heading renderer adds GitHub-compatible
 * anchor ids (docs pages cross-link with them) and walkTokens rewrites
 * relative .md links into /docs routes before the default link renderer
 * escapes them.
 */

export type DocHeading = {
  id: string;
  text: string;
  depth: number;
};

export type RenderedDoc = {
  html: string;
  title: string;
  headings: DocHeading[];
  /** Plain-text rendering of the whole page — the search index body field. */
  bodyText: string;
};

export type RenderDocInput = {
  markdown: string;
  /** Docs-root-relative path of the page, e.g. "reference/install.md". */
  docRelPath: string;
  /** URLs of the docs pages that exist — only known pages get internal links. */
  knownDocUrls: ReadonlySet<string>;
};

export function renderDoc(input: RenderDocInput): RenderedDoc {
  const docRelDir = path.posix.dirname(input.docRelPath);
  const slug = makeHeadingSlugger();
  const headings: DocHeading[] = [];

  const md = new Marked({ gfm: true });
  md.use({
    renderer: {
      heading(token: Tokens.Heading): string {
        const text = tokenPlainText(token).trim();
        const id = slug(text);
        headings.push({ id, text, depth: token.depth });
        const inner = this.parser.parseInline(token.tokens);
        return `<h${token.depth} id="${id}">${inner}</h${token.depth}>\n`;
      },
    },
    walkTokens(token: Token): void {
      if (token.type === "link") {
        const link = token as Tokens.Link;
        link.href = rewriteHref(link.href, {
          docRelDir,
          knownDocUrls: input.knownDocUrls,
        });
      }
    },
  });

  const tokens = md.lexer(input.markdown);
  const html = md.parse(input.markdown, { async: false });
  const title = extractTitleFromTokens(tokens) ?? input.docRelPath;

  return { html, title, headings, bodyText: docPlainText(tokens) };
}

/** Title from the first depth-1 heading, or null when the page has none. */
export function extractTitleFromTokens(tokens: TokensList): string | null {
  for (const token of tokens) {
    if (token.type === "heading" && (token as Tokens.Heading).depth === 1) {
      const text = tokenPlainText(token).trim();
      return text === "" ? null : text;
    }
  }
  return null;
}

/** Plain text over the token tree — code stays searchable, markup drops. */
export function tokenPlainText(token: Token): string {
  if (token.type === "code") return (token as Tokens.Code).text;
  if (token.type === "codespan") return (token as Tokens.Codespan).text;
  if (token.type === "image") return "";
  if (token.type === "space" || token.type === "hr" || token.type === "def") {
    return " ";
  }
  const nested = (token as { tokens?: Token[] | null }).tokens;
  if (nested && nested.length > 0) return nested.map(tokenPlainText).join("");
  const text = (token as { text?: string }).text;
  return text ?? " ";
}

export function docPlainText(tokens: TokensList): string {
  return tokens
    .map(tokenPlainText)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}
