"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Send, Sparkles, Square } from "lucide-react";

import type { BubbleNodeActions } from "@/components/canvas/BubbleNode";
import { BubbleTreeCanvas } from "@/components/canvas/BubbleTreeCanvas";
import { ModelModeSelector } from "@/components/canvas/ModelModeSelector";
import { CategorySidebar } from "@/components/sidebar/CategorySidebar";
import { Button } from "@/components/ui/button";
import type { LayoutDirection } from "@/lib/layout";
import type {
  BubbleNodeDto,
  CanvasDetailDto,
  CanvasSummaryDto,
  CategoryDto,
} from "@/types/canvas";
import type { ChatStreamEvent, ModelMode, ReplyType } from "@/types/chat";

interface BubbleTreeWorkspaceProps {
  initialCategories: CategoryDto[];
  initialCanvases: CanvasSummaryDto[];
}

/**
 * Main BubbleTree workspace coordinating the left category sidebar,
 * root prompt composer, SSE streaming, and Pure Tree canvas.
 */
export function BubbleTreeWorkspace({
  initialCategories,
  initialCanvases,
}: BubbleTreeWorkspaceProps) {
  const [categories, setCategories] = useState<CategoryDto[]>(initialCategories);
  const [canvases, setCanvases] = useState<CanvasSummaryDto[]>(initialCanvases);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [activeCanvasId, setActiveCanvasId] = useState<string | null>(null);
  const [activeCanvasMeta, setActiveCanvasMeta] = useState<{
    title: string;
    categoryId: string | null;
    categoryName: string | null;
  } | null>(null);
  const [bubbles, setBubbles] = useState<BubbleNodeDto[]>([]);
  const [layoutDirection, setLayoutDirection] = useState<LayoutDirection>("LR");
  const [rootPrompt, setRootPrompt] = useState("");
  const [rootModelMode, setRootModelMode] = useState<ModelMode>("auto");
  const [isStreamingTurn, setIsStreamingTurn] = useState(false);
  const [deletingCanvasId, setDeletingCanvasId] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [focusRequest, setFocusRequest] = useState<{
    bubbleId: string;
    nonce: number;
  } | null>(null);
  const [highlightedBubbleId, setHighlightedBubbleId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const highlightTimerRef = useRef<number | null>(null);

  const totalCanvases = useMemo(
    () => categories.reduce((sum, cat) => sum + cat.canvasCount, 0) || canvases.length,
    [categories, canvases.length],
  );

  const filteredCanvases = useMemo(() => {
    if (!selectedCategoryId) {
      return canvases;
    }
    return canvases.filter((c) => c.categoryId === selectedCategoryId);
  }, [canvases, selectedCategoryId]);

  const refreshSidebar = useCallback(async () => {
    const [catRes, canvasRes] = await Promise.all([
      fetch("/api/categories", { cache: "no-store" }),
      fetch("/api/canvases", { cache: "no-store" }),
    ]);
    if (catRes.ok) {
      const catData = (await catRes.json()) as { categories: CategoryDto[] };
      setCategories(catData.categories);
    }
    if (canvasRes.ok) {
      const canvasData = (await canvasRes.json()) as { canvases: CanvasSummaryDto[] };
      setCanvases(canvasData.canvases);
    }
  }, []);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  const handleSelectCanvas = useCallback(async (canvasId: string) => {
    setErrorBanner(null);
    const res = await fetch(`/api/canvases/${canvasId}`, { cache: "no-store" });
    if (!res.ok) {
      setErrorBanner("Failed to load conversation tree.");
      return;
    }
    const detail = (await res.json()) as CanvasDetailDto;
    setActiveCanvasId(detail.canvas.id);
    setActiveCanvasMeta({
      title: detail.canvas.title,
      categoryId: detail.canvas.categoryId,
      categoryName: detail.canvas.categoryName,
    });
    setBubbles(detail.nodes);
  }, []);

  const handleNewChat = useCallback(() => {
    setErrorBanner(null);
    setActiveCanvasId(null);
    setActiveCanvasMeta(null);
    setBubbles([]);
    setRootPrompt("");
  }, []);

  const handleDeleteCanvas = useCallback(
    async (canvasId: string) => {
      setDeletingCanvasId(canvasId);
      setErrorBanner(null);
      try {
        const res = await fetch(`/api/canvases/${canvasId}`, {
          method: "DELETE",
        });
        if (!res.ok) {
          setErrorBanner("Failed to delete conversation.");
          return;
        }
        const data = (await res.json()) as {
          deletedCanvasId: string;
          deletedEmptyCategoryId: string | null;
        };

        if (
          data.deletedEmptyCategoryId &&
          selectedCategoryId === data.deletedEmptyCategoryId
        ) {
          setSelectedCategoryId(null);
        }

        if (activeCanvasId === canvasId) {
          setActiveCanvasId(null);
          setActiveCanvasMeta(null);
          setBubbles([]);
        }

        await refreshSidebar();
      } finally {
        setDeletingCanvasId(null);
      }
    },
    [activeCanvasId, refreshSidebar, selectedCategoryId],
  );

  const consumeSseStream = useCallback(
    async (
      response: Response,
      options: {
        optimisticDraftId?: string | null;
        editBubbleId?: string | null;
        quickReplyParentId?: string | null;
        fallbackPrompt: string;
        fallbackMode: ModelMode;
      },
    ) => {
      const {
        optimisticDraftId = null,
        editBubbleId = null,
        quickReplyParentId = null,
        fallbackPrompt,
        fallbackMode,
      } = options;
      if (!response.ok || !response.body) {
        const errPayload = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(errPayload?.error ?? "Streaming request failed.");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      const applyEvent = (event: ChatStreamEvent) => {
        switch (event.type) {
          case "turn_started": {
            const nowIso = new Date().toISOString();
            setActiveCanvasId(event.canvasId);

            if (editBubbleId) {
              setBubbles((prev) =>
                prev.map((node) =>
                  node.id === event.bubbleId
                    ? {
                        ...node,
                        status: "streaming",
                        userPrompt: fallbackPrompt,
                        aiResponse: "",
                        shortTitle: "",
                        summary: "",
                        actualModelUsed: "",
                        selectedModelMode: fallbackMode,
                        updatedAt: nowIso,
                      }
                    : node,
                ),
              );
            } else if (event.isRoot) {
              const titlePreview = fallbackPrompt.slice(0, 48);
              setActiveCanvasMeta({
                title: titlePreview,
                categoryId: null,
                categoryName: null,
              });
              setCanvases((prev) => [
                {
                  id: event.canvasId,
                  categoryId: null,
                  categoryName: null,
                  title: titlePreview,
                  bubbleCount: 1,
                  createdAt: nowIso,
                  updatedAt: nowIso,
                },
                ...prev.filter((c) => c.id !== event.canvasId),
              ]);
              setBubbles([
                {
                  id: event.bubbleId,
                  canvasId: event.canvasId,
                  parentId: null,
                  replyType: "root",
                  status: "streaming",
                  shortTitle: "",
                  userPrompt: fallbackPrompt,
                  aiResponse: "",
                  summary: "",
                  quotedSnippet: null,
                  selectedModelMode: fallbackMode,
                  actualModelUsed: "",
                  isCollapsed: false,
                  hasEmbedding: false,
                  createdAt: nowIso,
                  updatedAt: nowIso,
                },
              ]);
            } else if (optimisticDraftId) {
              setBubbles((prev) =>
                prev.map((node) =>
                  node.id === optimisticDraftId
                    ? {
                        ...node,
                        id: event.bubbleId,
                        status: "streaming",
                        userPrompt: fallbackPrompt,
                        selectedModelMode: fallbackMode,
                        updatedAt: nowIso,
                      }
                    : node,
                ),
              );
              setCanvases((prev) =>
                prev.map((c) =>
                  c.id === event.canvasId
                    ? { ...c, bubbleCount: c.bubbleCount + 1, updatedAt: nowIso }
                    : c,
                ),
              );
            } else {
              setBubbles((prev) => [
                ...prev,
                {
                  id: event.bubbleId,
                  canvasId: event.canvasId,
                  parentId: quickReplyParentId,
                  replyType: "direct_reply",
                  status: "streaming",
                  shortTitle: "",
                  userPrompt: fallbackPrompt,
                  aiResponse: "",
                  summary: "",
                  quotedSnippet: null,
                  selectedModelMode: fallbackMode,
                  actualModelUsed: "",
                  isCollapsed: false,
                  hasEmbedding: false,
                  createdAt: nowIso,
                  updatedAt: nowIso,
                },
              ]);
              setCanvases((prev) =>
                prev.map((c) =>
                  c.id === event.canvasId
                    ? { ...c, bubbleCount: c.bubbleCount + 1, updatedAt: nowIso }
                    : c,
                ),
              );
            }
            break;
          }

          case "model_routed": {
            setBubbles((prev) =>
              prev.map((node) =>
                node.id === event.bubbleId
                  ? {
                      ...node,
                      selectedModelMode: event.selectedModelMode,
                      actualModelUsed: event.actualModelUsed,
                    }
                  : node,
              ),
            );
            break;
          }

          case "token": {
            setBubbles((prev) =>
              prev.map((node) =>
                node.id === event.bubbleId
                  ? { ...node, aiResponse: node.aiResponse + event.delta }
                  : node,
              ),
            );
            break;
          }

          case "category_updated": {
            setCategories(
              event.categories.map((cat) => ({
                ...cat,
                createdAt: String(cat.createdAt),
                updatedAt: String(cat.updatedAt),
              })),
            );
            setCanvases((prev) =>
              prev.map((c) =>
                c.id === event.canvasId
                  ? {
                      ...c,
                      categoryId: event.assignedCategory.id,
                      categoryName: event.assignedCategory.name,
                    }
                  : c,
              ),
            );
            setActiveCanvasMeta((prev) =>
              prev
                ? {
                    ...prev,
                    categoryId: event.assignedCategory.id,
                    categoryName: event.assignedCategory.name,
                  }
                : prev,
            );
            break;
          }

          case "bubble_completed": {
            setBubbles((prev) =>
              prev.map((node) =>
                node.id === event.bubbleId
                  ? {
                      ...node,
                      status: "completed",
                      aiResponse: event.aiResponse,
                      actualModelUsed: event.actualModelUsed,
                    }
                  : node,
              ),
            );
            break;
          }

          case "bubble_post_processed": {
            setBubbles((prev) =>
              prev.map((node) =>
                node.id === event.bubbleId
                  ? {
                      ...node,
                      shortTitle: event.shortTitle,
                      summary: event.summary,
                      hasEmbedding: event.hasEmbedding,
                    }
                  : node,
              ),
            );
            if (event.canvasTitle) {
              const nextTitle = event.canvasTitle;
              setActiveCanvasMeta((prev) =>
                prev ? { ...prev, title: nextTitle } : prev,
              );
              setCanvases((prev) =>
                prev.map((c) =>
                  c.id === event.canvasId ? { ...c, title: nextTitle } : c,
                ),
              );
            }
            break;
          }

          case "error": {
            setErrorBanner(event.message);
            if (event.bubbleId) {
              setBubbles((prev) =>
                prev.map((node) =>
                  node.id === event.bubbleId
                    ? { ...node, status: "error" }
                    : node,
                ),
              );
            }
            break;
          }
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        buffer += decoder.decode(value, { stream: true });

        let boundary = buffer.indexOf("\n\n");
        while (boundary !== -1) {
          const rawBlock = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          const dataLine = rawBlock
            .split("\n")
            .find((line) => line.startsWith("data: "));
          if (dataLine) {
            const event = JSON.parse(dataLine.slice(6)) as ChatStreamEvent;
            applyEvent(event);
          }
          boundary = buffer.indexOf("\n\n");
        }
      }
    },
    [],
  );

  const handleStartRootChat = useCallback(async () => {
    const trimmed = rootPrompt.trim();
    if (!trimmed || isStreamingTurn) {
      return;
    }

    setErrorBanner(null);
    setIsStreamingTurn(true);
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const response = await fetch("/api/chat/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          prompt: trimmed,
          selectedModelMode: rootModelMode,
        }),
      });

      setRootPrompt("");
      await consumeSseStream(response, {
        fallbackPrompt: trimmed,
        fallbackMode: rootModelMode,
      });
      await refreshSidebar();
    } catch (error) {
      if ((error as Error).name !== "AbortError") {
        setErrorBanner(
          error instanceof Error ? error.message : "Failed to start conversation.",
        );
      }
    } finally {
      setIsStreamingTurn(false);
    }
  }, [consumeSseStream, isStreamingTurn, refreshSidebar, rootModelMode, rootPrompt]);

  const spawnDraftChild = useCallback(
    async (
      parentBubbleId: string,
      replyType: Extract<ReplyType, "direct_reply" | "quote_reply">,
      quotedSnippet?: string,
    ) => {
      if (!activeCanvasId || isStreamingTurn) {
        return;
      }
      setErrorBanner(null);

      // Remove any unsubmitted draft nodes before spawning a fresh draft
      const existingDrafts = bubbles.filter((b) => b.status === "draft");
      for (const draft of existingDrafts) {
        await fetch(`/api/bubbles/${draft.id}`, { method: "DELETE" }).catch(
          () => undefined,
        );
      }

      const res = await fetch("/api/bubbles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          canvasId: activeCanvasId,
          parentId: parentBubbleId,
          replyType,
          quotedSnippet: quotedSnippet ?? null,
          selectedModelMode: "auto",
        }),
      });

      if (!res.ok) {
        setErrorBanner("Failed to create reply bubble.");
        return;
      }

      const { bubble } = (await res.json()) as { bubble: BubbleNodeDto };
      setBubbles((prev) => [
        ...prev.filter((b) => b.status !== "draft"),
        { ...bubble, hasEmbedding: false },
      ]);
    },
    [activeCanvasId, bubbles, isStreamingTurn],
  );

  const handleToggleCollapse = useCallback(
    async (bubbleId: string, nextCollapsed: boolean) => {
      setBubbles((prev) =>
        prev.map((node) =>
          node.id === bubbleId ? { ...node, isCollapsed: nextCollapsed } : node,
        ),
      );

      const res = await fetch(`/api/bubbles/${bubbleId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isCollapsed: nextCollapsed }),
      });

      if (!res.ok) {
        setErrorBanner("Failed to update bubble collapse state.");
      }
    },
    [],
  );

  const handleSubmitDraft = useCallback(
    async (params: {
      bubbleId: string;
      prompt: string;
      selectedModelMode: ModelMode;
    }) => {
      if (isStreamingTurn) {
        return;
      }
      setErrorBanner(null);
      setIsStreamingTurn(true);
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const response = await fetch("/api/chat/stream", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            bubbleId: params.bubbleId,
            prompt: params.prompt,
            selectedModelMode: params.selectedModelMode,
          }),
        });

        await consumeSseStream(response, {
          optimisticDraftId: params.bubbleId,
          fallbackPrompt: params.prompt,
          fallbackMode: params.selectedModelMode,
        });
        await refreshSidebar();
      } catch (error) {
        if ((error as Error).name !== "AbortError") {
          setErrorBanner(
            error instanceof Error ? error.message : "Failed to send reply.",
          );
        }
      } finally {
        setIsStreamingTurn(false);
      }
    },
    [consumeSseStream, isStreamingTurn, refreshSidebar],
  );

  const handleEditAndResubmit = useCallback(
    async (params: {
      bubbleId: string;
      prompt: string;
      selectedModelMode: ModelMode;
    }) => {
      if (isStreamingTurn) {
        return;
      }

      setErrorBanner(null);
      setIsStreamingTurn(true);
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const response = await fetch("/api/chat/stream", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            bubbleId: params.bubbleId,
            prompt: params.prompt,
            selectedModelMode: params.selectedModelMode,
          }),
        });

        await consumeSseStream(response, {
          editBubbleId: params.bubbleId,
          fallbackPrompt: params.prompt,
          fallbackMode: params.selectedModelMode,
        });
        await refreshSidebar();
      } catch (error) {
        if ((error as Error).name !== "AbortError") {
          setErrorBanner(
            error instanceof Error ? error.message : "Failed to re-run bubble.",
          );
        }
      } finally {
        setIsStreamingTurn(false);
      }
    },
    [consumeSseStream, isStreamingTurn, refreshSidebar],
  );

  const handleBottomQuickReply = useCallback(
    async (params: {
      parentBubbleId: string;
      prompt: string;
      selectedModelMode: ModelMode;
    }) => {
      if (!activeCanvasId || isStreamingTurn) {
        return;
      }

      setErrorBanner(null);
      setIsStreamingTurn(true);
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const response = await fetch("/api/chat/stream", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            canvasId: activeCanvasId,
            parentId: params.parentBubbleId,
            replyType: "direct_reply",
            prompt: params.prompt,
            selectedModelMode: params.selectedModelMode,
          }),
        });

        await consumeSseStream(response, {
          quickReplyParentId: params.parentBubbleId,
          fallbackPrompt: params.prompt,
          fallbackMode: params.selectedModelMode,
        });
        await refreshSidebar();
      } catch (error) {
        if ((error as Error).name !== "AbortError") {
          setErrorBanner(
            error instanceof Error ? error.message : "Failed to send reply.",
          );
        }
      } finally {
        setIsStreamingTurn(false);
      }
    },
    [activeCanvasId, consumeSseStream, isStreamingTurn, refreshSidebar],
  );

  const handleCancelDraft = useCallback(async (bubbleId: string) => {
    setBubbles((prev) => prev.filter((b) => b.id !== bubbleId));
    await fetch(`/api/bubbles/${bubbleId}`, { method: "DELETE" }).catch(
      () => undefined,
    );
  }, []);

  const handleStopGeneration = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setBubbles((prev) =>
      prev.map((node) => {
        if (node.status !== "streaming") {
          return node;
        }
        const fallbackTitle =
          node.shortTitle ||
          node.userPrompt.replace(/\s+/g, " ").trim().slice(0, 40) ||
          "Stopped Bubble";
        return {
          ...node,
          status: "completed",
          aiResponse: node.aiResponse.trim().length > 0 ? node.aiResponse : "_Stopped._",
          shortTitle: fallbackTitle,
        };
      }),
    );
    setIsStreamingTurn(false);
  }, []);

  useEffect(() => {
    const handleGlobalKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }
      const activeDraft = bubbles.find((b) => b.status === "draft");
      if (activeDraft) {
        event.preventDefault();
        void handleCancelDraft(activeDraft.id);
      }
    };
    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, [bubbles, handleCancelDraft]);

  const handleSelectSearchResult = useCallback(
    async ({ canvasId, bubbleId }: { canvasId: string; bubbleId: string }) => {
      setErrorBanner(null);

      let targetWasCollapsed = false;
      if (activeCanvasId !== canvasId) {
        const res = await fetch(`/api/canvases/${canvasId}`, { cache: "no-store" });
        if (!res.ok) {
          setErrorBanner("Failed to load conversation tree.");
          return;
        }
        const detail = (await res.json()) as CanvasDetailDto;
        const targetNode = detail.nodes.find((node) => node.id === bubbleId);
        targetWasCollapsed = Boolean(targetNode?.isCollapsed);

        setActiveCanvasId(detail.canvas.id);
        setActiveCanvasMeta({
          title: detail.canvas.title,
          categoryId: detail.canvas.categoryId,
          categoryName: detail.canvas.categoryName,
        });
        setBubbles(
          detail.nodes.map((node) =>
            node.id === bubbleId ? { ...node, isCollapsed: false } : node,
          ),
        );
      } else {
        const targetNode = bubbles.find((node) => node.id === bubbleId);
        targetWasCollapsed = Boolean(targetNode?.isCollapsed);
        if (targetWasCollapsed) {
          setBubbles((prev) =>
            prev.map((node) =>
              node.id === bubbleId ? { ...node, isCollapsed: false } : node,
            ),
          );
        }
      }

      if (targetWasCollapsed) {
        await fetch(`/api/bubbles/${bubbleId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ isCollapsed: false }),
        }).catch(() => undefined);
      }

      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
      setHighlightedBubbleId(bubbleId);
      highlightTimerRef.current = window.setTimeout(() => {
        setHighlightedBubbleId(null);
      }, 2600);

      setFocusRequest({ bubbleId, nonce: Date.now() });
    },
    [activeCanvasId, bubbles],
  );

  const bubbleActions: BubbleNodeActions = useMemo(
    () => ({
      onToggleCollapse: handleToggleCollapse,
      onDirectReply: (parentId) => void spawnDraftChild(parentId, "direct_reply"),
      onSubmitDraft: (params) => void handleSubmitDraft(params),
      onEditAndResubmit: (params) => void handleEditAndResubmit(params),
      onCancelDraft: (bubbleId) => void handleCancelDraft(bubbleId),
      onStopGeneration: handleStopGeneration,
      isStreamingTurn,
    }),
    [
      handleCancelDraft,
      handleEditAndResubmit,
      handleStopGeneration,
      handleSubmitDraft,
      handleToggleCollapse,
      isStreamingTurn,
      spawnDraftChild,
    ],
  );

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-background text-foreground">
      <CategorySidebar
        categories={categories}
        canvases={filteredCanvases}
        selectedCategoryId={selectedCategoryId}
        activeCanvasId={activeCanvasId}
        totalCanvases={totalCanvases}
        deletingCanvasId={deletingCanvasId}
        onSelectCategory={setSelectedCategoryId}
        onSelectCanvas={(id) => void handleSelectCanvas(id)}
        onNewChat={handleNewChat}
        onDeleteCanvas={(id) => void handleDeleteCanvas(id)}
        onSelectSearchResult={(result) => void handleSelectSearchResult(result)}
      />

      <main className="relative flex flex-1 flex-col overflow-hidden">
        {errorBanner ? (
          <div
            role="alert"
            className="z-20 flex items-center justify-between border-b border-destructive/30 bg-destructive/10 px-4 py-2 text-xs text-destructive"
          >
            <span>{errorBanner}</span>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              className="font-medium underline"
            >
              Dismiss
            </button>
          </div>
        ) : null}

        {activeCanvasId ? (
          <BubbleTreeCanvas
            canvasTitle={activeCanvasMeta?.title ?? "Untitled Conversation"}
            categoryName={activeCanvasMeta?.categoryName ?? null}
            isClassifying={activeCanvasMeta?.categoryId === null}
            bubbles={bubbles}
            direction={layoutDirection}
            onChangeDirection={setLayoutDirection}
            actions={bubbleActions}
            focusRequest={focusRequest}
            highlightedBubbleId={highlightedBubbleId}
            onQuoteReply={(parentId, snippet) =>
              void spawnDraftChild(parentId, "quote_reply", snippet)
            }
            onDirectReply={(parentId) =>
              void spawnDraftChild(parentId, "direct_reply")
            }
            onQuickReply={(params) => void handleBottomQuickReply(params)}
          />
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center p-8">
            <div className="w-full max-w-2xl rounded-2xl border border-border bg-card p-6 shadow-sm">
              <div className="mb-4 flex items-center gap-2">
                <Sparkles className="size-4 text-primary" />
                <h1 className="text-lg font-semibold tracking-tight">New Chat</h1>
              </div>

              <textarea
                rows={4}
                value={rootPrompt}
                data-testid="root-prompt-input"
                onChange={(e) => setRootPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) {
                    return;
                  }
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void handleStartRootChat();
                  }
                }}
                placeholder="Ask anything..."
                className="w-full resize-none rounded-lg border border-input bg-background px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              />

              <div className="mt-4 flex items-center justify-between gap-3">
                <ModelModeSelector
                  value={rootModelMode}
                  onChange={setRootModelMode}
                  disabled={isStreamingTurn}
                />

                {isStreamingTurn ? (
                  <Button
                    type="button"
                    variant="outline"
                    data-testid="root-stop-button"
                    onClick={handleStopGeneration}
                    className="gap-1.5"
                  >
                    <Square className="size-3.5 fill-current" />
                    Stop
                  </Button>
                ) : (
                  <Button
                    type="button"
                    data-testid="root-send-button"
                    disabled={!rootPrompt.trim()}
                    onClick={() => void handleStartRootChat()}
                    className="gap-1.5"
                  >
                    <Send className="size-4" />
                    Send
                  </Button>
                )}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
