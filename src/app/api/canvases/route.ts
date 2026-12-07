import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";

import { db } from "@/db";
import { canvases } from "@/db/schema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createCanvasSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
});

/**
 * GET /api/canvases?categoryId=<uuid>
 * List canvases ordered by updated_at DESC, optionally filtered by category_id.
 */
export async function GET(request: Request): Promise<NextResponse> {
  try {
    const { searchParams } = new URL(request.url);
    const categoryId = searchParams.get("categoryId")?.trim() || null;

    if (categoryId) {
      const uuidCheck = z.string().uuid().safeParse(categoryId);
      if (!uuidCheck.success) {
        return NextResponse.json(
          { error: "Invalid categoryId query parameter." },
          { status: 400 },
        );
      }
    }

    const filterClause = categoryId
      ? sql`WHERE cv.category_id = ${categoryId}`
      : sql``;

    const result = await db.execute(sql`
      SELECT
        cv.id,
        cv.category_id,
        c.name AS category_name,
        cv.title,
        cv.created_at,
        cv.updated_at,
        COUNT(bn.id)::int AS bubble_count
      FROM public.canvases cv
      LEFT JOIN public.categories c ON c.id = cv.category_id
      LEFT JOIN public.bubble_nodes bn ON bn.canvas_id = cv.id
      ${filterClause}
      GROUP BY cv.id, c.name
      ORDER BY cv.updated_at DESC;
    `);

    const items = (
      result.rows as Array<{
        id: string;
        category_id: string | null;
        category_name: string | null;
        title: string;
        created_at: Date | string;
        updated_at: Date | string;
        bubble_count: number;
      }>
    ).map((row) => ({
      id: row.id,
      categoryId: row.category_id,
      categoryName: row.category_name,
      title: row.title,
      bubbleCount: Number(row.bubble_count),
      createdAt: new Date(row.created_at).toISOString(),
      updatedAt: new Date(row.updated_at).toISOString(),
    }));

    return NextResponse.json({ canvases: items });
  } catch (error) {
    console.error("Failed to list canvases:", error);
    return NextResponse.json(
      { error: "Failed to list canvases." },
      { status: 500 },
    );
  }
}

/**
 * POST /api/canvases
 * Create a new conversation canvas with category_id initially null.
 */
export async function POST(request: Request): Promise<NextResponse> {
  try {
    const body = await request.json().catch(() => ({}));
    const parsed = createCanvasSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid canvas payload." },
        { status: 400 },
      );
    }

    const inserted = await db
      .insert(canvases)
      .values({
        title: parsed.data.title ?? "New Chat",
        categoryId: null,
      })
      .returning();

    return NextResponse.json({ canvas: inserted[0] }, { status: 201 });
  } catch (error) {
    console.error("Failed to create canvas:", error);
    return NextResponse.json(
      { error: "Failed to create canvas." },
      { status: 500 },
    );
  }
}
