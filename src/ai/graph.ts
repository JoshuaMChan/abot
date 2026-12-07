import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import { eq } from "drizzle-orm";

import { getLangGraphCheckpointer } from "@/ai/checkpointer";
import { compileTreeContext, type CompiledTreeContext } from "@/ai/context";
import {
  CHAT_SYSTEM_INSTRUCTION,
  LOW_HALLUCINATION_SYSTEM_ADDENDUM,
  getAiProvider,
} from "@/ai/models";
import { postProcessBubble } from "@/ai/postProcess";
import { routeBubbleModel } from "@/ai/router";
import { governAndAssignCategory } from "@/ai/taxonomy";
import { db } from "@/db";
import { bubbleNodes, canvases } from "@/db/schema";
import type {
  ModelMode,
  PostProcessResult,
  RouteDecisionResult,
  TaxonomyGovernanceResult,
} from "@/types/chat";

export interface BubbleTurnCallbacks {
  onModelRouted?: (route: RouteDecisionResult) => void;
  onToken?: (delta: string) => void;
  onCategoryUpdated?: (result: TaxonomyGovernanceResult) => void;
  onBubbleCompleted?: (payload: {
    canvasId: string;
    bubbleId: string;
    aiResponse: string;
    actualModelUsed: string;
  }) => void;
  onBubblePostProcessed?: (result: PostProcessResult) => void;
}

const BubbleTurnState = Annotation.Root({
  canvasId: Annotation<string>(),
  bubbleId: Annotation<string>(),
  userPrompt: Annotation<string>(),
  quotedSnippet: Annotation<string | null>(),
  selectedModelMode: Annotation<ModelMode>(),
  isRoot: Annotation<boolean>(),
  treeDepth: Annotation<number>(),
  compiledContext: Annotation<CompiledTreeContext | null>(),
  routeDecision: Annotation<RouteDecisionResult | null>(),
  aiResponse: Annotation<string>(),
});

const TaxonomyTurnState = Annotation.Root({
  canvasId: Annotation<string>(),
  rootPrompt: Annotation<string>(),
  result: Annotation<TaxonomyGovernanceResult | null>(),
});

function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) {
    return true;
  }
  if (error instanceof Error) {
    return error.name === "AbortError" || /aborted|abort/i.test(error.message);
  }
  return false;
}

async function buildBubbleTurnGraph(
  callbacks: BubbleTurnCallbacks,
  signal?: AbortSignal,
  onAccumulate?: (text: string) => void,
) {
  const checkpointer = await getLangGraphCheckpointer();

  const graph = new StateGraph(BubbleTurnState)
    .addNode("compile_tree_context", async (state) => {
      const compiled = await compileTreeContext(state.bubbleId);
      return {
        compiledContext: compiled,
        isRoot: compiled.isRoot,
        treeDepth: compiled.treeDepth,
      };
    })
    .addNode("route_model", async (state) => {
      const routeDecision = await routeBubbleModel({
        userPrompt: state.userPrompt,
        quotedSnippet: state.quotedSnippet,
        treeDepth: state.treeDepth,
        selectedModelMode: state.selectedModelMode,
        signal,
      });

      await db
        .update(bubbleNodes)
        .set({
          actualModelUsed: routeDecision.actualModelUsed,
          status: "streaming",
          updatedAt: new Date(),
        })
        .where(eq(bubbleNodes.id, state.bubbleId));

      callbacks.onModelRouted?.(routeDecision);
      return { routeDecision };
    })
    .addNode("stream_chat_response", async (state) => {
      if (!state.compiledContext || !state.routeDecision) {
        throw new Error("Tree context and route decision must be resolved before streaming.");
      }

      let accumulated = "";
      const systemInstruction =
        state.routeDecision.tier === "low_hallucination"
          ? `${CHAT_SYSTEM_INSTRUCTION} ${LOW_HALLUCINATION_SYSTEM_ADDENDUM}`
          : CHAT_SYSTEM_INSTRUCTION;

      const stream = getAiProvider().streamChatResponse({
        model: state.routeDecision.modelId,
        thinkingLevel: state.routeDecision.thinkingLevel,
        systemInstruction,
        messages: state.compiledContext.messages,
        signal,
      });

      try {
        for await (const delta of stream) {
          if (signal?.aborted) {
            break;
          }
          accumulated += delta;
          onAccumulate?.(accumulated);
          callbacks.onToken?.(delta);
        }
      } catch (err) {
        if (!isAbortError(err, signal)) {
          throw err;
        }
      }

      const finalResponse =
        signal?.aborted && accumulated.trim().length === 0 ? "_Stopped._" : accumulated;
      const now = new Date();
      await db
        .update(bubbleNodes)
        .set({
          aiResponse: finalResponse,
          status: "completed",
          updatedAt: now,
        })
        .where(eq(bubbleNodes.id, state.bubbleId));

      await db
        .update(canvases)
        .set({ updatedAt: now })
        .where(eq(canvases.id, state.canvasId));

      if (!signal?.aborted) {
        callbacks.onBubbleCompleted?.({
          canvasId: state.canvasId,
          bubbleId: state.bubbleId,
          aiResponse: finalResponse,
          actualModelUsed: state.routeDecision.actualModelUsed,
        });
      }

      return { aiResponse: finalResponse };
    })
    .addEdge(START, "compile_tree_context")
    .addEdge("compile_tree_context", "route_model")
    .addEdge("route_model", "stream_chat_response")
    .addEdge("stream_chat_response", END);

  return graph.compile({ checkpointer });
}

async function buildTaxonomyGraph() {
  const checkpointer = await getLangGraphCheckpointer();

  const graph = new StateGraph(TaxonomyTurnState)
    .addNode("govern_and_assign_category", async (state) => {
      const result = await governAndAssignCategory({
        canvasId: state.canvasId,
        rootPrompt: state.rootPrompt,
      });
      return { result };
    })
    .addEdge(START, "govern_and_assign_category")
    .addEdge("govern_and_assign_category", END);

  return graph.compile({ checkpointer });
}

/**
 * Execute a complete bubble turn via LangGraph.js:
 * - On root turns, taxonomy governance runs in parallel without blocking TTFT.
 * - Main turn compiles tree context, routes model, streams tokens, and persists response.
 * - Background post-processing generates short_title, summary, and 768-dim embedding.
 */
export async function executeBubbleTurn(params: {
  canvasId: string;
  bubbleId: string;
  userPrompt: string;
  quotedSnippet: string | null;
  selectedModelMode: ModelMode;
  isRoot: boolean;
  signal?: AbortSignal;
  callbacks: BubbleTurnCallbacks;
}): Promise<{
  aiResponse: string;
  actualModelUsed: string;
  postProcess: PostProcessResult | null;
  taxonomyResult: TaxonomyGovernanceResult | null;
}> {
  let streamedText = "";

  const runId = Date.now();
  const [bubbleGraph, taxonomyGraph] = await Promise.all([
    buildBubbleTurnGraph(params.callbacks, params.signal, (text) => {
      streamedText = text;
    }),
    params.isRoot ? buildTaxonomyGraph() : Promise.resolve(null),
  ]);

  // Launch taxonomy governance concurrently so TTFT is never blocked.
  const taxonomyPromise: Promise<TaxonomyGovernanceResult | null> =
    params.isRoot && taxonomyGraph
      ? taxonomyGraph
          .invoke(
            {
              canvasId: params.canvasId,
              rootPrompt: params.userPrompt,
              result: null,
            },
            { configurable: { thread_id: `taxonomy:${params.canvasId}:${runId}` } },
          )
          .then((output) => {
            if (output.result) {
              params.callbacks.onCategoryUpdated?.(output.result);
            }
            return output.result;
          })
      : Promise.resolve(null);

  let turnOutput: {
    aiResponse: string;
    routeDecision: RouteDecisionResult | null;
  };

  try {
    turnOutput = await bubbleGraph.invoke(
      {
        canvasId: params.canvasId,
        bubbleId: params.bubbleId,
        userPrompt: params.userPrompt,
        quotedSnippet: params.quotedSnippet,
        selectedModelMode: params.selectedModelMode,
        isRoot: params.isRoot,
        treeDepth: 0,
        compiledContext: null,
        routeDecision: null,
        aiResponse: "",
      },
      { configurable: { thread_id: `bubble:${params.bubbleId}:${runId}` } },
    );
  } catch (error) {
    if (!isAbortError(error, params.signal)) {
      throw error;
    }
    turnOutput = {
      aiResponse: streamedText,
      routeDecision: null,
    };
  }

  const actualModelUsed = turnOutput.routeDecision?.actualModelUsed ?? "";

  if (params.signal?.aborted) {
    const finalResponse =
      streamedText.trim().length > 0 ? streamedText : "_Stopped._";
    const fallbackShortTitle =
      params.userPrompt.replace(/\s+/g, " ").trim().slice(0, 40) || "Stopped Bubble";
    const now = new Date();

    await db
      .update(bubbleNodes)
      .set({
        aiResponse: finalResponse,
        shortTitle: fallbackShortTitle,
        status: "completed",
        updatedAt: now,
      })
      .where(eq(bubbleNodes.id, params.bubbleId));

    const taxonomyResult = await taxonomyPromise.catch(() => null);
    return {
      aiResponse: finalResponse,
      actualModelUsed,
      postProcess: null,
      taxonomyResult,
    };
  }

  const [postProcess, taxonomyResult] = await Promise.all([
    postProcessBubble({
      bubbleId: params.bubbleId,
      canvasId: params.canvasId,
      isRoot: params.isRoot,
      userPrompt: params.userPrompt,
      aiResponse: turnOutput.aiResponse,
    }).then((result) => {
      params.callbacks.onBubblePostProcessed?.(result);
      return result;
    }),
    taxonomyPromise,
  ]);

  return {
    aiResponse: turnOutput.aiResponse,
    actualModelUsed,
    postProcess,
    taxonomyResult,
  };
}
