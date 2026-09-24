"use client";

import { METRICS, type Metric } from "@/lib/dashboard/aggregations";
import { METRIC_LABELS } from "@/lib/dashboard/format";

interface MetricSwitchProps {
  metric: Metric;
  onChange: (metric: Metric) => void;
}

/** Segmented control flipping every dashboard view between metrics. */
export function MetricSwitch({ metric, onChange }: MetricSwitchProps) {
  return (
    <div
      role="group"
      aria-label="Metric"
      className="inline-flex rounded-full border border-neutral-200 p-0.5 dark:border-neutral-800"
    >
      {METRICS.map((candidate) => {
        const active = candidate === metric;
        return (
          <button
            key={candidate}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(candidate)}
            className={`rounded-full px-4 py-1.5 text-sm font-medium transition-colors ${
              active
                ? "bg-neutral-900 text-white dark:bg-white dark:text-neutral-900"
                : "text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100"
            }`}
          >
            {METRIC_LABELS[candidate]}
          </button>
        );
      })}
    </div>
  );
}
