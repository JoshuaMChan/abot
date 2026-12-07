import {
  getAiProvider,
  resolveLowHallucinationThinkingLevel,
  resolveModelByTier,
} from "@/ai/models";
import type { ChatExecutionTier, ModelMode, RouteDecisionResult } from "@/types/chat";

const ROUTER_SYSTEM_INSTRUCTION = [
  "You are a fast LLM complexity router for BubbleTree.",
  "Decide whether the user query is best served by:",
  "- 'fast': routine Q&A, simple explanations, quick follow-ups, everyday chat.",
  "- 'pro': complex coding, system architecture, math proofs, multi-step debugging, deep technical synthesis.",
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

function buildRouteResult(
  tier: ChatExecutionTier,
  bypassedRouter: boolean,
  reason: string,
): RouteDecisionResult {
  if (tier === "low_hallucination") {
    const modelId = resolveModelByTier("low_hallucination");
    const thinkingLevel = resolveLowHallucinationThinkingLevel();
    return {
      tier,
      modelId,
      thinkingLevel,
      actualModelUsed: `${modelId}-${thinkingLevel.toLowerCase()}`,
      bypassedRouter,
      reason,
    };
  }

  const modelId = resolveModelByTier(tier);
  return {
    tier,
    modelId,
    actualModelUsed: modelId,
    bypassedRouter,
    reason,
  };
}

/**
 * Resolve which model to execute for a bubble turn.
 * Manual Fast, Pro, and Low Hallucination selections bypass the router LLM call immediately.
 */
export async function routeBubbleModel(params: {
  userPrompt: string;
  quotedSnippet?: string | null;
  treeDepth: number;
  selectedModelMode: ModelMode;
  signal?: AbortSignal;
}): Promise<RouteDecisionResult> {
  if (params.selectedModelMode === "fast") {
    return buildRouteResult("fast", true, "User manually selected Fast mode.");
  }

  if (params.selectedModelMode === "pro") {
    return buildRouteResult("pro", true, "User manually selected Pro mode.");
  }

  if (params.selectedModelMode === "low_hallucination") {
    return buildRouteResult(
      "low_hallucination",
      true,
      "User manually selected Low Hallucination mode.",
    );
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

  const tier: "fast" | "pro" = decision.tier === "pro" ? "pro" : "fast";
  return buildRouteResult(
    tier,
    false,
    decision.reason || "Routed dynamically by GEMINI_LITE_MODEL.",
  );
}
