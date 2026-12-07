import { sql } from "drizzle-orm";

import { listCategoriesWithCounts } from "@/ai/taxonomy";
import { BubbleTreeWorkspace } from "@/components/workspace/BubbleTreeWorkspace";
import { db } from "@/db";
import type { CanvasSummaryDto, CategoryDto } from "@/types/canvas";

export const dynamic = "force-dynamic";

/**
 * Root page loading initial categories and canvases directly from PostgreSQL.
 */
export default async function HomePage() {
  const [rawCategories, canvasResult] = await Promise.all([
    listCategoriesWithCounts(),
    db.execute(sql`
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
      GROUP BY cv.id, c.name
      ORDER BY cv.updated_at DESC;
    `),
  ]);

  const initialCategories: CategoryDto[] = rawCategories.map((c) => ({
    ...c,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  }));

  const initialCanvases: CanvasSummaryDto[] = (
    canvasResult.rows as Array<{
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

  return (
    <BubbleTreeWorkspace
      initialCategories={initialCategories}
      initialCanvases={initialCanvases}
    />
  );
}
