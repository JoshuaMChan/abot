import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";

import { db } from "@/db";
import { bubbleNodes, canvases } from "@/db/schema";
import { MODEL_MODES } from "@/types/chat";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createBubbleSchema = z.object({
  canvasId: z.string().uuid(),
  parentId: z.string().uuid().nullable().optional(),
  replyType: z.enum(["root", "direct_reply", "quote_reply"]),
  quotedSnippet: z.string().nullable().optional(),
  selectedModelMode: z.enum(MODEL_MODES).optional(),
  userPrompt: z.string().optional(),
});

/**
 * POST /api/bubbles
 * Create a new draft bubble node attached to a single parent_id (or null for root).
 */
export async function POST(request: Request): Promise<NextResponse> {
  try {
    const body = await request.json().catch(() => null);
    const parsed = createBubbleSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid bubble payload." },
        { status: 400 },
      );
    }

    const {
      canvasId,
      parentId = null,
      replyType,
      quotedSnippet = null,
      selectedModelMode = "auto",
      userPrompt = "",
    } = parsed.data;

    const canvasRows = await db
      .select({ id: canvases.id })
      .from(canvases)
      .where(eq(canvases.id, canvasId))
      .limit(1);

    if (canvasRows.length === 0) {
      return NextResponse.json({ error: "Canvas not found." }, { status: 404 });
    }

    if (replyType !== "root" && !parentId) {
      return NextResponse.json(
        { error: "Non-root bubbles require a valid parentId." },
        { status: 400 },
      );
    }

    if (parentId) {
      const parentRows = await db
        .select({ id: bubbleNodes.id })
        .from(bubbleNodes)
        .where(and(eq(bubbleNodes.id, parentId), eq(bubbleNodes.canvasId, canvasId)))
        .limit(1);

      if (parentRows.length === 0) {
        return NextResponse.json(
          { error: "Parent bubble not found in this canvas." },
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
        status: "draft",
        quotedSnippet: quotedSnippet?.trim() ? quotedSnippet.trim() : null,
        selectedModelMode,
        userPrompt,
      })
      .returning();

    const { embedding: _unused, ...bubble } = inserted[0];
    return NextResponse.json({ bubble }, { status: 201 });
  } catch (error) {
    console.error("Failed to create bubble:", error);
    return NextResponse.json(
      { error: "Failed to create bubble." },
      { status: 500 },
    );
  }
}
