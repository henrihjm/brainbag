import Link from "next/link";
import { noteHref } from "@/lib/note-path";
import type { Relation } from "@/lib/store";

/** "Linked from" — relations in other notes that resolve to this one (provenance). */
export function BacklinkPanel({ backlinks }: { backlinks: Relation[] }) {
  return (
    <div className="flex flex-col gap-2 rounded-md border border-hairline p-5">
      <p className="font-mono text-[11px] uppercase tracking-widest text-muted">Linked from</p>
      {backlinks.length === 0 ? (
        <p className="text-sm text-muted">No other note links here yet.</p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {backlinks.map((backlink, i) => (
            <li key={i} className="text-sm leading-6">
              {backlink.sourcePath ? (
                <Link
                  href={noteHref(backlink.sourcePath)}
                  className="font-medium text-foreground underline underline-offset-4 hover:opacity-70"
                >
                  {backlink.sourcePath}
                </Link>
              ) : (
                <span className="text-foreground">{backlink.target}</span>
              )}
              <span className="text-muted"> — {backlink.predicate}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
