import type { Observation } from "@/lib/store";

/**
 * Observations grouped by category (spec), categories in first-appearance
 * order, items within a category in file order.
 */
export function ObservationList({ observations }: { observations: Observation[] }) {
  const byCategory = new Map<string, Observation[]>();
  for (const observation of observations) {
    const bucket = byCategory.get(observation.category);
    byCategory.set(observation.category, [...(bucket ?? []), observation]);
  }

  return (
    <div className="flex flex-col gap-5">
      {[...byCategory.entries()].map(([category, items]) => (
        <div key={category} className="flex flex-col gap-2">
          <p className="font-mono text-[11px] uppercase tracking-widest text-muted">{category}</p>
          <ul className="flex flex-col gap-1.5">
            {items.map((item, i) => (
              <li key={i} className="text-sm leading-6 text-foreground">
                {item.content}
                {item.tags.length > 0 ? (
                  <span className="ml-2 font-mono text-[11px] text-muted">
                    {item.tags.map((t) => `#${t}`).join(" ")}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
