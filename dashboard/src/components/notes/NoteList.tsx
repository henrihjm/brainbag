import Link from "next/link";
import { TagChip } from "@/components/ui/TagChip";
import { noteHref } from "@/lib/note-path";
import { formatTimestamp } from "@/lib/ui/format";
import type { Entity } from "@/lib/store";

/**
 * Dense data table of notes (spec: title, type, tags, modified). The title
 * links into detail; tag chips link into the filtered browser.
 */
export function NoteList({ entities }: { entities: Entity[] }) {
  return (
    <table className="w-full border-collapse text-sm">
      <thead>
        <tr className="border-b border-hairline text-left">
          <th scope="col" className="py-2 pr-4 font-mono text-[11px] font-normal uppercase tracking-widest text-muted">Title</th>
          <th scope="col" className="py-2 pr-4 font-mono text-[11px] font-normal uppercase tracking-widest text-muted">Type</th>
          <th scope="col" className="py-2 pr-4 font-mono text-[11px] font-normal uppercase tracking-widest text-muted">Tags</th>
          <th scope="col" className="py-2 text-right font-mono text-[11px] font-normal uppercase tracking-widest text-muted">Modified</th>
        </tr>
      </thead>
      <tbody>
        {entities.map((entity) => (
          <tr key={entity.path} className="border-b border-hairline last:border-none">
            <td className="py-2 pr-4">
              <Link href={noteHref(entity.path)} className="font-medium text-foreground underline-offset-4 hover:underline">
                {entity.title}
              </Link>
            </td>
            <td className="py-2 pr-4 font-mono text-xs text-muted">{entity.type}</td>
            <td className="py-2 pr-4">
              <span className="flex flex-wrap gap-1">
                {entity.tags.map((tag) => (
                  <TagChip key={tag} tag={tag} />
                ))}
              </span>
            </td>
            <td className="py-2 text-right font-mono text-xs text-muted">{formatTimestamp(entity.updatedAt)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
