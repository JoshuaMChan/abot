import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";

import { embedText768 } from "@/ai/models";
import { db } from "@/db";
import type { BubbleSearchResultDto } from "@/types/canvas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const searchQuerySchema = z.object({
  q: z.string().trim().min(1).max(300),
  limit: z.coerce.number().int().min(1).max(20).default(8),
});

interface SearchRow {
  bubble_id: string;
  canvas_id: string;
  canvas_title: string;
  category_name: string | null;
  short_title: string;
  user_prompt: string;
  ai_response: string;
  is_collapsed: boolean;
  similarity: number;
}

/**
 * GET /api/bubbles/search?q=<query>&limit=8
 * Embed the query using GEMINI_EMBEDDING_MODEL (768 dims) and run pgvector
 * cosine similarity search across completed bubble_nodes.
 */
export async function GET(request: Request): Promise<NextResponse> {
  try {
    const { searchParams } = new URL(request.url);
    const parsed = searchQuerySchema.safeParse({
      q: searchParams.get("q") ?? "",
      limit: searchParams.get("limit") ?? undefined,
    });

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid search query." },
        { status: 400 },
      );
    }

    const { q, limit } = parsed.data;
    const embedding = await embedText768(q);
    const vectorLiteral = `[${embedding.map((v) => Number(v).toFixed(8)).join(",")}]`;

    const result = await db.execute(sql`
      SELECT
        bn.id AS bubble_id,
        bn.canvas_id,
        cv.title AS canvas_title,
        c.name AS category_name,
        bn.short_title,
        bn.user_prompt,
        bn.ai_response,
        bn.is_collapsed,
        (1 - (bn.embedding <=> ${vectorLiteral}::vector))::float8 AS similarity
      FROM public.bubble_nodes bn
      INNER JOIN public.canvases cv ON cv.id = bn.canvas_id
      LEFT JOIN public.categories c ON c.id = cv.category_id
      WHERE bn.embedding IS NOT NULL
        AND bn.status = 'completed'
      ORDER BY bn.embedding <=> ${vectorLiteral}::vector ASC
      LIMIT ${limit};
    `);

    const results: BubbleSearchResultDto[] = (
      result.rows as unknown as SearchRow[]
    ).map((row) => {
      const sourceText = (row.user_prompt || row.ai_response)
        .replace(/\s+/g, " ")
        .trim();
      const snippet =
        sourceText.length > 96 ? `${sourceText.slice(0, 93)}...` : sourceText;

      return {
        bubbleId: row.bubble_id,
        canvasId: row.canvas_id,
        canvasTitle: row.canvas_title,
        categoryName: row.category_name,
        shortTitle: row.short_title,
        snippet,
        isCollapsed: Boolean(row.is_collapsed),
        similarity: Number(row.similarity),
      };
    });

    return NextResponse.json({ results });
  } catch (error) {
    console.error("Failed to run semantic bubble search:", error);
    return NextResponse.json(
      { error: "Semantic search failed." },
      { status: 500 },
    );
  }
}
