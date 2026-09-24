import type { Metric, SourceShare } from "@/lib/dashboard/aggregations";
import { formatMetricTotal, formatShare } from "@/lib/dashboard/format";

interface SourceRankingProps {
  shares: SourceShare[];
  metric: Metric;
}

/**
 * The headline answer: AI tools ranked by learning share. Rendered as a
 * plain ranked list with proportional bars so order and percentages stay
 * readable (and testable) without a chart runtime.
 */
export function SourceRanking({ shares, metric }: SourceRankingProps) {
  return (
    <ol aria-label="Learning activity by AI tool" className="space-y-4">
      {shares.map((share) => (
        <li key={share.source}>
          <div className="flex items-baseline justify-between gap-4 text-sm">
            <span className="font-medium">
              {share.rank}. {share.source}
            </span>
            <span className="text-neutral-500 dark:text-neutral-400">
              {formatMetricTotal(share.total, metric)} ·{" "}
              {formatShare(share.share)}
            </span>
          </div>
          <div
            className="mt-1.5 h-2 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800"
            role="presentation"
          >
            <div
              className="h-full rounded-full bg-neutral-900 dark:bg-white"
              style={{ width: `${Math.round(share.share * 100)}%` }}
            />
          </div>
        </li>
      ))}
    </ol>
  );
}
