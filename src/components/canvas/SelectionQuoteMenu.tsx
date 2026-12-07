"use client";

import { useCallback, useEffect, useState } from "react";
import { Copy, Quote } from "lucide-react";

interface SelectionState {
  bubbleId: string;
  text: string;
  floatingTop: number;
  floatingLeft: number;
}

interface ContextMenuPosition {
  x: number;
  y: number;
}

interface SelectionQuoteMenuProps {
  onQuoteReply: (parentBubbleId: string, quotedSnippet: string) => void;
}

function getSelectedQuoteInsideBubble(): SelectionState | null {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
    return null;
  }

  const text = selection.toString().replace(/\s+/g, " ").trim();
  if (!text) {
    return null;
  }

  const range = selection.getRangeAt(0);
  const anchorEl =
    range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
      ? (range.commonAncestorContainer as Element)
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
  if (rect.width === 0 && rect.height === 0) {
    return null;
  }

  return {
    bubbleId,
    text,
    floatingTop: Math.max(12, rect.top - 40),
    floatingLeft: Math.min(window.innerWidth - 160, Math.max(12, rect.left)),
  };
}

/**
 * Listen for native text selections inside expanded bubble response zones and render
 * both a floating "Quote & Reply" button and a custom right-click context menu.
 */
export function SelectionQuoteMenu({ onQuoteReply }: SelectionQuoteMenuProps) {
  const [selectionState, setSelectionState] = useState<SelectionState | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuPosition | null>(null);

  const clearSelectionUi = useCallback(() => {
    setSelectionState(null);
    setContextMenu(null);
    window.getSelection()?.removeAllRanges();
  }, []);

  useEffect(() => {
    const refreshSelection = () => {
      const next = getSelectedQuoteInsideBubble();
      setSelectionState(next);
      if (!next) {
        setContextMenu(null);
      }
    };

    const handleMouseUp = () => {
      window.setTimeout(refreshSelection, 10);
    };

    const handleSelectionChange = () => {
      const next = getSelectedQuoteInsideBubble();
      if (!next) {
        setSelectionState(null);
      } else {
        setSelectionState(next);
      }
    };

    const handleContextMenu = (event: MouseEvent) => {
      const next = getSelectedQuoteInsideBubble();
      if (!next) {
        setContextMenu(null);
        return;
      }

      const target = event.target as Element | null;
      if (!target?.closest("[data-bubble-quote-zone]")) {
        setContextMenu(null);
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      setSelectionState(next);
      setContextMenu({
        x: Math.min(window.innerWidth - 190, Math.max(12, event.clientX)),
        y: Math.min(window.innerHeight - 100, Math.max(12, event.clientY)),
      });
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setContextMenu(null);
        setSelectionState(null);
      }
    };

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Element | null;
      if (
        target?.closest("[data-testid='quote-context-menu']") ||
        target?.closest("[data-testid='floating-quote-button']")
      ) {
        return;
      }
      setContextMenu(null);
    };

    document.addEventListener("mouseup", handleMouseUp);
    document.addEventListener("selectionchange", handleSelectionChange);
    document.addEventListener("contextmenu", handleContextMenu);
    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handlePointerDown);

    return () => {
      document.removeEventListener("mouseup", handleMouseUp);
      document.removeEventListener("selectionchange", handleSelectionChange);
      document.removeEventListener("contextmenu", handleContextMenu);
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handlePointerDown);
    };
  }, []);

  if (!selectionState) {
    return null;
  }

  const triggerQuoteReply = () => {
    const { bubbleId, text } = selectionState;
    clearSelectionUi();
    onQuoteReply(bubbleId, text);
  };

  const triggerCopy = async () => {
    const text = selectionState.text;
    clearSelectionUi();
    await navigator.clipboard?.writeText(text).catch(() => undefined);
  };

  return (
    <>
      {!contextMenu ? (
        <button
          type="button"
          data-testid="floating-quote-button"
          onMouseDown={(event) => {
            event.preventDefault();
            event.stopPropagation();
          }}
          onClick={triggerQuoteReply}
          style={{
            top: `${selectionState.floatingTop}px`,
            left: `${selectionState.floatingLeft}px`,
          }}
          className="fixed z-50 inline-flex items-center gap-1.5 rounded-full border border-indigo-500/40 bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white shadow-md transition-transform hover:scale-105 hover:bg-indigo-700"
        >
          <Quote className="size-3" />
          Quote &amp; Reply
        </button>
      ) : null}

      {contextMenu ? (
        <div
          role="menu"
          data-testid="quote-context-menu"
          style={{
            top: `${contextMenu.y}px`,
            left: `${contextMenu.x}px`,
          }}
          className="fixed z-50 min-w-[176px] rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg"
        >
          <button
            type="button"
            role="menuitem"
            data-testid="context-menu-quote-reply"
            onMouseDown={(event) => {
              event.preventDefault();
              event.stopPropagation();
            }}
            onClick={triggerQuoteReply}
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium hover:bg-indigo-500/10 hover:text-indigo-600 dark:hover:text-indigo-400"
          >
            <Quote className="size-3.5 text-indigo-500" />
            Quote &amp; Reply
          </button>
          <button
            type="button"
            role="menuitem"
            onMouseDown={(event) => {
              event.preventDefault();
              event.stopPropagation();
            }}
            onClick={triggerCopy}
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <Copy className="size-3.5" />
            Copy Selection
          </button>
        </div>
      ) : null}
    </>
  );
}
