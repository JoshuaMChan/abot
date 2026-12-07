"use client";

import { useEffect, useRef, useState } from "react";
import { Handle, type NodeProps } from "@xyflow/react";
import {
  ChevronDown,
  ChevronRight,
  CornerDownRight,
  Loader2,
  Quote,
  Send,
  X,
} from "lucide-react";

import { MarkdownRenderer } from "@/components/canvas/MarkdownRenderer";
import { ModelModeSelector } from "@/components/canvas/ModelModeSelector";
import { Button } from "@/components/ui/button";
import type { BubbleFlowNode } from "@/lib/layout";
import { cn } from "@/lib/utils";
import type { BubbleNodeDto } from "@/types/canvas";
import type { ModelMode } from "@/types/chat";

export interface BubbleNodeActions {
  onToggleCollapse: (bubbleId: string, nextCollapsed: boolean) => void;
  onDirectReply: (parentBubbleId: string) => void;
  onSubmitDraft: (params: {
    bubbleId: string;
    prompt: string;
    selectedModelMode: ModelMode;
  }) => void;
  onCancelDraft: (bubbleId: string) => void;
  isStreamingTurn: boolean;
}

interface BubbleNodeProps extends NodeProps<BubbleFlowNode> {
  actions: BubbleNodeActions;
}

function getReplyTypeLabel(bubble: BubbleNodeDto): string {
  switch (bubble.replyType) {
    case "root":
      return "Root";
    case "quote_reply":
      return "Quoted Reply";
    default:
      return "Reply";
  }
}

/**
 * React Flow node rendering collapsed pill view, expanded Q&A card, or draft composer.
 */
export function BubbleNodeCard({
  data,
  selected,
  sourcePosition,
  targetPosition,
  actions,
}: BubbleNodeProps) {
  const { bubble } = data;
  const [draftPrompt, setDraftPrompt] = useState(bubble.userPrompt ?? "");
  const [draftModelMode, setDraftModelMode] = useState<ModelMode>(
    bubble.selectedModelMode ?? "auto",
  );
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (bubble.status !== "draft") {
      return;
    }
    const timer = window.setTimeout(() => {
      textareaRef.current?.focus();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [bubble.status, bubble.id]);

  const isCollapsedPill = bubble.isCollapsed && bubble.status === "completed";
  const modelLabel = bubble.actualModelUsed || "Routing...";

  return (
    <div
      data-testid={`bubble-node-${bubble.id}`}
      data-collapsed={String(bubble.isCollapsed)}
      className={cn(
        "rounded-xl border bg-card text-card-foreground shadow-sm transition-shadow",
        selected ? "border-primary ring-2 ring-primary/20" : "border-border",
      )}
    >
      {bubble.parentId && targetPosition ? (
        <Handle
          type="target"
          position={targetPosition}
          isConnectable={false}
          className="!size-2 !border-0 !bg-slate-400"
        />
      ) : null}

      {sourcePosition ? (
        <Handle
          type="source"
          position={sourcePosition}
          isConnectable={false}
          className="!size-2 !border-0 !bg-slate-400"
        />
      ) : null}

      {isCollapsedPill ? (
        <button
          type="button"
          title="Expand bubble"
          data-testid={`bubble-toggle-${bubble.id}`}
          onClick={() => actions.onToggleCollapse(bubble.id, false)}
          className="flex w-full items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-left hover:bg-accent/50"
        >
          <div className="flex min-w-0 items-center gap-2">
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
            <span className="truncate text-xs font-semibold">
              {bubble.shortTitle || "Completed Bubble"}
            </span>
          </div>
          <span className="shrink-0 rounded-full bg-secondary px-2 py-0.5 text-[10px] font-medium text-secondary-foreground">
            {modelLabel}
          </span>
        </button>
      ) : bubble.status === "draft" ? (
        <div className="p-3.5">
          <div className="mb-2.5 flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              {bubble.replyType === "quote_reply" ? (
                <Quote className="size-3.5 text-indigo-500" />
              ) : (
                <CornerDownRight className="size-3.5 text-muted-foreground" />
              )}
              <span className="text-xs font-semibold">
                {bubble.replyType === "quote_reply" ? "New Quoted Reply" : "New Reply"}
              </span>
            </div>
            <button
              type="button"
              title="Cancel draft"
              aria-label="Cancel draft"
              onClick={() => actions.onCancelDraft(bubble.id)}
              className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          </div>

          {bubble.quotedSnippet ? (
            <div
              data-testid="draft-quoted-snippet"
              className="mb-2.5 rounded-md border-l-2 border-indigo-500 bg-indigo-500/5 px-2.5 py-2 text-xs text-muted-foreground"
            >
              <p className="mb-0.5 text-[10px] font-semibold tracking-wide text-indigo-600 uppercase dark:text-indigo-400">
                Quoted Excerpt
              </p>
              <p className="line-clamp-3 italic">{bubble.quotedSnippet}</p>
            </div>
          ) : null}

          <textarea
            ref={textareaRef}
            rows={3}
            value={draftPrompt}
            data-testid="draft-prompt-input"
            onChange={(e) => setDraftPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                if (draftPrompt.trim() && !actions.isStreamingTurn) {
                  actions.onSubmitDraft({
                    bubbleId: bubble.id,
                    prompt: draftPrompt.trim(),
                    selectedModelMode: draftModelMode,
                  });
                }
              }
            }}
            placeholder="Write your follow-up question..."
            className="nodrag nowheel select-text w-full resize-none rounded-md border border-input bg-background px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          />

          <div className="mt-2.5 flex items-center justify-between gap-2">
            <ModelModeSelector
              compact
              value={draftModelMode}
              onChange={setDraftModelMode}
              disabled={actions.isStreamingTurn}
            />
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => actions.onCancelDraft(bubble.id)}
                className="h-7 px-2 text-xs"
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                data-testid="draft-send-button"
                disabled={!draftPrompt.trim() || actions.isStreamingTurn}
                onClick={() =>
                  actions.onSubmitDraft({
                    bubbleId: bubble.id,
                    prompt: draftPrompt.trim(),
                    selectedModelMode: draftModelMode,
                  })
                }
                className="h-7 gap-1 px-2.5 text-xs"
              >
                <Send className="size-3" />
                Send
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-col">
          <button
            type="button"
            disabled={bubble.status !== "completed"}
            title={bubble.status === "completed" ? "Collapse bubble" : "Streaming response"}
            data-testid={`bubble-toggle-${bubble.id}`}
            onClick={() => {
              if (bubble.status === "completed") {
                actions.onToggleCollapse(bubble.id, true);
              }
            }}
            className="flex w-full items-center justify-between gap-2 border-b border-border px-3.5 py-2.5 text-left hover:bg-accent/40 disabled:cursor-default disabled:hover:bg-transparent"
          >
            <div className="flex min-w-0 items-center gap-2">
              <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
              <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                {getReplyTypeLabel(bubble)}
              </span>
              <span className="truncate text-xs font-semibold">
                {bubble.shortTitle || "Conversation Bubble"}
              </span>
            </div>

            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-[10px] font-medium text-secondary-foreground">
              {bubble.status === "streaming" ? (
                <Loader2 className="size-2.5 animate-spin" />
              ) : null}
              {modelLabel}
            </span>
          </button>

          <div className="space-y-2.5 p-3.5">
            {bubble.quotedSnippet ? (
              <div className="rounded-md border-l-2 border-indigo-500 bg-indigo-500/5 px-2.5 py-1.5 text-xs text-muted-foreground">
                <p className="mb-0.5 text-[10px] font-semibold tracking-wide text-indigo-600 uppercase dark:text-indigo-400">
                  Quoted Excerpt
                </p>
                <p className="line-clamp-3 italic">{bubble.quotedSnippet}</p>
              </div>
            ) : null}

            <div className="rounded-md bg-muted/60 px-3 py-2 text-xs font-medium text-foreground">
              {bubble.userPrompt}
            </div>

            <div
              data-bubble-quote-zone={bubble.id}
              className="nodrag nowheel select-text max-h-[260px] cursor-text overflow-y-auto rounded-md border border-border/60 bg-background/80 p-3"
            >
              {bubble.status === "error" ? (
                <p className="text-xs text-destructive">
                  Failed to generate response. Please try creating a new reply.
                </p>
              ) : bubble.aiResponse ? (
                <MarkdownRenderer content={bubble.aiResponse} />
              ) : (
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Loader2 className="size-3 animate-spin" />
                  Generating response...
                </p>
              )}
            </div>
          </div>

          {bubble.status === "completed" ? (
            <div className="flex items-center justify-between border-t border-border px-3.5 py-2">
              <span className="text-[11px] text-muted-foreground">
                Select text to Quote &amp; Reply
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={actions.isStreamingTurn}
                data-testid={`reply-button-${bubble.id}`}
                onClick={() => actions.onDirectReply(bubble.id)}
                className="nodrag h-7 gap-1 px-2.5 text-xs"
              >
                <CornerDownRight className="size-3" />
                Reply
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
