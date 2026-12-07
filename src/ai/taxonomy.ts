import assert from "node:assert/strict";
import { eq, sql } from "drizzle-orm";

import { getAiProvider, resolveModelByTier } from "@/ai/models";
import { db } from "@/db";
import { canvases, categories, type Category } from "@/db/schema";
import type {
  CategoryWithCount,
  TaxonomyAction,
  TaxonomyDecision,
  TaxonomyGovernanceResult,
} from "@/types/chat";

export const MAX_CATEGORIES = 9;
const TAXONOMY_LOCK_ID = 78291041;

const TAXONOMY_SYSTEM_INSTRUCTION = [
  "You are the dynamic taxonomy governor for BubbleTree.",
  "Your job is to organize conversations into broad, macro-level English categories while keeping total categories strictly fewer than 10 (maximum 9).",
  "STRICT RULES:",
  "1. categoryName MUST ALWAYS be concise English Title Case (1-3 macro words, e.g., 'Software Engineering', 'Personal Finance', 'Travel & Culture') regardless of what language the user wrote in.",
  "2. scopeHint MUST ALWAYS be a concise English sentence describing what belongs in the category.",
  "3. Avoid narrow single-question category names.",
  "4. If the current category list is empty (0 categories), you MUST return action='create_new'.",
  "5. When categories already exist and count < 9, prefer 'assign_existing' unless the topic clearly does not fit any existing category.",
  "6. When category count is 9 (hard cap), 'create_new' is FORBIDDEN; use 'assign_existing' or 'rebalance_and_assign' (mode='rename' or mode='merge' with targetCategoryId and secondaryCategoryId).",
  "Return strictly valid JSON matching the schema.",
].join(" ");

const TAXONOMY_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    action: {
      type: "string",
      enum: ["create_new", "assign_existing", "rebalance_and_assign"],
    },
    targetCategoryId: { type: ["string", "null"] },
    secondaryCategoryId: { type: ["string", "null"] },
    categoryName: { type: ["string", "null"] },
    scopeHint: { type: ["string", "null"] },
    mode: {
      type: ["string", "null"],
      enum: ["rename", "merge", null],
    },
  },
  required: ["action"],
};

const SMALL_STOP_WORDS = new Set(["and", "or", "of", "the", "in", "for", "to", "with", "&"]);

/**
 * Normalize a category name into concise English Title Case (1-3 words, max 30 chars).
 */
export function normalizeCategoryName(raw: string | null | undefined): string {
  const cleaned = (raw ?? "")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) {
    return "General Topics";
  }

  const words = cleaned.split(" ").slice(0, 3);
  const titleCased = words
    .map((word, index) => {
      const lower = word.toLowerCase();
      if (index > 0 && SMALL_STOP_WORDS.has(lower)) {
        return lower;
      }
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(" ");

  if (titleCased.length <= 30) {
    return titleCased;
  }
  return titleCased.slice(0, 30).trim();
}

function normalizeScopeHint(raw: string | null | undefined, fallbackName: string): string {
  const cleaned = (raw ?? "").replace(/\s+/g, " ").trim();
  if (cleaned.length > 0) {
    return cleaned.slice(0, 200);
  }
  return `Conversations related to ${fallbackName}.`;
}

function findByCaseInsensitiveName(
  rows: Category[],
  candidateName: string,
): Category | undefined {
  const target = candidateName.trim().toLowerCase();
  return rows.find((row) => row.name.trim().toLowerCase() === target);
}

/**
 * List all categories with their current canvas counts.
 */
export async function listCategoriesWithCounts(): Promise<CategoryWithCount[]> {
  const result = await db.execute(sql`
    SELECT
      c.id,
      c.name,
      c.scope_hint,
      c.sort_order,
      c.created_at,
      c.updated_at,
      COUNT(cv.id)::int AS canvas_count
    FROM public.categories c
    LEFT JOIN public.canvases cv ON cv.category_id = c.id
    GROUP BY c.id
    ORDER BY c.sort_order ASC, c.created_at ASC;
  `);

  return (
    result.rows as Array<{
      id: string;
      name: string;
      scope_hint: string;
      sort_order: number;
      created_at: Date | string;
      updated_at: Date | string;
      canvas_count: number;
    }>
  ).map((row) => ({
    id: row.id,
    name: row.name,
    scopeHint: row.scope_hint,
    sortOrder: Number(row.sort_order),
    canvasCount: Number(row.canvas_count),
    createdAt: new Date(row.created_at),
    updatedAt: new Date(row.updated_at),
  }));
}

/**
 * Govern dynamic taxonomy using GEMINI_LITE_MODEL and apply changes atomically
 * inside a single PostgreSQL transaction, guaranteeing total categories <= 9
 * and zero orphaned canvases.
 */
export async function governAndAssignCategory(params: {
  canvasId: string;
  rootPrompt: string;
}): Promise<TaxonomyGovernanceResult> {
  const snapshot = await listCategoriesWithCounts();
  const liteModel = resolveModelByTier("lite");

  const promptPayload = [
    `Current category count: ${snapshot.length} (hard cap: ${MAX_CATEGORIES})`,
    snapshot.length === 0
      ? "Current categories: [] (cold start — you MUST return action='create_new')."
      : `Current categories:\n${JSON.stringify(
          snapshot.map((c) => ({
            id: c.id,
            name: c.name,
            scopeHint: c.scopeHint,
            canvasCount: c.canvasCount,
          })),
          null,
          2,
        )}`,
    `New conversation root prompt:\n${params.rootPrompt}`,
  ].join("\n\n");

  const decision = await getAiProvider().generateStructuredJson<TaxonomyDecision>({
    model: liteModel,
    systemInstruction: TAXONOMY_SYSTEM_INSTRUCTION,
    prompt: promptPayload,
    schema: TAXONOMY_JSON_SCHEMA,
  });

  const { assignedCategoryId, appliedAction } = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${TAXONOMY_LOCK_ID});`);

    const lockedResult = await tx.execute(sql`
      SELECT id, name, scope_hint, sort_order, created_at, updated_at
      FROM public.categories
      ORDER BY sort_order ASC, created_at ASC
      FOR UPDATE;
    `);

    const lockedRows: Category[] = (
      lockedResult.rows as Array<{
        id: string;
        name: string;
        scope_hint: string;
        sort_order: number;
        created_at: Date | string;
        updated_at: Date | string;
      }>
    ).map((r) => ({
      id: r.id,
      name: r.name,
      scopeHint: r.scope_hint,
      sortOrder: Number(r.sort_order),
      createdAt: new Date(r.created_at),
      updatedAt: new Date(r.updated_at),
    }));

    const now = new Date();
    let finalCategoryId: string;
    let finalAction: TaxonomyAction = decision.action;

    const requestedName = normalizeCategoryName(decision.categoryName);
    const requestedScopeHint = normalizeScopeHint(decision.scopeHint, requestedName);

    const insertOrReuseCategory = async (name: string, scopeHint: string): Promise<string> => {
      const existing = findByCaseInsensitiveName(lockedRows, name);
      if (existing) {
        return existing.id;
      }
      const nextSortOrder =
        lockedRows.reduce((max, row) => Math.max(max, row.sortOrder), -1) + 1;
      const inserted = await tx
        .insert(categories)
        .values({
          name,
          scopeHint,
          sortOrder: nextSortOrder,
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: categories.id });
      return inserted[0].id;
    };

    if (lockedRows.length === 0) {
      finalAction = "create_new";
      finalCategoryId = await insertOrReuseCategory(requestedName, requestedScopeHint);
    } else if (finalAction === "create_new" && lockedRows.length < MAX_CATEGORIES) {
      const existing = findByCaseInsensitiveName(lockedRows, requestedName);
      if (existing) {
        finalAction = "assign_existing";
        finalCategoryId = existing.id;
      } else {
        finalCategoryId = await insertOrReuseCategory(requestedName, requestedScopeHint);
      }
    } else if (finalAction === "rebalance_and_assign") {
      const primary =
        lockedRows.find((r) => r.id === decision.targetCategoryId) ?? lockedRows[0];
      const secondary =
        decision.secondaryCategoryId &&
        decision.secondaryCategoryId !== primary.id
          ? lockedRows.find((r) => r.id === decision.secondaryCategoryId)
          : undefined;

      if (decision.mode === "merge" && secondary) {
        const collision = findByCaseInsensitiveName(lockedRows, requestedName);
        if (collision && collision.id !== primary.id && collision.id !== secondary.id) {
          await tx
            .update(canvases)
            .set({ categoryId: collision.id, updatedAt: now })
            .where(eq(canvases.categoryId, primary.id));
          await tx
            .update(canvases)
            .set({ categoryId: collision.id, updatedAt: now })
            .where(eq(canvases.categoryId, secondary.id));
          await tx.delete(categories).where(eq(categories.id, primary.id));
          await tx.delete(categories).where(eq(categories.id, secondary.id));
          finalCategoryId = collision.id;
        } else {
          await tx
            .update(canvases)
            .set({ categoryId: primary.id, updatedAt: now })
            .where(eq(canvases.categoryId, secondary.id));
          await tx.delete(categories).where(eq(categories.id, secondary.id));
          await tx
            .update(categories)
            .set({
              name: requestedName,
              scopeHint: requestedScopeHint,
              updatedAt: now,
            })
            .where(eq(categories.id, primary.id));
          finalCategoryId = primary.id;
        }
      } else {
        const collision = findByCaseInsensitiveName(lockedRows, requestedName);
        if (collision && collision.id !== primary.id) {
          await tx
            .update(canvases)
            .set({ categoryId: collision.id, updatedAt: now })
            .where(eq(canvases.categoryId, primary.id));
          await tx.delete(categories).where(eq(categories.id, primary.id));
          finalCategoryId = collision.id;
        } else {
          await tx
            .update(categories)
            .set({
              name: requestedName,
              scopeHint: requestedScopeHint,
              updatedAt: now,
            })
            .where(eq(categories.id, primary.id));
          finalCategoryId = primary.id;
        }
      }
    } else {
      // Either assign_existing was chosen or hard cap (9) blocked create_new.
      finalAction = "assign_existing";
      const matched =
        lockedRows.find((r) => r.id === decision.targetCategoryId) ??
        findByCaseInsensitiveName(lockedRows, requestedName) ??
        lockedRows[0];
      finalCategoryId = matched.id;
    }

    await tx
      .update(canvases)
      .set({
        categoryId: finalCategoryId,
        updatedAt: now,
      })
      .where(eq(canvases.id, params.canvasId));

    const totalCountRes = await tx.execute(
      sql`SELECT COUNT(*)::int AS total FROM public.categories;`,
    );
    const totalCategories = Number(
      (totalCountRes.rows[0] as { total: number }).total,
    );
    assert.ok(
      totalCategories <= MAX_CATEGORIES,
      `Taxonomy hard cap violated: expected <= ${MAX_CATEGORIES}, got ${totalCategories}.`,
    );

    const orphanRes = await tx.execute(sql`
      SELECT COUNT(*)::int AS orphans
      FROM public.canvases cv
      WHERE cv.category_id IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM public.categories c WHERE c.id = cv.category_id
        );
    `);
    const orphanCount = Number((orphanRes.rows[0] as { orphans: number }).orphans);
    assert.equal(orphanCount, 0, "Zero orphaned canvases invariant violated.");

    return {
      assignedCategoryId: finalCategoryId,
      appliedAction: finalAction,
    };
  });

  const updatedCategories = await listCategoriesWithCounts();
  const assignedCategory = updatedCategories.find((c) => c.id === assignedCategoryId);
  if (!assignedCategory) {
    throw new Error(`Assigned category missing after transaction: ${assignedCategoryId}`);
  }

  return {
    canvasId: params.canvasId,
    assignedCategory,
    categories: updatedCategories,
    appliedAction,
  };
}

/**
 * Delete a canvas and automatically remove its category if no canvases remain in it.
 */
export async function deleteCanvasAndCleanupCategory(canvasId: string): Promise<{
  deletedCanvasId: string;
  deletedEmptyCategoryId: string | null;
} | null> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${TAXONOMY_LOCK_ID});`);

    const existing = await tx
      .select({ id: canvases.id, categoryId: canvases.categoryId })
      .from(canvases)
      .where(eq(canvases.id, canvasId))
      .limit(1);

    if (existing.length === 0) {
      return null;
    }

    const { categoryId } = existing[0];
    await tx.delete(canvases).where(eq(canvases.id, canvasId));

    let deletedEmptyCategoryId: string | null = null;
    if (categoryId) {
      const remainingRes = await tx.execute(sql`
        SELECT COUNT(*)::int AS remaining
        FROM public.canvases
        WHERE category_id = ${categoryId};
      `);
      const remaining = Number(
        (remainingRes.rows[0] as { remaining: number }).remaining,
      );
      if (remaining === 0) {
        await tx.delete(categories).where(eq(categories.id, categoryId));
        deletedEmptyCategoryId = categoryId;
      }
    }

    return {
      deletedCanvasId: canvasId,
      deletedEmptyCategoryId,
    };
  });
}
