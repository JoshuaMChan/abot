"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Copy, CornerDownRight, Quote } from "lucide-react";

interface SelectionQuoteMenuProps {
  onQuoteReply: (params: { parentBubbleId: string; quotedSnippet: string }) => void;
  onDirectReply: (parentBubbleId: string) => void;
}

interface FloatingSelectionState {
  bubbleId: string;
  text: string;
  x: number;
  y: number;
}

interface ContextMenuState {
  bubbleId: string;
  text: string;
  x: number;
  y: number;
}

const VIEWPORT_MARGIN = 12;

/**
 * Tracks text selection inside `[data-bubble-quote-zone]` and right-clicks on `[data-bubble-card]`.
 */
export function SelectionQuoteMenu({
  onQuoteReply,
  onDirectReply,
}: SelectionQuoteMenuProps) {
  const [selectionState, setSelectionState] =
    useState<FloatingSelectionState | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);

  const selectionMenuRef = useRef<HTMLDivElement | null>(null);
  const contextMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const readSelection = (): FloatingSelectionState | null => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
        return null;
      }

      const text = sel.toString().trim();
      if (text.length < 2) {
        return null;
      }

      const range = sel.getRangeAt(0);
      const anchorEl =
        range.commonAncestorContainer instanceof Element
          ? range.commonAncestorContainer
          : range.commonAncestorContainer.parentElement;

      const quoteZone = anchorEl?.closest("[data-bubble-quote-zone]");
      if (!quoteZone) {
        return null;
      }

      const bubbleId = quoteZone.getAttribute("data-bubble-quote-zone");
      if (!bubbleId) {
        return null;
      }

      const rect = range.getBoundingClientRect();
      if (!rect || (rect.width === 0 && rect.height === 0)) {
        return null;
      }

      return {
        bubbleId,
        text: text.slice(0, 600),
        x: rect.left + rect.width / 2,
        y: Math.max(24, rect.top - 10),
      };
    };

    const handleMouseUp = (e: MouseEvent) => {
      if (
        selectionMenuRef.current?.contains(e.target as Node) ||
        contextMenuRef.current?.contains(e.target as Node)
      ) {
        return;
      }
      window.setTimeout(() => {
        setSelectionState(readSelection());
      }, 10);
    };

    const handleContextMenu = (e: MouseEvent) => {
      const currentSelection = readSelection();
      if (currentSelection) {
        e.preventDefault();
        setContextMenu({
          bubbleId: currentSelection.bubbleId,
          text: currentSelection.text,
          x: e.clientX,
          y: e.clientY,
        });
        return;
      }

      const targetEl =
        e.target instanceof Element
          ? e.target
          : (e.target as Node | null)?.parentElement;
      const bubbleCard = targetEl?.closest("[data-bubble-card]");
      const bubbleId = bubbleCard?.getAttribute("data-bubble-card");
      if (!bubbleId) {
        setContextMenu(null);
        return;
      }

      // Only show direct reply context menu when the bubble is completed/errored (not draft).
      const hasResponse = Boolean(
        bubbleCard?.querySelector("[data-bubble-quote-zone]") ||
          bubbleCard?.getAttribute("data-collapsed") === "true",
      );
      if (!hasResponse) {
        setContextMenu(null);
        return;
      }

      e.preventDefault();
      setContextMenu({
        bubbleId,
        text: "",
        x: e.clientX,
        y: e.clientY,
      });
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSelectionState(null);
        setContextMenu(null);
      }
    };

    const handleMouseDown = (e: MouseEvent) => {
      if (contextMenuRef.current?.contains(e.target as Node)) {
        return;
      }
      setContextMenu(null);
    };

    document.addEventListener("mouseup", handleMouseUp);
    document.addEventListener("contextmenu", handleContextMenu);
    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handleMouseDown);

    return () => {
      document.removeEventListener("mouseup", handleMouseUp);
      document.removeEventListener("contextmenu", handleContextMenu);
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handleMouseDown);
    };
  }, []);

  useLayoutEffect(() => {
    const el = selectionMenuRef.current;
    if (!el || !selectionState) {
      return;
    }

    const rect = el.getBoundingClientRect();
    const minLeft = VIEWPORT_MARGIN + rect.width / 2;
    const maxLeft = Math.max(
      minLeft,
      window.innerWidth - VIEWPORT_MARGIN - rect.width / 2,
    );
    const clampedX = Math.min(Math.max(selectionState.x, minLeft), maxLeft);
    const showBelow = selectionState.y - rect.height < VIEWPORT_MARGIN;
    const clampedY = showBelow
      ? Math.min(
          selectionState.y + 32,
          window.innerHeight - VIEWPORT_MARGIN - rect.height,
        )
      : Math.max(VIEWPORT_MARGIN + rect.height, selectionState.y);

    el.style.left = `${clampedX}px`;
    el.style.top = `${clampedY}px`;
    el.style.transform = showBelow
      ? "translate(-50%, 0)"
      : "translate(-50%, -100%)";
  }, [selectionState]);

  useLayoutEffect(() => {
    const el = contextMenuRef.current;
    if (!el || !contextMenu) {
      return;
    }

    const rect = el.getBoundingClientRect();
    const maxLeft = Math.max(
      VIEWPORT_MARGIN,
      window.innerWidth - rect.width - VIEWPORT_MARGIN,
    );
    const maxTop = Math.max(
      VIEWPORT_MARGIN,
      window.innerHeight - rect.height - VIEWPORT_MARGIN,
    );

    const clampedX = Math.min(Math.max(contextMenu.x, VIEWPORT_MARGIN), maxLeft);
    const clampedY = Math.min(Math.max(contextMenu.y, VIEWPORT_MARGIN), maxTop);

    el.style.left = `${clampedX}px`;
    el.style.top = `${clampedY}px`;
  }, [contextMenu]);

  const triggerQuoteReply = (bubbleId: string, quotedSnippet: string) => {
    window.getSelection()?.removeAllRanges();
    setSelectionState(null);
    setContextMenu(null);
    onQuoteReply({ parentBubbleId: bubbleId, quotedSnippet });
  };

  const triggerDirectReply = (bubbleId: string) => {
    window.getSelection()?.removeAllRanges();
    setSelectionState(null);
    setContextMenu(null);
    onDirectReply(bubbleId);
  };

  const triggerCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Ignore clipboard permission errors in restricted contexts.
    }
    setContextMenu(null);
  };

  return (
    <>
      {selectionState && !contextMenu ? (
        <div
          ref={selectionMenuRef}
          data-testid="floating-quote-button"
          style={{
            left: selectionState.x,
            top: selectionState.y,
            transform: "translate(-50%, -100%)",
          }}
          className="fixed z-50 flex items-center gap-1 rounded-full border border-border bg-popover p-1 shadow-lg"
        >
          <button
            type="button"
            onClick={() =>
              triggerQuoteReply(selectionState.bubbleId, selectionState.text)
            }
            className="inline-flex items-center gap-1 rounded-full bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            <Quote className="size-3" />
            Quote & Reply
          </button>
          <button
            type="button"
            onClick={() => triggerDirectReply(selectionState.bubbleId)}
            className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-medium text-foreground transition-colors hover:bg-accent"
          >
            <CornerDownRight className="size-3" />
            Reply
          </button>
        </div>
      ) : null}

      {contextMenu ? (
        <div
          ref={contextMenuRef}
          data-testid="quote-context-menu"
          style={{
            left: contextMenu.x,
            top: contextMenu.y,
          }}
          className="fixed z-50 min-w-[148px] rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-xl"
        >
          {contextMenu.text ? (
            <>
              <button
                type="button"
                data-testid="context-menu-quote-reply"
                onClick={() =>
                  triggerQuoteReply(contextMenu.bubbleId, contextMenu.text)
                }
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium hover:bg-accent"
              >
                <Quote className="size-3.5 text-amber-400" />
                Quote & Reply
              </button>
              <button
                type="button"
                data-testid="context-menu-direct-reply"
                onClick={() => triggerDirectReply(contextMenu.bubbleId)}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs hover:bg-accent"
              >
                <CornerDownRight className="size-3.5 text-primary" />
                Reply
              </button>
              <button
                type="button"
                onClick={() => void triggerCopy(contextMenu.text)}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs hover:bg-accent"
              >
                <Copy className="size-3.5 text-muted-foreground" />
                Copy
              </button>
            </>
          ) : (
            <button
              type="button"
              data-testid="context-menu-direct-reply"
              onClick={() => triggerDirectReply(contextMenu.bubbleId)}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium hover:bg-accent"
            >
              <CornerDownRight className="size-3.5 text-primary" />
              Reply
            </button>
          )}
        </div>
      ) : null}
    </>
  );
}
