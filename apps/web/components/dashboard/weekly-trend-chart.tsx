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
  aggregateByWeek,
  compareByName,
  type Metric,
} from "@/lib/dashboard/aggregations";
import { formatAxisTick, formatMetricTotal, formatWeekLabel } from "@/lib/dashboard/format";
import type { LearningEvent } from "@/lib/events/learning-event";

/** Palette cycles per source; steady order keeps colors stable across renders. */
const SOURCE_COLORS = [
  "#525252",
  "#0ea5e9",
  "#10b981",
  "#f59e0b",
  "#ef4444",
  "#a855f7",
  "#6366f1",
  "#14b8a6",
] as const;

interface WeeklyTrendChartProps {
  events: readonly LearningEvent[];
  metric: Metric;
}

/** Stacked weekly bars — when the learning happened, split by AI tool. */
export function WeeklyTrendChart({ events, metric }: WeeklyTrendChartProps) {
  const data = useMemo(
    () =>
      aggregateByWeek(events, metric).map((week) => ({
        weekStart: week.weekStart,
        label: formatWeekLabel(week.weekStart),
        ...week.bySource,
      })),
    [events, metric],
  );
  const sources = useMemo(
    () =>
      [...new Set(events.map((event) => event.sourceTool))].sort(compareByName),
    [events],
  );

  if (data.length === 0) {
    return (
      <p className="text-sm text-neutral-500 dark:text-neutral-400">
        No events in this window yet.
      </p>
    );
  }

  return (
    <div aria-label="Learning activity over time" className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="label"
            tickLine={false}
            axisLine={false}
            fontSize={12}
          />
          <YAxis
            type="number"
            tickLine={false}
            axisLine={false}
            fontSize={12}
            width={40}
            allowDecimals={false}
            tickFormatter={(value) => formatAxisTick(Number(value), metric)}
          />
          <Tooltip
            formatter={(value) => formatMetricTotal(Number(value), metric)}
          />
          <Legend />
          {sources.map((source, index) => (
            <Bar
              key={source}
              dataKey={source}
              stackId="week"
              fill={SOURCE_COLORS[index % SOURCE_COLORS.length]}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
