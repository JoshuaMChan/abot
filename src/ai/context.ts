import { sql } from "drizzle-orm";

import { db } from "@/db";
import type { BubbleNode } from "@/db/schema";
import type { CompiledChatMessage } from "@/types/chat";

export const DEEP_ANCESTOR_HOP_THRESHOLD = 8;

export interface TreeContextNode {
  id: string;
  canvasId: string;
  parentId: string | null;
  replyType: BubbleNode["replyType"];
  status: BubbleNode["status"];
  shortTitle: string;
  userPrompt: string;
  aiResponse: string;
  summary: string;
  quotedSnippet: string | null;
  selectedModelMode: BubbleNode["selectedModelMode"];
  actualModelUsed: string;
}

export interface CompiledTreeContext {
  chain: TreeContextNode[];
  treeDepth: number;
  isRoot: boolean;
  messages: CompiledChatMessage[];
}

/**
 * Wrap quoted_snippet inside <quoted_focus> tags directly ahead of userPrompt.
 */
export function formatPromptWithQuote(
  userPrompt: string,
  quotedSnippet?: string | null,
): string {
  const trimmedQuote = quotedSnippet?.trim();
  if (!trimmedQuote) {
    return userPrompt;
  }
  return `<quoted_focus>\n${trimmedQuote}\n</quoted_focus>\n\n${userPrompt}`;
}

/**
 * Build an immutable Root -> ... -> Parent -> Current message list for Gemini
 * implicit KV prefix caching, compressing ancestors deeper than 8 hops with summary.
 */
export function buildTreeContextFromChain(chain: TreeContextNode[]): CompiledTreeContext {
  if (chain.length === 0) {
    throw new Error("Cannot compile tree context from an empty node chain.");
  }

  const total = chain.length;
  const current = chain[total - 1];
  const messages: CompiledChatMessage[] = [];

  for (let i = 0; i < total - 1; i += 1) {
    const ancestor = chain[i];
    const hopsFromCurrent = total - 1 - i;

    const hasResponse = ancestor.aiResponse.trim().length > 0;
    const hasSummary = ancestor.summary.trim().length > 0;
    if (!hasResponse && !hasSummary) {
      continue;
    }

    messages.push({
      role: "user",
      text: formatPromptWithQuote(ancestor.userPrompt, ancestor.quotedSnippet),
    });

    if (hopsFromCurrent > DEEP_ANCESTOR_HOP_THRESHOLD && hasSummary) {
      messages.push({
        role: "model",
        text: `[Compressed Ancestor Summary]\n${ancestor.summary.trim()}`,
      });
    } else {
      messages.push({
        role: "model",
        text: ancestor.aiResponse,
      });
    }
  }

  messages.push({
    role: "user",
    text: formatPromptWithQuote(current.userPrompt, current.quotedSnippet),
  });

  return {
    chain,
    treeDepth: total - 1,
    isRoot: current.parentId === null,
    messages,
  };
}

interface RecursiveBubbleRow {
  id: string;
  canvas_id: string;
  parent_id: string | null;
  reply_type: BubbleNode["replyType"];
  status: BubbleNode["status"];
  short_title: string;
  user_prompt: string;
  ai_response: string;
  summary: string;
  quoted_snippet: string | null;
  selected_model_mode: BubbleNode["selectedModelMode"];
  actual_model_used: string;
  depth_from_leaf: number;
}

/**
 * Walk upward from bubbleId via parent_id using a recursive CTE and compile
 * the Root-to-Leaf message context.
 */
export async function compileTreeContext(bubbleId: string): Promise<CompiledTreeContext> {
  const result = await db.execute(sql`
    WITH RECURSIVE tree_ancestors AS (
      SELECT
        id,
        canvas_id,
        parent_id,
        reply_type,
        status,
        short_title,
        user_prompt,
        ai_response,
        summary,
        quoted_snippet,
        selected_model_mode,
        actual_model_used,
        0 AS depth_from_leaf,
        ARRAY[id] AS visited_ids
      FROM public.bubble_nodes
      WHERE id = ${bubbleId}

      UNION ALL

      SELECT
        p.id,
        p.canvas_id,
        p.parent_id,
        p.reply_type,
        p.status,
        p.short_title,
        p.user_prompt,
        p.ai_response,
        p.summary,
        p.quoted_snippet,
        p.selected_model_mode,
        p.actual_model_used,
        ta.depth_from_leaf + 1,
        ta.visited_ids || p.id
      FROM public.bubble_nodes p
      INNER JOIN tree_ancestors ta ON p.id = ta.parent_id
      WHERE NOT (p.id = ANY(ta.visited_ids))
    )
    SELECT
      id,
      canvas_id,
      parent_id,
      reply_type,
      status,
      short_title,
      user_prompt,
      ai_response,
      summary,
      quoted_snippet,
      selected_model_mode,
      actual_model_used,
      depth_from_leaf
    FROM tree_ancestors
    ORDER BY depth_from_leaf DESC;
  `);

  const rows = result.rows as unknown as RecursiveBubbleRow[];
  if (rows.length === 0) {
    throw new Error(`Bubble node not found: ${bubbleId}`);
  }

  const chain: TreeContextNode[] = rows.map((row) => ({
    id: row.id,
    canvasId: row.canvas_id,
    parentId: row.parent_id,
    replyType: row.reply_type,
    status: row.status,
    shortTitle: row.short_title,
    userPrompt: row.user_prompt,
    aiResponse: row.ai_response,
    summary: row.summary,
    quotedSnippet: row.quoted_snippet,
    selectedModelMode: row.selected_model_mode,
    actualModelUsed: row.actual_model_used,
  }));

  return buildTreeContextFromChain(chain);
}
