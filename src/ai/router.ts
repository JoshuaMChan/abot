import { getAiProvider, resolveModelByTier } from "@/ai/models";
import type { ModelMode, RouteDecisionResult } from "@/types/chat";

const ROUTER_SYSTEM_INSTRUCTION = [
  "You are a fast LLM complexity router for BubbleTree.",
  "Decide whether the user query is best served by the 'fast' model (routine Q&A, simple explanations, quick follow-ups, everyday chat) or the 'pro' model (complex coding, system architecture, math proofs, multi-step debugging, deep technical synthesis).",
  "Respond strictly with JSON matching the schema.",
].join(" ");

const ROUTER_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    tier: {
      type: "string",
      enum: ["fast", "pro"],
    },
    reason: {
      type: "string",
    },
  },
  required: ["tier", "reason"],
};

interface RouterModelResponse {
  tier: "fast" | "pro";
  reason: string;
}

/**
 * Resolve which model to execute for a bubble turn.
 * Manual Fast/Pro selections bypass the router LLM call immediately.
 */
export async function routeBubbleModel(params: {
  userPrompt: string;
  quotedSnippet?: string | null;
  treeDepth: number;
  selectedModelMode: ModelMode;
  signal?: AbortSignal;
}): Promise<RouteDecisionResult> {
  if (params.selectedModelMode === "fast") {
    return {
      tier: "fast",
      actualModelUsed: resolveModelByTier("fast"),
      bypassedRouter: true,
      reason: "User manually selected Fast mode.",
    };
  }

  if (params.selectedModelMode === "pro") {
    return {
      tier: "pro",
      actualModelUsed: resolveModelByTier("pro"),
      bypassedRouter: true,
      reason: "User manually selected Pro mode.",
    };
  }

  const liteModel = resolveModelByTier("lite");
  const promptParts = [
    `Tree depth: ${params.treeDepth}`,
    params.quotedSnippet ? `Quoted passage: ${params.quotedSnippet.slice(0, 500)}` : null,
    `User prompt: ${params.userPrompt}`,
  ].filter(Boolean);

  const decision = await getAiProvider().generateStructuredJson<RouterModelResponse>({
    model: liteModel,
    systemInstruction: ROUTER_SYSTEM_INSTRUCTION,
    prompt: promptParts.join("\n\n"),
    schema: ROUTER_JSON_SCHEMA,
    signal: params.signal,
  });

  const tier = decision.tier === "pro" ? "pro" : "fast";
  return {
    tier,
    actualModelUsed: resolveModelByTier(tier),
    bypassedRouter: false,
    reason: decision.reason || "Routed dynamically by GEMINI_LITE_MODEL.",
  };
}
