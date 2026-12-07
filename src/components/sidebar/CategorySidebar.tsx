"use client";

import { MessageSquarePlus, Sparkles, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { CanvasSummaryDto, CategoryDto } from "@/types/canvas";

interface CategorySidebarProps {
  categories: CategoryDto[];
  canvases: CanvasSummaryDto[];
  selectedCategoryId: string | null;
  activeCanvasId: string | null;
  totalCanvases: number;
  deletingCanvasId: string | null;
  onSelectCategory: (categoryId: string | null) => void;
  onSelectCanvas: (canvasId: string) => void;
  onNewChat: () => void;
  onDeleteCanvas: (canvasId: string) => void;
}

/**
 * Left sidebar displaying "New Chat", "All" + AI-maintained categories (< 10),
 * and the filtered conversation list with pulsing "Classifying..." state.
 */
export function CategorySidebar({
  categories,
  canvases,
  selectedCategoryId,
  activeCanvasId,
  totalCanvases,
  deletingCanvasId,
  onSelectCategory,
  onSelectCanvas,
  onNewChat,
  onDeleteCanvas,
}: CategorySidebarProps) {
  return (
    <aside className="flex h-full w-72 shrink-0 flex-col border-r border-border bg-muted/20">
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <div className="flex items-center gap-2">
          <div className="flex size-7 items-center justify-center rounded-md bg-primary text-xs font-bold text-primary-foreground">
            BT
          </div>
          <span className="text-sm font-semibold tracking-tight">BubbleTree</span>
        </div>
        <Button
          type="button"
          size="sm"
          data-testid="new-chat-button"
          onClick={onNewChat}
          className="h-8 gap-1.5 px-2.5 text-xs"
        >
          <MessageSquarePlus className="size-3.5" />
          New Chat
        </Button>
      </div>

      <div className="border-b border-border px-3 py-3">
        <p className="mb-2 px-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
          Categories
        </p>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            data-testid="category-filter-all"
            onClick={() => onSelectCategory(null)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
              selectedCategoryId === null
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-background text-foreground hover:bg-accent",
            )}
          >
            <span>All</span>
            <span className="opacity-75">{totalCanvases}</span>
          </button>

          {categories.map((category) => {
            const isSelected = selectedCategoryId === category.id;
            return (
              <button
                key={category.id}
                type="button"
                title={category.scopeHint}
                data-testid={`category-filter-${category.id}`}
                onClick={() => onSelectCategory(category.id)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                  isSelected
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background text-foreground hover:bg-accent",
                )}
              >
                <span>{category.name}</span>
                <span className="opacity-75">{category.canvasCount}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-3">
        <p className="mb-2 px-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
          Conversations
        </p>

        {canvases.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border bg-background/60 p-4 text-center text-xs text-muted-foreground">
            No conversations yet. Start a New Chat to grow your first Bubble Tree.
          </div>
        ) : (
          <ul className="space-y-1.5">
            {canvases.map((canvas) => {
              const isActive = canvas.id === activeCanvasId;
              const isClassifying = canvas.categoryId === null;
              const isDeleting = deletingCanvasId === canvas.id;

              return (
                <li
                  key={canvas.id}
                  data-testid={`canvas-item-${canvas.id}`}
                  className={cn(
                    "group flex items-start justify-between gap-2 rounded-lg border p-2.5 transition-colors",
                    isActive
                      ? "border-primary/60 bg-background shadow-xs"
                      : "border-transparent bg-background/50 hover:border-border hover:bg-background",
                  )}
                >
                  <button
                    type="button"
                    onClick={() => onSelectCanvas(canvas.id)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <p className="truncate text-xs font-medium text-foreground">
                      {canvas.title}
                    </p>
                    <div className="mt-1.5 flex items-center gap-1.5">
                      {isClassifying ? (
                        <span
                          data-testid="classifying-badge"
                          className="inline-flex animate-pulse items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300"
                        >
                          <Sparkles className="size-2.5" />
                          Classifying...
                        </span>
                      ) : (
                        <span
                          data-testid="canvas-category-badge"
                          className="inline-flex items-center rounded-full bg-secondary px-2 py-0.5 text-[10px] font-medium text-secondary-foreground"
                        >
                          {canvas.categoryName ?? "Uncategorized"}
                        </span>
                      )}
                      <span className="text-[10px] text-muted-foreground">
                        {canvas.bubbleCount} {canvas.bubbleCount === 1 ? "node" : "nodes"}
                      </span>
                    </div>
                  </button>

                  <button
                    type="button"
                    disabled={isDeleting}
                    aria-label="Delete conversation"
                    title="Delete conversation"
                    data-testid={`delete-canvas-${canvas.id}`}
                    onClick={() => onDeleteCanvas(canvas.id)}
                    className="rounded p-1 text-muted-foreground opacity-60 transition-opacity hover:bg-destructive/10 hover:text-destructive group-hover:opacity-100 disabled:opacity-30"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </aside>
  );
}
