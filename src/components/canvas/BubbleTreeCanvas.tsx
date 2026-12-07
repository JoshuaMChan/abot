"use client";

import { useCallback, useEffect, useMemo } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { ArrowDownUp, ArrowLeftRight, Maximize2, Sparkles } from "lucide-react";

import { BubbleNodeCard, type BubbleNodeActions } from "@/components/canvas/BubbleNode";
import { SelectionQuoteMenu } from "@/components/canvas/SelectionQuoteMenu";
import { Button } from "@/components/ui/button";
import {
  computeBubbleTreeLayout,
  type BubbleFlowNode,
  type LayoutDirection,
} from "@/lib/layout";
import type { BubbleNodeDto } from "@/types/canvas";

interface BubbleTreeCanvasProps {
  canvasTitle: string;
  categoryName: string | null;
  isClassifying: boolean;
  bubbles: BubbleNodeDto[];
  direction: LayoutDirection;
  onChangeDirection: (direction: LayoutDirection) => void;
  actions: BubbleNodeActions;
  onQuoteReply: (parentBubbleId: string, quotedSnippet: string) => void;
}

function BubbleTreeCanvasInner({
  canvasTitle,
  categoryName,
  isClassifying,
  bubbles,
  direction,
  onChangeDirection,
  actions,
  onQuoteReply,
}: BubbleTreeCanvasProps) {
  const { fitView } = useReactFlow();

  const { nodes, edges } = useMemo(
    () => computeBubbleTreeLayout(bubbles, direction),
    [bubbles, direction],
  );

  const nodeTypes = useMemo(
    () => ({
      bubble: (props: NodeProps<BubbleFlowNode>) => (
        <BubbleNodeCard {...props} actions={actions} />
      ),
    }),
    [actions],
  );

  const handleFitView = useCallback(() => {
    window.requestAnimationFrame(() => {
      void fitView({ padding: 0.2, duration: 240 });
    });
  }, [fitView]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fitView({ padding: 0.2, duration: 220 });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [bubbles.length, direction, fitView]);

  return (
    <div className="relative flex h-full flex-1 flex-col overflow-hidden bg-background">
      <header className="z-10 flex items-center justify-between gap-4 border-b border-border bg-background/95 px-4 py-2.5 backdrop-blur">
        <div className="flex min-w-0 items-center gap-2.5">
          <h1 className="truncate text-sm font-semibold text-foreground">
            {canvasTitle}
          </h1>
          {isClassifying ? (
            <span
              data-testid="canvas-classifying-badge"
              className="inline-flex animate-pulse items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-300"
            >
              <Sparkles className="size-3" />
              Classifying...
            </span>
          ) : categoryName ? (
            <span
              data-testid="canvas-header-category"
              className="inline-flex items-center rounded-full bg-secondary px-2.5 py-0.5 text-xs font-medium text-secondary-foreground"
            >
              {categoryName}
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            data-testid="layout-direction-toggle"
            onClick={() => onChangeDirection(direction === "LR" ? "TB" : "LR")}
            className="h-8 gap-1.5 px-2.5 text-xs"
          >
            {direction === "LR" ? (
              <>
                <ArrowLeftRight className="size-3.5" />
                Left-to-Right
              </>
            ) : (
              <>
                <ArrowDownUp className="size-3.5" />
                Top-to-Bottom
              </>
            )}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            data-testid="fit-view-button"
            onClick={handleFitView}
            className="h-8 gap-1.5 px-2.5 text-xs"
          >
            <Maximize2 className="size-3.5" />
            Fit View
          </Button>
        </div>
      </header>

      <div className="relative flex-1">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={true}
          edgesFocusable={false}
          panOnDrag={true}
          zoomOnDoubleClick={false}
          minZoom={0.25}
          maxZoom={1.75}
          fitView
          fitViewOptions={{ padding: 0.2 }}
        >
          <Background variant={BackgroundVariant.Dots} gap={20} size={1} />
          <Controls showInteractive={false} />
        </ReactFlow>

        <SelectionQuoteMenu onQuoteReply={onQuoteReply} />
      </div>
    </div>
  );
}

/**
 * Pure Tree React Flow canvas with deterministic dagre auto-layout and
 * selection-only interaction (no node or edge dragging).
 */
export function BubbleTreeCanvas(props: BubbleTreeCanvasProps) {
  return (
    <ReactFlowProvider>
      <BubbleTreeCanvasInner {...props} />
    </ReactFlowProvider>
  );
}
