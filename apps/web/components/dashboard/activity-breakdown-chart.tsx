"use client";

import { useMemo } from "react";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import {
  aggregateActivityBySource,
  type Metric,
} from "@/lib/dashboard/aggregations";
import {
  ACTIVITY_TYPE_LABELS,
  formatAxisTick,
  formatMetricTotal,
} from "@/lib/dashboard/format";
import {
  ACTIVITY_TYPES,
  type LearningEvent,
} from "@/lib/events/learning-event";

/** One hue per interaction shape, fixed so the legend reads consistently. */
const ACTIVITY_COLORS: Record<string, string> = {
  conversation: "#525252",
  prompt: "#0ea5e9",
  codeSession: "#10b981",
  agentRun: "#f59e0b",
};

interface ActivityBreakdownChartProps {
  events: readonly LearningEvent[];
  metric: Metric;
}

/**
 * Drill-down: how each AI tool's learning splits across interaction types
 * (conversations, prompts, code sessions, agent runs). Horizontal stacked
 * bars, sources ordered like the ranked view.
 */
export function ActivityBreakdownChart({
  events,
  metric,
}: ActivityBreakdownChartProps) {
  const data = useMemo(
    () =>
      aggregateActivityBySource(events, metric).map((mix) => ({
        source: mix.source,
        ...Object.fromEntries(
          mix.slices.map((slice) => [slice.activityType, slice.total]),
        ),
      })),
    [events, metric],
  );

  if (data.length === 0) {
    return (
      <p className="text-sm text-neutral-500 dark:text-neutral-400">
        No events in this window yet.
      </p>
    );
  }

  return (
    <div aria-label="Learning activity by type" className="h-72">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          layout="vertical"
          data={data}
          margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
        >
          <CartesianGrid strokeDasharray="3 3" horizontal={false} />
          <XAxis
            type="number"
            tickLine={false}
            axisLine={false}
            fontSize={12}
            allowDecimals={false}
            tickFormatter={(value) => formatAxisTick(Number(value), metric)}
          />
          <YAxis
            type="category"
            dataKey="source"
            tickLine={false}
            axisLine={false}
            fontSize={12}
            width={110}
          />
          <Tooltip
            formatter={(value) => formatMetricTotal(Number(value), metric)}
          />
          <Legend />
          {ACTIVITY_TYPES.map((activityType) => (
            <Bar
              key={activityType}
              dataKey={activityType}
              stackId="mix"
              name={ACTIVITY_TYPE_LABELS[activityType]}
              fill={ACTIVITY_COLORS[activityType]}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
