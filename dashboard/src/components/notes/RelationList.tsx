import Link from "next/link";
import { noteHref } from "@/lib/note-path";
import type { Relation } from "@/lib/store";

/** Relations as navigable links; dangling wikilinks render distinctly (spec sketch). */
export function RelationList({ relations }: { relations: Relation[] }) {
  if (relations.length === 0) return <p className="text-sm text-muted">No relations.</p>;
  return (
    <ul className="flex flex-col gap-1.5">
      {relations.map((relation, i) => (
        <li key={i} className="text-sm leading-6">
          <span className="text-muted">{relation.predicate}</span>{" "}
          {relation.resolvedTo ? (
            <Link
              href={noteHref(relation.resolvedTo)}
              className="font-medium text-foreground underline underline-offset-4 hover:opacity-70"
            >
              [[{relation.target}]]
            </Link>
          ) : (
            <span className="font-mono text-xs text-muted" title="Dangling link — target note does not exist">
              [[{relation.target}]] (dangling)
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}
