// Graph surface: sigma.js canvas (client-only dynamic import) plus an
// accessible list view of the same nodes and edges — a WebGL canvas is
// invisible to screen readers, so the list is the first-class path.
"use client";

import dynamic from "next/dynamic";
import type { GraphData } from "../lib/types";

const GraphStage = dynamic(() => import("./GraphStage"), {
  ssr: false,
  loading: () => (
    <p role="status" className="p-6 text-sm text-neutral-500">
      Loading graph…
    </p>
  ),
});

interface GraphCanvasProps {
  graph: GraphData;
  onOpenNote: (path: string) => void;
}

export function GraphCanvas({ graph, onOpenNote }: GraphCanvasProps) {
  if (graph.nodes.length === 0) {
    return (
      <p className="text-sm text-neutral-500">
        No notes to graph yet — link notes with [[wikilinks]] and the graph
        will fill in.
      </p>
    );
  }

  return (
    <div className="space-y-8">
      <div
        data-testid="graph-canvas"
        role="img"
        aria-label="Knowledge graph visualization; use the list below for accessible navigation"
        className="overflow-hidden rounded-xl border border-neutral-200"
      >
        <GraphStage graph={graph} onOpenNote={onOpenNote} />
      </div>

      <section aria-labelledby="graph-list-heading">
        <h3 id="graph-list-heading" className="text-sm font-semibold text-neutral-700">
          Notes in graph ({graph.nodes.length})
        </h3>
        <ul className="mt-2 grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
          {graph.nodes.map((node) => (
            <li key={node.id}>
              <button
                type="button"
                onClick={() => onOpenNote(node.path)}
                className="block w-full rounded-md px-3 py-2 text-left text-sm hover:bg-neutral-50"
              >
                {node.label}
              </button>
            </li>
          ))}
        </ul>

        {graph.edges.length > 0 && (
          <>
            <h4 className="mt-6 text-sm font-semibold text-neutral-700">
              Links ({graph.edges.length})
            </h4>
            <ul className="mt-2 space-y-1 text-sm text-neutral-600">
              {graph.edges.map((edge, index) => (
                <li key={`${edge.source}->${edge.target}-${index}`} className="font-mono text-xs">
                  {edge.source} → {edge.target}
                  <span className="text-neutral-400"> ({edge.kind})</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}
