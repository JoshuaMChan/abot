import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";

import { db } from "@/db";
import { bubbleNodes } from "@/db/schema";
import { MODEL_MODES } from "@/types/chat";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

const patchBubbleSchema = z.object({
  isCollapsed: z.boolean().optional(),
  selectedModelMode: z.enum(MODEL_MODES).optional(),
  userPrompt: z.string().optional(),
});

/**
 * PATCH /api/bubbles/[id]
 * Update collapse state or draft bubble settings.
 */
export async function PATCH(
  request: Request,
  context: RouteContext,
): Promise<NextResponse> {
  try {
    const { id } = await context.params;
    if (!z.string().uuid().safeParse(id).success) {
      return NextResponse.json({ error: "Invalid bubble id." }, { status: 400 });
    }

    const body = await request.json().catch(() => null);
    const parsed = patchBubbleSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid bubble update payload." },
        { status: 400 },
      );
    }

    const updates: Partial<typeof bubbleNodes.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (parsed.data.isCollapsed !== undefined) {
      updates.isCollapsed = parsed.data.isCollapsed;
    }
    if (parsed.data.selectedModelMode !== undefined) {
      updates.selectedModelMode = parsed.data.selectedModelMode;
    }
    if (parsed.data.userPrompt !== undefined) {
      updates.userPrompt = parsed.data.userPrompt;
    }

    const updated = await db
      .update(bubbleNodes)
      .set(updates)
      .where(eq(bubbleNodes.id, id))
      .returning();

    if (updated.length === 0) {
      return NextResponse.json({ error: "Bubble not found." }, { status: 404 });
    }

    const { embedding: _unused, ...bubble } = updated[0];
    return NextResponse.json({ bubble });
  } catch (error) {
    console.error("Failed to update bubble:", error);
    return NextResponse.json(
      { error: "Failed to update bubble." },
      { status: 500 },
    );
  }
}

/**
 * DELETE /api/bubbles/[id]
 * Delete a bubble and its child subtree via ON DELETE CASCADE.
 */
export async function DELETE(
  _request: Request,
  context: RouteContext,
): Promise<NextResponse> {
  try {
    const { id } = await context.params;
    if (!z.string().uuid().safeParse(id).success) {
      return NextResponse.json({ error: "Invalid bubble id." }, { status: 400 });
    }

    const deleted = await db
      .delete(bubbleNodes)
      .where(eq(bubbleNodes.id, id))
      .returning({ id: bubbleNodes.id });

    if (deleted.length === 0) {
      return NextResponse.json({ error: "Bubble not found." }, { status: 404 });
    }

    return NextResponse.json({ deletedBubbleId: id });
  } catch (error) {
    console.error("Failed to delete bubble:", error);
    return NextResponse.json(
      { error: "Failed to delete bubble." },
      { status: 500 },
    );
  }
}
