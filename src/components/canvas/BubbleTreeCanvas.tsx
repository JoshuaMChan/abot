"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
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
import {
  ArrowDownUp,
  ArrowLeftRight,
  CornerDownRight,
  Maximize2,
  Send,
  Sparkles,
  Square,
} from "lucide-react";

import { BubbleNodeCard, type BubbleNodeActions } from "@/components/canvas/BubbleNode";
import { ModelModeSelector } from "@/components/canvas/ModelModeSelector";
import { SelectionQuoteMenu } from "@/components/canvas/SelectionQuoteMenu";
import { Button } from "@/components/ui/button";
import {
  computeBubbleTreeLayout,
  type BubbleFlowNode,
  type LayoutDirection,
} from "@/lib/layout";
import type { BubbleNodeDto } from "@/types/canvas";
import type { ModelMode } from "@/types/chat";

interface BubbleTreeCanvasProps {
  canvasTitle: string;
  categoryName: string | null;
  isClassifying: boolean;
  bubbles: BubbleNodeDto[];
  direction: LayoutDirection;
  onChangeDirection: (direction: LayoutDirection) => void;
  actions: BubbleNodeActions;
  focusRequest: { bubbleId: string; nonce: number } | null;
  highlightedBubbleId: string | null;
  onQuoteReply: (parentBubbleId: string, quotedSnippet: string) => void;
  onDirectReply: (parentBubbleId: string) => void;
  onQuickReply: (params: {
    parentBubbleId: string;
    prompt: string;
    selectedModelMode: ModelMode;
  }) => void;
}

function BubbleTreeCanvasInner({
  canvasTitle,
  categoryName,
  isClassifying,
  bubbles,
  direction,
  onChangeDirection,
  actions,
  focusRequest,
  highlightedBubbleId,
  onQuoteReply,
  onDirectReply,
  onQuickReply,
}: BubbleTreeCanvasProps) {
  const { fitView } = useReactFlow();
  const [selectedBubbleId, setSelectedBubbleId] = useState<string | null>(null);
  const [quickPrompt, setQuickPrompt] = useState("");
  const [quickModelMode, setQuickModelMode] = useState<ModelMode>("auto");

  const { nodes, edges } = useMemo(
    () => computeBubbleTreeLayout(bubbles, direction),
    [bubbles, direction],
  );

  const replyTargetBubble = useMemo(() => {
    const replyable = bubbles.filter(
      (b) => b.status === "completed" || b.status === "error",
    );
    if (replyable.length === 0) {
      return null;
    }
    if (selectedBubbleId) {
      const match = replyable.find((b) => b.id === selectedBubbleId);
      if (match) {
        return match;
      }
    }
    return replyable[replyable.length - 1];
  }, [bubbles, selectedBubbleId]);

  const nodeTypes = useMemo(
    () => ({
      bubble: (props: NodeProps<BubbleFlowNode>) => (
        <BubbleNodeCard
          {...props}
          actions={actions}
          isHighlighted={props.id === highlightedBubbleId}
        />
      ),
    }),
    [actions, highlightedBubbleId],
  );

  const handleFitView = useCallback(() => {
    window.requestAnimationFrame(() => {
      void fitView({ padding: 0.08, duration: 220 });
    });
  }, [fitView]);

  useEffect(() => {
    if (focusRequest && Date.now() - focusRequest.nonce < 600) {
      return;
    }
    const timer = window.setTimeout(() => {
      void fitView({ padding: 0.08, duration: 200 });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [bubbles.length, direction, fitView, focusRequest]);

  useEffect(() => {
    if (!focusRequest) {
      return;
    }
    if (!nodes.some((n) => n.id === focusRequest.bubbleId)) {
      return;
    }
    setSelectedBubbleId(focusRequest.bubbleId);
    const timer = window.setTimeout(() => {
      void fitView({
        nodes: [{ id: focusRequest.bubbleId }],
        duration: 420,
        padding: 0.35,
        maxZoom: 1.05,
      });
    }, 90);
    return () => window.clearTimeout(timer);
  }, [focusRequest, nodes, fitView]);

  const submitQuickReply = () => {
    const trimmed = quickPrompt.trim();
    if (!trimmed || !replyTargetBubble || actions.isStreamingTurn) {
      return;
    }
    setQuickPrompt("");
    onQuickReply({
      parentBubbleId: replyTargetBubble.id,
      prompt: trimmed,
      selectedModelMode: quickModelMode,
    });
  };

  return (
    <div className="relative flex h-full flex-1 flex-col overflow-hidden bg-background">
      <header className="z-10 flex h-9 items-center justify-between gap-3 border-b border-border bg-background/95 px-3 backdrop-blur">
        <div className="flex min-w-0 items-center gap-2">
          <h1 className="truncate text-xs font-semibold text-foreground">
            {canvasTitle}
          </h1>
          {isClassifying ? (
            <span
              data-testid="canvas-classifying-badge"
              className="inline-flex animate-pulse items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-300"
            >
              <Sparkles className="size-2.5" />
              Classifying...
            </span>
          ) : categoryName ? (
            <span
              data-testid="canvas-header-category"
              className="inline-flex items-center rounded-full bg-secondary px-2 py-0.5 text-[11px] font-medium text-secondary-foreground"
            >
              {categoryName}
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5">
          {actions.isStreamingTurn ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-testid="canvas-stop-button"
              onClick={actions.onStopGeneration}
              className="h-7 gap-1 px-2 text-[11px]"
            >
              <Square className="size-2.5 fill-current" />
              Stop
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant="outline"
            data-testid="layout-direction-toggle"
            onClick={() => onChangeDirection(direction === "LR" ? "TB" : "LR")}
            className="h-7 gap-1 px-2 text-[11px]"
          >
            {direction === "LR" ? (
              <>
                <ArrowLeftRight className="size-3" />
                Horizontal
              </>
            ) : (
              <>
                <ArrowDownUp className="size-3" />
                Vertical
              </>
            )}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            data-testid="fit-view-button"
            onClick={handleFitView}
            className="h-7 gap-1 px-2 text-[11px]"
          >
            <Maximize2 className="size-3" />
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
          fitViewOptions={{ padding: 0.08 }}
          onNodeClick={(_, node) => setSelectedBubbleId(node.id)}
        >
          <Background variant={BackgroundVariant.Dots} gap={20} size={1} />
          <Controls showInteractive={false} />
        </ReactFlow>

        <SelectionQuoteMenu
          onQuoteReply={({ parentBubbleId, quotedSnippet }) =>
            onQuoteReply(parentBubbleId, quotedSnippet)
          }
          onDirectReply={onDirectReply}
        />
      </div>

      {replyTargetBubble ? (
        <div
          data-testid="bottom-reply-bar"
          className="z-10 border-t border-border bg-background/95 px-3 py-1.5 backdrop-blur"
        >
          <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-1.5">
            <span
              title={replyTargetBubble.userPrompt}
              className="inline-flex max-w-[140px] shrink-0 items-center gap-1 truncate rounded bg-secondary px-2 py-1 text-[11px] font-medium text-secondary-foreground"
            >
              <CornerDownRight className="size-3 shrink-0 text-primary" />
              <span className="truncate">
                {replyTargetBubble.shortTitle || replyTargetBubble.userPrompt}
              </span>
            </span>

            <textarea
              rows={1}
              value={quickPrompt}
              data-testid="bottom-reply-input"
              onChange={(e) => setQuickPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  submitQuickReply();
                }
              }}
              placeholder="Reply..."
              className="h-8 min-h-8 max-h-24 min-w-[160px] flex-1 resize-none rounded-md border border-input bg-background px-2.5 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            />

            <div className="ml-auto flex shrink-0 items-center gap-1.5">
              <ModelModeSelector
                compact
                value={quickModelMode}
                onChange={setQuickModelMode}
                disabled={actions.isStreamingTurn}
              />

              {actions.isStreamingTurn ? (
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  data-testid="bottom-reply-stop"
                  onClick={actions.onStopGeneration}
                  className="h-8 gap-1 px-2.5 text-xs"
                >
                  <Square className="size-3 fill-current" />
                  Stop
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  data-testid="bottom-reply-send"
                  disabled={!quickPrompt.trim()}
                  onClick={submitQuickReply}
                  className="h-8 gap-1 px-2.5 text-xs"
                >
                  <Send className="size-3" />
                  Send
                </Button>
              )}
            </div>
          </div>
        </div>
      ) : null}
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
