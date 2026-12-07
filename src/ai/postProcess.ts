import { eq } from "drizzle-orm";

import { embedText768, getAiProvider, resolveModelByTier } from "@/ai/models";
import { db } from "@/db";
import { bubbleNodes, canvases } from "@/db/schema";
import type { PostProcessResult } from "@/types/chat";

const POST_PROCESS_SYSTEM_INSTRUCTION = [
  "You generate concise metadata for a completed conversation bubble.",
  "1. shortTitle: A crisp English Title Case label (3-6 words, max 40 characters) for collapsed pill display.",
  "2. summary: A dense ~150-word factual summary capturing key decisions, constraints, and conclusions for deep-branch compression.",
  "Return strictly valid JSON matching the schema.",
].join(" ");

const POST_PROCESS_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    shortTitle: { type: "string" },
    summary: { type: "string" },
  },
  required: ["shortTitle", "summary"],
};

interface PostProcessModelResponse {
  shortTitle: string;
  summary: string;
}

function normalizeShortTitle(raw: string, fallbackPrompt: string): string {
  const cleaned = raw.replace(/\s+/g, " ").trim();
  const source = cleaned.length > 0 ? cleaned : fallbackPrompt.replace(/\s+/g, " ").trim();
  if (source.length <= 40) {
    return source || "Untitled Bubble";
  }
  return `${source.slice(0, 37).trimEnd()}...`;
}

/**
 * Generate short_title, ~150-word summary, and 768-dim vector embedding in parallel,
 * persisting them to bubble_nodes (and canvases.title when processing the root bubble).
 */
export async function postProcessBubble(params: {
  bubbleId: string;
  canvasId: string;
  isRoot: boolean;
  userPrompt: string;
  aiResponse: string;
}): Promise<PostProcessResult> {
  const liteModel = resolveModelByTier("lite");
  const embeddingInput = `User:\n${params.userPrompt}\n\nAssistant:\n${params.aiResponse}`;

  const [metadata, embedding] = await Promise.all([
    getAiProvider().generateStructuredJson<PostProcessModelResponse>({
      model: liteModel,
      systemInstruction: POST_PROCESS_SYSTEM_INSTRUCTION,
      prompt: embeddingInput,
      schema: POST_PROCESS_JSON_SCHEMA,
    }),
    embedText768(embeddingInput),
  ]);

  const shortTitle = normalizeShortTitle(metadata.shortTitle, params.userPrompt);
  const summary = metadata.summary.trim() || params.aiResponse.slice(0, 600);
  const now = new Date();

  await db
    .update(bubbleNodes)
    .set({
      shortTitle,
      summary,
      embedding,
      updatedAt: now,
    })
    .where(eq(bubbleNodes.id, params.bubbleId));

  if (params.isRoot) {
    await db
      .update(canvases)
      .set({
        title: shortTitle,
        updatedAt: now,
      })
      .where(eq(canvases.id, params.canvasId));
  }

  return {
    bubbleId: params.bubbleId,
    canvasId: params.canvasId,
    shortTitle,
    summary,
    hasEmbedding: true,
    canvasTitle: params.isRoot ? shortTitle : undefined,
  };
}
