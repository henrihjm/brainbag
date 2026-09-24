import Link from "next/link";

/**
 * A tag as a hairline chip. Links into the Notes browser filtered on the tag;
 * `active` marks the chip as the currently-applied filter.
 */
export function TagChip({ tag, count, active = false }: { tag: string; count?: number; active?: boolean }) {
  return (
    <Link
      href={`/notes?tag=${encodeURIComponent(tag)}`}
      className={`inline-flex h-6 items-center gap-1 rounded-full border border-hairline px-2.5 font-mono text-[11px] transition-colors ${
        active ? "bg-foreground text-background" : "text-muted hover:bg-neutral-100 hover:text-foreground"
      }`}
    >
      #{tag}
      {count !== undefined ? <span className={active ? "opacity-60" : "text-muted"}>{count}</span> : null}
    </Link>
  );
}
