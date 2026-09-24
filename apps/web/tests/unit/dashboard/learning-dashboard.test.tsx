// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

import {
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";

import { LearningDashboard } from "@/components/dashboard/learning-dashboard";
import type {
  EventRepository,
  SaveResult,
} from "@/lib/events/event-repository";
import type { LearningEvent } from "@/lib/events/learning-event";
import { makeLearningEvent } from "@/lib/events/testing";

// Charts stay stubbed: component tests assert structure, order, and state
// flow, not Recharts internals (which need a real layout engine).
vi.mock("recharts", () => {
  const stub = (testId: string) => {
    const RechartsStub = ({ children }: { children?: ReactNode }) => (
      <div data-testid={testId}>{children}</div>
    );
    RechartsStub.displayName = `RechartsStub(${testId})`;
    return RechartsStub;
  };
  return {
    Bar: stub("bar"),
    BarChart: stub("bar-chart"),
    CartesianGrid: stub("cartesian-grid"),
    Legend: stub("legend"),
    ResponsiveContainer: stub("responsive-container"),
    Tooltip: stub("tooltip"),
    XAxis: stub("x-axis"),
    YAxis: stub("y-axis"),
  };
});

// Hermetic registry: the import flow must be tested without depending on
// whatever connectors the importers slice has registered globally. Defined
// inline — vi.mock factories are hoisted above imports.
vi.mock("@/lib/connectors/connector-registry", () => {
  const connectors = new Map<string, unknown>();
  return {
    connectorRegistry: {
      register: (connector: { id: string }) => {
        connectors.set(connector.id, connector);
      },
      get: (id: string) => connectors.get(id),
      list: () => [...connectors.values()],
      findByFile: () => undefined,
    },
  };
});

function stubRepository(
  initial: LearningEvent[] = [],
): EventRepository & { saveCalls: number } {
  const stored = [...initial];
  let saveCalls = 0;
  return {
    get saveCalls() {
      return saveCalls;
    },
    async save(incoming: LearningEvent[]): Promise<SaveResult> {
      saveCalls += 1;
      stored.push(...incoming);
      return { imported: incoming.length, skipped: 0 };
    },
    async list() {
      return [...stored];
    },
    async count() {
      return stored.length;
    },
    async delete() {
      return false;
    },
    async clear() {
      stored.length = 0;
    },
  };
}

afterEach(cleanup);

describe("LearningDashboard", () => {
  it("renders the loading state before the store answers", async () => {
    let resolveList: (events: LearningEvent[]) => void = () => {};
    const repository = stubRepository();
    const deferred = Object.assign(repository, {
      list: () =>
        new Promise<LearningEvent[]>((resolve) => {
          resolveList = resolve;
        }),
    });

    render(<LearningDashboard repository={deferred} />);

    expect(
      screen.getByText("Loading your learning library…"),
    ).toBeInTheDocument();
    resolveList([makeLearningEvent()]);
    await screen.findByText("1. ChatGPT");
  });

  it("ranks AI tools in aggregate order under the event-count metric", async () => {
    const events = [
      makeLearningEvent({ sourceTool: "Claude" }),
      makeLearningEvent({ sourceTool: "Claude" }),
      makeLearningEvent({ sourceTool: "ChatGPT" }),
      makeLearningEvent({ sourceTool: "ChatGPT" }),
      makeLearningEvent({ sourceTool: "ChatGPT" }),
      makeLearningEvent({ sourceTool: "Gemini" }),
    ];

    render(<LearningDashboard repository={stubRepository(events)} />);

    await screen.findByText("1. ChatGPT");
    expect(screen.getByText("2. Claude")).toBeInTheDocument();
    expect(screen.getByText("3. Gemini")).toBeInTheDocument();
    expect(screen.getByText("3 interactions · 50%")).toBeInTheDocument();
    expect(screen.getByText("2 interactions · 33%")).toBeInTheDocument();
    expect(screen.getByText("1 interaction · 17%")).toBeInTheDocument();
    expect(
      screen.getByRole("group", { name: "Metric" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Event count" }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("re-renders every view as active time when the metric flips", async () => {
    const events = [
      makeLearningEvent({ sourceTool: "Cursor", activeMs: 90 * 60_000 }),
      makeLearningEvent({ sourceTool: "ChatGPT", activeMs: 30 * 60_000 }),
    ];

    render(<LearningDashboard repository={stubRepository(events)} />);
    // Under event count the two single-event sources tie and ChatGPT wins
    // the alphabetical tie-break — the switch is what must move Cursor up.
    await screen.findByText("1. ChatGPT");

    fireEvent.click(screen.getByRole("button", { name: "Active time" }));

    expect(await screen.findByText("1. Cursor")).toBeInTheDocument();
    expect(screen.getByText("1h 30m · 75%")).toBeInTheDocument();
    expect(screen.getByText("30m · 25%")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Active time" }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("shows the empty state with both recovery paths on a fresh store", async () => {
    render(<LearningDashboard repository={stubRepository()} />);

    expect(await screen.findByText("No sources connected yet")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Load demo data" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Import export file" }),
    ).toBeInTheDocument();
  });

  it("loads demo data through the repository and renders the ready view", async () => {
    const repository = stubRepository();

    render(<LearningDashboard repository={repository} />);
    fireEvent.click(await screen.findByRole("button", { name: "Load demo data" }));

    await screen.findByText("1. ChatGPT");
    expect(repository.saveCalls).toBe(1);
    expect(
      await screen.findByText(/Loaded .* from the demo generator/),
    ).toBeInTheDocument();
  });

  it("reports an unsupported import without writing anything", async () => {
    const repository = stubRepository();

    render(<LearningDashboard repository={repository} />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Import export file" }),
    );

    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(["{}"], "conversations.json", {
      type: "application/json",
    });
    Object.defineProperty(input, "files", { value: [file] });
    fireEvent.change(input);

    await screen.findByRole("alert");
    expect(
      screen.getByText(/Import failed — conversations\.json/),
    ).toBeInTheDocument();
    expect(screen.getByText(/Nothing was written/)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Choose another file" }),
    ).toBeInTheDocument();
    expect(repository.saveCalls).toBe(0);
  });

  it("offers a retry after the store fails to load", async () => {
    const failing = {
      async save() {
        return { imported: 0, skipped: 0 };
      },
      async list() {
        throw new Error("database unreachable");
      },
      async count() {
        return 0;
      },
      async delete() {
        return false;
      },
      async clear() {
        // no state to drop
      },
    };

    render(<LearningDashboard repository={failing} />);

    await screen.findByRole("alert");
    expect(screen.getByText(/database unreachable/)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Try again" }),
    ).toBeInTheDocument();
  });
});
