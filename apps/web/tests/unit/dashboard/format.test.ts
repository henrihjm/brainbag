import { describe, expect, it } from "vitest";

import {
  formatDuration,
  formatMetricTotal,
  formatShare,
  formatWeekLabel,
} from "@/lib/dashboard/format";

describe("formatDuration", () => {
  it("formats sub-hour durations in minutes", () => {
    expect(formatDuration(300_000)).toBe("5m");
    expect(formatDuration(0)).toBe("0m");
  });

  it("rounds to the nearest minute", () => {
    expect(formatDuration(90_000)).toBe("2m");
  });

  it("formats whole hours without minutes", () => {
    expect(formatDuration(3_600_000)).toBe("1h");
  });

  it("formats hours and minutes together", () => {
    expect(formatDuration(20_400_000)).toBe("5h 40m");
  });
});

describe("formatMetricTotal", () => {
  it("formats counts with the interaction noun", () => {
    expect(formatMetricTotal(0, "events")).toBe("0 interactions");
    expect(formatMetricTotal(1, "events")).toBe("1 interaction");
    expect(formatMetricTotal(41, "events")).toBe("41 interactions");
  });

  it("formats active time as a duration", () => {
    expect(formatMetricTotal(300_000, "activeTime")).toBe("5m");
  });
});

describe("formatShare", () => {
  it("formats a share as a rounded percent", () => {
    expect(formatShare(0.413)).toBe("41%");
    expect(formatShare(0.055)).toBe("6%");
    expect(formatShare(1)).toBe("100%");
  });
});

describe("formatWeekLabel", () => {
  it("formats a week start as a short UTC date", () => {
    expect(formatWeekLabel("2026-09-21")).toBe("Sep 21");
    expect(formatWeekLabel("2026-01-05")).toBe("Jan 5");
  });
});
