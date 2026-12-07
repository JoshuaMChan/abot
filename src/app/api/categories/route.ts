import { NextResponse } from "next/server";

import { listCategoriesWithCounts } from "@/ai/taxonomy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/categories
 * Return all AI-maintained categories with canvas counts.
 */
export async function GET(): Promise<NextResponse> {
  try {
    const categories = await listCategoriesWithCounts();
    const totalCanvases = categories.reduce((sum, cat) => sum + cat.canvasCount, 0);
    return NextResponse.json({
      categories,
      totalCanvases,
    });
  } catch (error) {
    console.error("Failed to list categories:", error);
    return NextResponse.json(
      { error: "Failed to list categories." },
      { status: 500 },
    );
  }
}
