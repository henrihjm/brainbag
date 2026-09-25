import type { ReactNode } from "react";

/**
 * Minimal, dependency-free markdown rendering for note prose (v1): paragraphs,
 * headings, bullet lists, inline code, and bold. Everything renders through
 * React text nodes — never dangerouslySetInnerHTML — so client-written
 * markdown cannot inject markup. The structured Observations/Relations
 * sections are parsed by the store layer and rendered by their own
 * components, not here.
 */

function inlineToNodes(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  // Split on `code spans` first; inside them no further formatting applies.
  const codeParts = text.split(/(`[^`]+`)/g);
  codeParts.forEach((part, i) => {
    const key = `${keyPrefix}-${i}`;
    if (part.startsWith("`") && part.endsWith("`") && part.length >= 2) {
      nodes.push(
        <code key={key} className="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.85em]">
          {part.slice(1, -1)}
        </code>,
      );
      return;
    }
    const boldParts = part.split(/(\*\*[^*]+\*\*)/g);
    boldParts.forEach((bold, j) => {
      const boldKey = `${key}-${j}`;
      if (bold.startsWith("**") && bold.endsWith("**") && bold.length >= 4) {
        nodes.push(
          <strong key={boldKey} className="font-semibold text-foreground">
            {bold.slice(2, -2)}
          </strong>,
        );
      } else if (bold !== "") {
        nodes.push(bold);
      }
    });
  });
  return nodes;
}

export function MarkdownText({ text }: { text: string }) {
  const blocks = text.split(/\n{2,}/).map((block) => block.trim()).filter(Boolean);
  if (blocks.length === 0) return null;

  return (
    <div className="flex flex-col gap-4 text-sm leading-6 text-foreground">
      {blocks.map((block, i) => {
        const lines = block.split("\n");
        if (lines.every((line) => line.trim().startsWith("- "))) {
          return (
            <ul key={i} className="flex list-disc flex-col gap-1 pl-5">
              {lines.map((line, j) => (
                <li key={j}>{inlineToNodes(line.trim().slice(2), `${i}-${j}`)}</li>
              ))}
            </ul>
          );
        }
        if (block.startsWith("### ")) {
          return <h3 key={i} className="text-sm font-semibold">{inlineToNodes(block.slice(4), `h-${i}`)}</h3>;
        }
        if (block.startsWith("## ")) {
          return <h3 key={i} className="text-base font-semibold">{inlineToNodes(block.slice(3), `h-${i}`)}</h3>;
        }
        if (block.startsWith("# ")) {
          return <h2 key={i} className="text-lg font-semibold tracking-tight">{inlineToNodes(block.slice(2), `h-${i}`)}</h2>;
        }
        return <p key={i}>{inlineToNodes(block, `p-${i}`)}</p>;
      })}
    </div>
  );
}
