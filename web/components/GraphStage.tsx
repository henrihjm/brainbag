// The sigma.js stage. Loaded only via next/dynamic with ssr:false from
// GraphCanvas — WebGL never renders on the server. Layout is computed
// synchronously (no animation frames run at all); with prefers-reduced-motion
// even the force refinement pass is skipped and nodes stay on a circle.
"use client";

import { useEffect, useMemo } from "react";
import Graph from "graphology";
import { circular } from "graphology-layout";
import forceAtlas2 from "graphology-layout-forceatlas2";
import { SigmaContainer, useRegisterEvents, useSigma } from "@react-sigma/core";
import type { GraphData } from "../lib/types";
import { useReducedMotion } from "../lib/use-reduced-motion";

function buildLayout(data: GraphData, refine: boolean): Graph {
  const graph = new Graph();
  for (const node of data.nodes) {
    graph.addNode(node.id, {
      label: node.label,
      notePath: node.path,
      size: 4,
      x: 0,
      y: 0,
    });
  }
  for (const edge of data.edges) {
    if (
      graph.hasNode(edge.source) &&
      graph.hasNode(edge.target) &&
      !graph.hasEdge(edge.source, edge.target)
    ) {
      graph.addEdge(edge.source, edge.target, { size: 1 });
    }
  }
  circular.assign(graph);
  if (refine && graph.order > 1) {
    forceAtlas2.assign(graph, {
      iterations: 60,
      settings: { gravity: 1, scalingRatio: 8, barnesHutOptimize: true },
    });
  }
  return graph;
}

function GraphEvents({ onOpenNote }: { onOpenNote: (path: string) => void }) {
  const registerEvents = useRegisterEvents();
  const sigma = useSigma();

  useEffect(() => {
    registerEvents({
      clickNode: (event) => {
        const path = sigma.getGraph().getNodeAttribute(event.node, "notePath") as
          | string
          | undefined;
        if (path) onOpenNote(path);
      },
    });
  }, [registerEvents, sigma, onOpenNote]);

  return null;
}

interface GraphStageProps {
  graph: GraphData;
  onOpenNote: (path: string) => void;
}

export default function GraphStage({ graph, onOpenNote }: GraphStageProps) {
  const reducedMotion = useReducedMotion();
  const layout = useMemo(
    () => buildLayout(graph, !reducedMotion),
    [graph, reducedMotion],
  );

  return (
    <div data-layout={reducedMotion ? "circular" : "force"} className="h-[420px] w-full">
      <SigmaContainer
        graph={layout}
        style={{ height: 420, width: "100%" }}
        settings={{ allowInvalidContainer: true }}
      >
        <GraphEvents onOpenNote={onOpenNote} />
      </SigmaContainer>
    </div>
  );
}
