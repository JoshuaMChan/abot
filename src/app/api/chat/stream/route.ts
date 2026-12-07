import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";

import { executeBubbleTurn } from "@/ai/graph";
import { db } from "@/db";
import { bubbleNodes, canvases } from "@/db/schema";
import { MODEL_MODES, type ChatStreamEvent, type ModelMode, type ReplyType } from "@/types/chat";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const streamRequestSchema = z.object({
  canvasId: z.string().uuid().optional(),
  bubbleId: z.string().uuid().optional(),
  parentId: z.string().uuid().nullable().optional(),
  replyType: z.enum(["root", "direct_reply", "quote_reply"]).optional(),
  quotedSnippet: z.string().nullable().optional(),
  selectedModelMode: z.enum(MODEL_MODES).default("auto"),
  prompt: z.string().trim().min(1, "Prompt must not be empty."),
});

function formatSseEvent(event: ChatStreamEvent): string {
  return `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
}

/**
 * POST /api/chat/stream
 * Execute a LangGraph.js bubble turn and stream SSE events to the client.
 */
export async function POST(request: Request): Promise<Response> {
  const body = await request.json().catch(() => null);
  const parsed = streamRequestSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid chat stream request.", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const input = parsed.data;
  const now = new Date();

  let canvasId: string;
  let bubbleId: string;
  let parentId: string | null = input.parentId ?? null;
  let replyType: ReplyType = input.replyType ?? (parentId ? "direct_reply" : "root");
  let quotedSnippet: string | null = input.quotedSnippet?.trim() || null;
  const selectedModelMode: ModelMode = input.selectedModelMode;

  try {
    if (input.bubbleId) {
      const existingRows = await db
        .select()
        .from(bubbleNodes)
        .where(eq(bubbleNodes.id, input.bubbleId))
        .limit(1);

      if (existingRows.length === 0) {
        return NextResponse.json({ error: "Draft bubble not found." }, { status: 404 });
      }

      const existing = existingRows[0];
      if (existing.status === "streaming") {
        return NextResponse.json(
          { error: "Streaming bubbles cannot be edited." },
          { status: 409 },
        );
      }

      canvasId = existing.canvasId;
      bubbleId = existing.id;
      parentId = existing.parentId;
      replyType = existing.replyType;
      quotedSnippet = quotedSnippet ?? existing.quotedSnippet;

      await db
        .update(bubbleNodes)
        .set({
          userPrompt: input.prompt,
          quotedSnippet,
          selectedModelMode,
          aiResponse: "",
          shortTitle: "",
          summary: "",
          embedding: null,
          status: "streaming",
          updatedAt: now,
        })
        .where(eq(bubbleNodes.id, bubbleId));
    } else if (input.canvasId) {
      const canvasRows = await db
        .select({ id: canvases.id })
        .from(canvases)
        .where(eq(canvases.id, input.canvasId))
        .limit(1);

      if (canvasRows.length === 0) {
        return NextResponse.json({ error: "Canvas not found." }, { status: 404 });
      }

      canvasId = input.canvasId;
      if (parentId) {
        const parentRows = await db
          .select({ id: bubbleNodes.id })
          .from(bubbleNodes)
          .where(and(eq(bubbleNodes.id, parentId), eq(bubbleNodes.canvasId, canvasId)))
          .limit(1);
        if (parentRows.length === 0) {
          return NextResponse.json(
            { error: "Parent bubble not found in canvas." },
            { status: 404 },
          );
        }
      }

      const inserted = await db
        .insert(bubbleNodes)
        .values({
          canvasId,
          parentId,
          replyType,
          status: "streaming",
          userPrompt: input.prompt,
          quotedSnippet,
          selectedModelMode,
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: bubbleNodes.id });

      bubbleId = inserted[0].id;
    } else {
      const createdCanvas = await db
        .insert(canvases)
        .values({
          title: input.prompt.slice(0, 48),
          categoryId: null,
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: canvases.id });

      canvasId = createdCanvas[0].id;
      parentId = null;
      replyType = "root";

      const insertedBubble = await db
        .insert(bubbleNodes)
        .values({
          canvasId,
          parentId: null,
          replyType: "root",
          status: "streaming",
          userPrompt: input.prompt,
          quotedSnippet,
          selectedModelMode,
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: bubbleNodes.id });

      bubbleId = insertedBubble[0].id;
    }
  } catch (error) {
    console.error("Failed to prepare chat turn:", error);
    return NextResponse.json(
      { error: "Failed to prepare chat turn." },
      { status: 500 },
    );
  }

  const isRoot = parentId === null;
  const encoder = new TextEncoder();
  const turnAbort = new AbortController();
  let streamClosed = false;

  if (request.signal.aborted) {
    turnAbort.abort();
  } else {
    request.signal.addEventListener("abort", () => turnAbort.abort(), {
      once: true,
    });
  }

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: ChatStreamEvent) => {
        if (streamClosed || turnAbort.signal.aborted) {
          return;
        }
        try {
          controller.enqueue(encoder.encode(formatSseEvent(event)));
        } catch {
          streamClosed = true;
          turnAbort.abort();
        }
      };

      try {
        send({
          type: "turn_started",
          canvasId,
          bubbleId,
          parentId,
          replyType,
          isRoot,
        });

        await executeBubbleTurn({
          canvasId,
          bubbleId,
          userPrompt: input.prompt,
          quotedSnippet,
          selectedModelMode,
          isRoot,
          signal: turnAbort.signal,
          callbacks: {
            onModelRouted(route) {
              send({
                type: "model_routed",
                bubbleId,
                selectedModelMode,
                actualModelUsed: route.actualModelUsed,
                tier: route.tier,
                bypassedRouter: route.bypassedRouter,
              });
            },
            onToken(delta) {
              send({
                type: "token",
                bubbleId,
                delta,
              });
            },
            onCategoryUpdated(result) {
              send({
                type: "category_updated",
                canvasId: result.canvasId,
                assignedCategory: result.assignedCategory,
                categories: result.categories,
                appliedAction: result.appliedAction,
              });
            },
            onBubbleCompleted(payload) {
              send({
                type: "bubble_completed",
                canvasId: payload.canvasId,
                bubbleId: payload.bubbleId,
                aiResponse: payload.aiResponse,
                actualModelUsed: payload.actualModelUsed,
              });
            },
            onBubblePostProcessed(result) {
              send({
                type: "bubble_post_processed",
                canvasId: result.canvasId,
                bubbleId: result.bubbleId,
                shortTitle: result.shortTitle,
                summary: result.summary,
                hasEmbedding: result.hasEmbedding,
                canvasTitle: result.canvasTitle,
              });
            },
          },
        });
      } catch (error) {
        if (!turnAbort.signal.aborted) {
          const message =
            error instanceof Error ? error.message : "Unexpected streaming error.";
          await db
            .update(bubbleNodes)
            .set({ status: "error", updatedAt: new Date() })
            .where(eq(bubbleNodes.id, bubbleId))
            .catch(() => undefined);

          send({
            type: "error",
            canvasId,
            bubbleId,
            message,
          });
        }
      } finally {
        if (!streamClosed) {
          streamClosed = true;
          try {
            controller.close();
          } catch {
            // Stream already closed by client abort.
          }
        }
      }
    },
    cancel() {
      streamClosed = true;
      turnAbort.abort();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
