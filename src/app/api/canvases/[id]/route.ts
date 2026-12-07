import { asc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";

import { deleteCanvasAndCleanupCategory } from "@/ai/taxonomy";
import { db } from "@/db";
import { bubbleNodes, canvases, categories } from "@/db/schema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * GET /api/canvases/[id]
 * Return canvas metadata and all bubble_nodes in the Pure Tree.
 */
export async function GET(
  _request: Request,
  context: RouteContext,
): Promise<NextResponse> {
  try {
    const { id } = await context.params;
    if (!z.string().uuid().safeParse(id).success) {
      return NextResponse.json({ error: "Invalid canvas id." }, { status: 400 });
    }

    const canvasRows = await db
      .select({
        id: canvases.id,
        categoryId: canvases.categoryId,
        categoryName: categories.name,
        title: canvases.title,
        createdAt: canvases.createdAt,
        updatedAt: canvases.updatedAt,
      })
      .from(canvases)
      .leftJoin(categories, eq(canvases.categoryId, categories.id))
      .where(eq(canvases.id, id))
      .limit(1);

    if (canvasRows.length === 0) {
      return NextResponse.json({ error: "Canvas not found." }, { status: 404 });
    }

    const nodeRows = await db
      .select()
      .from(bubbleNodes)
      .where(eq(bubbleNodes.canvasId, id))
      .orderBy(asc(bubbleNodes.createdAt));

    const nodes = nodeRows.map(({ embedding, ...rest }) => ({
      ...rest,
      hasEmbedding: Boolean(embedding && embedding.length === 768),
    }));

    return NextResponse.json({
      canvas: canvasRows[0],
      nodes,
    });
  } catch (error) {
    console.error("Failed to fetch canvas detail:", error);
    return NextResponse.json(
      { error: "Failed to fetch canvas detail." },
      { status: 500 },
    );
  }
}

/**
 * DELETE /api/canvases/[id]
 * Delete a canvas and automatically clean up its category if it becomes empty.
 */
export async function DELETE(
  _request: Request,
  context: RouteContext,
): Promise<NextResponse> {
  try {
    const { id } = await context.params;
    if (!z.string().uuid().safeParse(id).success) {
      return NextResponse.json({ error: "Invalid canvas id." }, { status: 400 });
    }

    const deleted = await deleteCanvasAndCleanupCategory(id);
    if (!deleted) {
      return NextResponse.json({ error: "Canvas not found." }, { status: 404 });
    }

    return NextResponse.json(deleted);
  } catch (error) {
    console.error("Failed to delete canvas:", error);
    return NextResponse.json(
      { error: "Failed to delete canvas." },
      { status: 500 },
    );
  }
}
