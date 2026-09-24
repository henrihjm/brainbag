"use client";

import { useRouter } from "next/navigation";

/** Sort control: one select mapping combined orderings to sortBy/sortDir params. */
const SORT_OPTIONS = [
  { value: "updated-desc", label: "Updated (newest first)", sortBy: "updatedAt", sortDir: "desc" },
  { value: "updated-asc", label: "Updated (oldest first)", sortBy: "updatedAt", sortDir: "asc" },
  { value: "title-asc", label: "Title (A–Z)", sortBy: "title", sortDir: "asc" },
  { value: "title-desc", label: "Title (Z–A)", sortBy: "title", sortDir: "desc" },
  { value: "type-asc", label: "Type (A–Z)", sortBy: "type", sortDir: "asc" },
  { value: "type-desc", label: "Type (Z–A)", sortBy: "type", sortDir: "desc" },
] as const;

export function SortSelect({
  sortBy,
  sortDir,
  current,
}: {
  sortBy: string;
  sortDir: string;
  current: { folder?: string; type?: string; tag?: string };
}) {
  const router = useRouter();
  const value = `${sortBy}-${sortDir}`;

  return (
    <label className="flex items-center gap-2 text-sm text-muted">
      <span className="font-mono text-[11px] uppercase tracking-widest">Sort</span>
      <select
        value={SORT_OPTIONS.some((o) => o.value === value) ? value : "updated-desc"}
        onChange={(e) => {
          const option = SORT_OPTIONS.find((o) => o.value === e.target.value);
          if (!option) return;
          const params = new URLSearchParams();
          if (current.folder) params.set("folder", current.folder);
          if (current.type) params.set("type", current.type);
          if (current.tag) params.set("tag", current.tag);
          params.set("sortBy", option.sortBy);
          params.set("sortDir", option.sortDir);
          router.push(`/notes?${params.toString()}`);
        }}
        className="h-8 rounded-md border border-hairline bg-background px-2 text-sm text-foreground"
      >
        {SORT_OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
