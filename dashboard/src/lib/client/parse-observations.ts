import type { Observation } from "@/lib/store";

/**
 * Parse the create-form's observations textarea: one observation per line,
 * basic-memory grammar `- [category] content #tag`.
 */
export function parseObservationLines(text: string): { observations: Observation[]; errors: string[] } {
  const observations: Observation[] = [];
  const errors: string[] = [];
  for (const [index, line] of text.split("\n").entries()) {
    const trimmed = line.trim();
    if (trimmed === "") continue;
    const match = /^- \[([^\]]+)\]\s*(.+)$/.exec(trimmed);
    if (!match) {
      errors.push(`Line ${index + 1}: expected "- [category] content" — got "${trimmed}"`);
      continue;
    }
    const [, category, rest] = match;
    const tags = [...rest.matchAll(/(?:^|\s)#([^\s#]+)/g)].map((m) => m[1]);
    const content = rest.replace(/(?:^|\s)#[^\s#]+/g, "").trim();
    observations.push({ category: category.trim(), content, tags });
  }
  return { observations, errors };
}
