import dagre from "@dagrejs/dagre";
import { Position, type Edge, type Node } from "@xyflow/react";

import type { BubbleNodeDto } from "@/types/canvas";

export type LayoutDirection = "LR" | "TB";

export interface BubbleFlowNodeData extends Record<string, unknown> {
  bubble: BubbleNodeDto;
}

export type BubbleFlowNode = Node<BubbleFlowNodeData, "bubble">;

const COLLAPSED_WIDTH = 260;
const COLLAPSED_HEIGHT = 68;
const DRAFT_WIDTH = 450;
const EXPANDED_WIDTH = 480;

/**
 * Estimate deterministic node dimensions from bubble state so dagre
 * cleanly re-spaces nodes whenever bubbles are created, expanded, or collapsed.
 */
export function estimateBubbleDimensions(bubble: BubbleNodeDto): {
  width: number;
  height: number;
} {
  if (bubble.isCollapsed && bubble.status === "completed") {
    return { width: COLLAPSED_WIDTH, height: COLLAPSED_HEIGHT };
  }

  if (bubble.status === "draft") {
    return {
      width: DRAFT_WIDTH,
      height: bubble.quotedSnippet ? 330 : 260,
    };
  }

  const promptLines = Math.ceil((bubble.userPrompt.length || 40) / 50);
  const quoteLines = bubble.quotedSnippet
    ? Math.ceil(Math.min(bubble.quotedSnippet.length, 240) / 46) + 3
    : 0;
  const responseLines = Math.min(
    14,
    Math.max(4, Math.ceil((bubble.aiResponse.length || 80) / 48)),
  );

  const estimatedHeight = 180 + promptLines * 20 + quoteLines * 20 + responseLines * 22;
  return {
    width: EXPANDED_WIDTH,
    height: Math.max(260, Math.min(540, estimatedHeight)),
  };
}

/**
 * Compute deterministic Pure Tree node coordinates via dagre and derive
 * smooth non-interactive parent-child edges directly from bubble.parentId.
 */
export function computeBubbleTreeLayout(
  bubbles: BubbleNodeDto[],
  direction: LayoutDirection,
): {
  nodes: BubbleFlowNode[];
  edges: Edge[];
} {
  if (bubbles.length === 0) {
    return { nodes: [], edges: [] };
  }

  const graph = new dagre.graphlib.Graph();
  graph.setDefaultEdgeLabel(() => ({}));
  graph.setGraph({
    rankdir: direction,
    nodesep: 72,
    ranksep: 96,
    marginx: 40,
    marginy: 40,
  });

  const dimensionMap = new Map<string, { width: number; height: number }>();
  for (const bubble of bubbles) {
    const dims = estimateBubbleDimensions(bubble);
    dimensionMap.set(bubble.id, dims);
    graph.setNode(bubble.id, dims);
  }

  const bubbleIds = new Set(bubbles.map((b) => b.id));
  const edges: Edge[] = [];

  for (const bubble of bubbles) {
    if (bubble.parentId && bubbleIds.has(bubble.parentId)) {
      graph.setEdge(bubble.parentId, bubble.id);
      const isQuote = bubble.replyType === "quote_reply";
      edges.push({
        id: `edge-${bubble.parentId}-${bubble.id}`,
        source: bubble.parentId,
        target: bubble.id,
        type: "default",
        selectable: false,
        focusable: false,
        animated: bubble.status === "streaming",
        style: {
          stroke: isQuote ? "#6366f1" : "#64748b",
          strokeWidth: 2,
          strokeDasharray: isQuote ? "6 4" : undefined,
        },
      });
    }
  }

  dagre.layout(graph);

  const sourcePosition = direction === "LR" ? Position.Right : Position.Bottom;
  const targetPosition = direction === "LR" ? Position.Left : Position.Top;

  const nodes: BubbleFlowNode[] = bubbles.map((bubble) => {
    const dims = dimensionMap.get(bubble.id) ?? {
      width: EXPANDED_WIDTH,
      height: 280,
    };
    const pos = graph.node(bubble.id) as { x: number; y: number } | undefined;
    const centerX = pos?.x ?? 0;
    const centerY = pos?.y ?? 0;

    return {
      id: bubble.id,
      type: "bubble",
      position: {
        x: centerX - dims.width / 2,
        y: centerY - dims.height / 2,
      },
      data: { bubble },
      draggable: false,
      connectable: false,
      selectable: true,
      sourcePosition,
      targetPosition,
      style: {
        width: dims.width,
      },
    };
  });

  return { nodes, edges };
}
