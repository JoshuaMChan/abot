"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, MessageSquarePlus, Search, Sparkles, Trash2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type {
  BubbleSearchResultDto,
  CanvasSummaryDto,
  CategoryDto,
} from "@/types/canvas";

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
  onSelectSearchResult: (result: { canvasId: string; bubbleId: string }) => void;
}

/**
 * Left sidebar displaying "New Chat", global semantic search ("Search bubbles..."),
 * "All" + AI-maintained categories (< 10), and filtered conversations.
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
  onSelectSearchResult,
}: CategorySidebarProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<BubbleSearchResultDto[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const runSearch = async (rawQuery: string) => {
    const trimmed = rawQuery.trim();
    abortRef.current?.abort();

    if (!trimmed) {
      setSearchResults([]);
      setIsSearching(false);
      setHasSearched(false);
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setIsSearching(true);

    try {
      const res = await fetch(
        `/api/bubbles/search?q=${encodeURIComponent(trimmed)}&limit=8`,
        {
          cache: "no-store",
          signal: controller.signal,
        },
      );
      if (!res.ok) {
        setSearchResults([]);
        setHasSearched(true);
        return;
      }
      const data = (await res.json()) as { results: BubbleSearchResultDto[] };
      setSearchResults(data.results);
      setHasSearched(true);
    } catch (error) {
      if ((error as Error).name !== "AbortError") {
        setSearchResults([]);
        setHasSearched(true);
      }
    } finally {
      if (!controller.signal.aborted) {
        setIsSearching(false);
      }
    }
  };

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      abortRef.current?.abort();
      setSearchResults([]);
      setIsSearching(false);
      setHasSearched(false);
      return;
    }

    const timer = window.setTimeout(() => {
      void runSearch(trimmed);
    }, 280);

    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const clearSearch = () => {
    abortRef.current?.abort();
    setSearchQuery("");
    setSearchResults([]);
    setIsSearching(false);
    setHasSearched(false);
  };

  return (
    <aside className="flex h-full w-56 shrink-0 flex-col border-r border-border bg-muted/20">
      <div className="flex items-center justify-between border-b border-border px-2.5 py-2">
        <div className="flex items-center gap-1.5">
          <div className="flex size-6 items-center justify-center rounded-md bg-primary text-[11px] font-bold text-primary-foreground">
            BT
          </div>
          <span className="text-xs font-semibold tracking-tight">BubbleTree</span>
        </div>
        <Button
          type="button"
          size="sm"
          data-testid="new-chat-button"
          onClick={onNewChat}
          className="h-7 gap-1 px-2 text-[11px]"
        >
          <MessageSquarePlus className="size-3" />
          New Chat
        </Button>
      </div>

      <div className="border-b border-border px-2 py-1.5">
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-2.5 size-3.5 text-muted-foreground" />
          <input
            type="search"
            value={searchQuery}
            data-testid="semantic-search-input"
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void runSearch(searchQuery);
              } else if (e.key === "Escape") {
                e.preventDefault();
                clearSearch();
              }
            }}
            placeholder="Search bubbles..."
            className="h-8 w-full rounded-md border border-input bg-background pr-7 pl-8 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          />
          {isSearching ? (
            <Loader2 className="absolute right-2.5 size-3.5 animate-spin text-muted-foreground" />
          ) : searchQuery ? (
            <button
              type="button"
              aria-label="Clear search"
              onClick={clearSearch}
              className="absolute right-2 rounded p-0.5 text-muted-foreground hover:text-foreground"
            >
              <X className="size-3" />
            </button>
          ) : null}
        </div>

        {searchQuery.trim() ? (
          <div
            data-testid="semantic-search-results"
            className="mt-2 max-h-64 space-y-1 overflow-y-auto rounded-lg border border-border bg-popover p-1.5"
          >
            {isSearching && !hasSearched ? (
              <p className="px-2 py-2 text-center text-xs text-muted-foreground">
                Searching...
              </p>
            ) : searchResults.length === 0 ? (
              <p className="px-2 py-2 text-center text-xs text-muted-foreground">
                No matches
              </p>
            ) : (
              searchResults.map((item) => (
                <button
                  key={item.bubbleId}
                  type="button"
                  data-testid={`search-result-${item.bubbleId}`}
                  onClick={() => {
                    onSelectSearchResult({
                      canvasId: item.canvasId,
                      bubbleId: item.bubbleId,
                    });
                  }}
                  className="flex w-full flex-col gap-1 rounded-md p-2 text-left transition-colors hover:bg-accent"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-medium text-foreground">
                      {item.shortTitle || item.canvasTitle}
                    </span>
                    <span className="shrink-0 rounded bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-secondary-foreground">
                      {Math.round(Math.max(0, item.similarity) * 100)}%
                    </span>
                  </div>
                  <p className="line-clamp-1 text-[11px] text-muted-foreground">
                    {item.snippet}
                  </p>
                  <span className="text-[10px] text-indigo-300">
                    {item.categoryName ?? item.canvasTitle}
                  </span>
                </button>
              ))
            )}
          </div>
        ) : null}
      </div>

      <div className="border-b border-border px-2 py-1.5">
        <div className="flex flex-wrap gap-1">
          <button
            type="button"
            data-testid="category-filter-all"
            onClick={() => onSelectCategory(null)}
            className={cn(
              "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors",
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
                  "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors",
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

      <div className="flex-1 overflow-y-auto px-2 py-1.5">
        {canvases.length === 0 ? (
          <div className="rounded-md border border-dashed border-border bg-background/60 p-3 text-center text-xs text-muted-foreground">
            No chats
          </div>
        ) : (
          <ul className="space-y-1">
            {canvases.map((canvas) => {
              const isActive = canvas.id === activeCanvasId;
              const isClassifying = canvas.categoryId === null;
              const isDeleting = deletingCanvasId === canvas.id;

              return (
                <li
                  key={canvas.id}
                  data-testid={`canvas-item-${canvas.id}`}
                  className={cn(
                    "group flex items-start justify-between gap-1.5 rounded-md border px-2 py-1.5 transition-colors",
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
                          className="inline-flex animate-pulse items-center gap-1 rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-medium text-amber-300"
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
