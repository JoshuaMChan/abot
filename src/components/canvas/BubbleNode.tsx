"use client";

import { useEffect, useRef, useState } from "react";
import { Handle, type NodeProps } from "@xyflow/react";
import {
  ChevronDown,
  ChevronRight,
  CornerDownRight,
  Loader2,
  Pencil,
  Quote,
  Send,
  Square,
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
  onEditAndResubmit: (params: {
    bubbleId: string;
    prompt: string;
    selectedModelMode: ModelMode;
  }) => void;
  onCancelDraft: (bubbleId: string) => void;
  onStopGeneration: () => void;
  isStreamingTurn: boolean;
}

interface BubbleNodeProps extends NodeProps<BubbleFlowNode> {
  actions: BubbleNodeActions;
  isHighlighted?: boolean;
}

function getReplyTypeLabel(bubble: BubbleNodeDto): string {
  switch (bubble.replyType) {
    case "root":
      return "Root";
    case "quote_reply":
      return "Quote";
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
  isHighlighted = false,
}: BubbleNodeProps) {
  const { bubble } = data;
  const [draftPrompt, setDraftPrompt] = useState(bubble.userPrompt ?? "");
  const [draftModelMode, setDraftModelMode] = useState<ModelMode>(
    bubble.selectedModelMode ?? "auto",
  );
  const [isEditing, setIsEditing] = useState(false);
  const [editPrompt, setEditPrompt] = useState(bubble.userPrompt ?? "");
  const [editModelMode, setEditModelMode] = useState<ModelMode>(
    bubble.selectedModelMode ?? "auto",
  );

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const editTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (bubble.status !== "draft") {
      return;
    }
    const timer = window.setTimeout(() => {
      textareaRef.current?.focus();
    }, 50);
    return () => window.clearTimeout(timer);
  }, [bubble.status, bubble.id]);

  useEffect(() => {
    if (!isEditing) {
      return;
    }
    const timer = window.setTimeout(() => {
      const el = editTextareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    }, 30);
    return () => window.clearTimeout(timer);
  }, [isEditing]);

  useEffect(() => {
    if (bubble.status === "streaming") {
      setIsEditing(false);
    }
  }, [bubble.status]);

  const isCollapsedPill = bubble.isCollapsed && bubble.status === "completed";
  const modelLabel = bubble.actualModelUsed || "Routing...";
  const canEditOrReply =
    bubble.status === "completed" || bubble.status === "error";

  const startEditing = () => {
    setEditPrompt(bubble.userPrompt ?? "");
    setEditModelMode(bubble.selectedModelMode ?? "auto");
    setIsEditing(true);
  };

  const submitEdit = () => {
    const trimmed = editPrompt.trim();
    if (!trimmed || actions.isStreamingTurn) {
      return;
    }
    setIsEditing(false);
    actions.onEditAndResubmit({
      bubbleId: bubble.id,
      prompt: trimmed,
      selectedModelMode: editModelMode,
    });
  };

  return (
    <div
      data-testid={`bubble-node-${bubble.id}`}
      data-bubble-card={bubble.id}
      data-collapsed={String(bubble.isCollapsed)}
      data-highlighted={isHighlighted ? "true" : undefined}
      className={cn(
        "rounded-lg border bg-card text-card-foreground shadow-sm transition-all duration-200 ease-out",
        isHighlighted
          ? "border-indigo-400 ring-2 ring-indigo-400/60 shadow-[0_0_24px_rgba(129,140,248,0.35)]"
          : selected
            ? "border-primary ring-2 ring-primary/25"
            : "border-border",
      )}
    >
      {bubble.parentId && targetPosition ? (
        <Handle
          type="target"
          position={targetPosition}
          className="size-2! border-background! bg-primary!"
        />
      ) : null}

      {isCollapsedPill ? (
        <div className="flex w-[240px] items-center justify-between gap-1.5 px-2.5 py-2">
          <button
            type="button"
            data-testid={`toggle-collapse-${bubble.id}`}
            onClick={() => actions.onToggleCollapse(bubble.id, false)}
            className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
          >
            <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="truncate text-xs font-medium text-foreground">
              {bubble.shortTitle || bubble.userPrompt || "Untitled"}
            </span>
          </button>
          <button
            type="button"
            data-testid="collapsed-reply-button"
            disabled={actions.isStreamingTurn}
            onClick={(e) => {
              e.stopPropagation();
              actions.onDirectReply(bubble.id);
            }}
            className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40"
          >
            <CornerDownRight className="size-3" />
            Reply
          </button>
        </div>
      ) : bubble.status === "draft" ? (
        <div className="w-[420px] p-2.5">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
              {bubble.replyType === "quote_reply" ? (
                <>
                  <Quote className="size-3 text-amber-400" />
                  Quote & Reply
                </>
              ) : (
                <>
                  <CornerDownRight className="size-3 text-primary" />
                  Reply
                </>
              )}
            </span>
            <button
              type="button"
              aria-label="Cancel draft"
              data-testid="cancel-draft-button"
              onClick={() => actions.onCancelDraft(bubble.id)}
              className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          </div>

          {bubble.quotedSnippet ? (
            <blockquote className="mb-1.5 line-clamp-2 rounded border-l-2 border-amber-400 bg-amber-500/10 px-2 py-1 text-[11px] text-amber-200">
              “{bubble.quotedSnippet}”
            </blockquote>
          ) : null}

          <textarea
            ref={textareaRef}
            value={draftPrompt}
            onChange={(e) => setDraftPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                const trimmed = draftPrompt.trim();
                if (trimmed && !actions.isStreamingTurn) {
                  actions.onSubmitDraft({
                    bubbleId: bubble.id,
                    prompt: trimmed,
                    selectedModelMode: draftModelMode,
                  });
                }
              } else if (e.key === "Escape") {
                e.preventDefault();
                actions.onCancelDraft(bubble.id);
              }
            }}
            placeholder="Ask a follow-up..."
            data-testid="draft-prompt-input"
            rows={2}
            className="nodrag nopan nowheel w-full resize-none rounded-md border border-input bg-background px-2.5 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          />

          <div className="mt-2 flex items-center justify-between gap-2">
            <ModelModeSelector
              value={draftModelMode}
              onChange={setDraftModelMode}
              disabled={actions.isStreamingTurn}
            />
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
      ) : (
        <div className="w-[460px]">
          <div className="flex items-center justify-between gap-2 border-b border-border/80 px-2.5 py-1.5">
            <div className="flex min-w-0 items-center gap-1.5">
              {bubble.status === "completed" ? (
                <button
                  type="button"
                  data-testid={`toggle-collapse-${bubble.id}`}
                  aria-label="Collapse bubble"
                  onClick={() => actions.onToggleCollapse(bubble.id, true)}
                  className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <ChevronDown className="size-3.5" />
                </button>
              ) : null}
              <span className="text-[11px] font-medium text-muted-foreground">
                {getReplyTypeLabel(bubble)}
              </span>
              <span className="truncate rounded bg-secondary px-1.5 py-0.5 font-mono text-[10px] text-secondary-foreground">
                {modelLabel}
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              {bubble.status === "streaming" ? (
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  data-testid="bubble-stop-button"
                  onClick={actions.onStopGeneration}
                  className="h-6 gap-1 px-2 text-[11px]"
                >
                  <Square className="size-2.5 fill-current" />
                  Stop
                </Button>
              ) : canEditOrReply && !isEditing ? (
                <>
                  <button
                    type="button"
                    data-testid="bubble-edit-button"
                    disabled={actions.isStreamingTurn}
                    onClick={startEditing}
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40"
                  >
                    <Pencil className="size-3" />
                    Edit
                  </button>
                  <button
                    type="button"
                    data-testid="direct-reply-button"
                    disabled={actions.isStreamingTurn}
                    onClick={() => actions.onDirectReply(bubble.id)}
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40"
                  >
                    <CornerDownRight className="size-3" />
                    Reply
                  </button>
                </>
              ) : null}
            </div>
          </div>

          <div className="space-y-2 px-3 py-2">
            {bubble.quotedSnippet ? (
              <blockquote className="line-clamp-2 rounded border-l-2 border-amber-400 bg-amber-500/10 px-2 py-1 text-[11px] text-amber-200">
                “{bubble.quotedSnippet}”
              </blockquote>
            ) : null}

            {isEditing ? (
              <div className="space-y-1.5 rounded-md border border-primary/40 bg-background/80 p-2">
                <textarea
                  ref={editTextareaRef}
                  value={editPrompt}
                  onChange={(e) => setEditPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (
                      e.key === "Enter" &&
                      !e.shiftKey &&
                      !e.nativeEvent.isComposing
                    ) {
                      e.preventDefault();
                      submitEdit();
                    } else if (e.key === "Escape") {
                      e.preventDefault();
                      setIsEditing(false);
                    }
                  }}
                  data-testid="edit-prompt-input"
                  rows={2}
                  className="nodrag nopan nowheel w-full resize-none rounded border border-input bg-background px-2 py-1 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                />
                <div className="flex items-center justify-between gap-2">
                  <ModelModeSelector
                    value={editModelMode}
                    onChange={setEditModelMode}
                    disabled={actions.isStreamingTurn}
                  />
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      data-testid="edit-cancel-button"
                      onClick={() => setIsEditing(false)}
                      className="h-6 px-2 text-[11px]"
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      data-testid="edit-submit-button"
                      disabled={!editPrompt.trim() || actions.isStreamingTurn}
                      onClick={submitEdit}
                      className="h-6 gap-1 px-2 text-[11px]"
                    >
                      <Send className="size-2.5" />
                      Send
                    </Button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-md bg-muted/40 px-2.5 py-1.5 text-xs font-medium text-foreground">
                {bubble.userPrompt}
              </div>
            )}

            <div
              data-bubble-quote-zone={bubble.id}
              data-testid={`bubble-response-${bubble.id}`}
              className="nodrag nopan nowheel max-h-[300px] select-text overflow-y-auto px-0.5 py-0.5 text-[13px]"
            >
              {bubble.aiResponse ? (
                <MarkdownRenderer content={bubble.aiResponse} />
              ) : bubble.status === "streaming" ? (
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Loader2 className="size-3.5 animate-spin" />
                  <span>Thinking...</span>
                </div>
              ) : bubble.status === "error" ? (
                <span className="text-xs text-destructive">
                  Failed to generate response.
                </span>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {sourcePosition ? (
        <Handle
          type="source"
          position={sourcePosition}
          className="size-2! border-background! bg-primary!"
        />
      ) : null}
    </div>
  );
}
