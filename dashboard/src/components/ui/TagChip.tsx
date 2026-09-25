import Link from "next/link";

/**
 * A tag as a hairline chip. By default it links into the Notes browser
 * filtered on the tag; pass `href` to override (the FilterBar clears the tag
 * when the chip is the currently-applied filter). `active` marks that state.
 */
export function TagChip({
  tag,
  count,
  active = false,
  href,
}: {
  tag: string;
  count?: number;
  active?: boolean;
  href?: string;
}) {
  return (
    <Link
      href={href ?? `/notes?tag=${encodeURIComponent(tag)}`}
      aria-current={active ? "true" : undefined}
      className={`inline-flex h-6 items-center gap-1 rounded-full border border-hairline px-2.5 font-mono text-[11px] transition-colors ${
        active ? "bg-foreground text-background" : "text-muted hover:bg-neutral-100 hover:text-foreground"
      }`}
    >
      #{tag}
      {count !== undefined ? <span className={active ? "opacity-60" : "text-muted"}>{count}</span> : null}
    </Link>
  );
}
