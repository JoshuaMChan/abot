import assert from "node:assert/strict";
import { sql } from "drizzle-orm";

import { getLangGraphCheckpointer } from "@/ai/checkpointer";
import { compileTreeContext } from "@/ai/context";
import {
  setAiProviderForTesting,
  type AiProvider,
  type GenerateStructuredJsonParams,
  type StreamChatParams,
} from "@/ai/models";
import { POST as createBubbleRoute } from "@/app/api/bubbles/route";
import { PATCH as patchBubbleRoute } from "@/app/api/bubbles/[id]/route";
import { DELETE as deleteCanvasRoute, GET as getCanvasRoute } from "@/app/api/canvases/[id]/route";
import { GET as listCanvasesRoute } from "@/app/api/canvases/route";
import { GET as listCategoriesRoute } from "@/app/api/categories/route";
import { POST as streamChatRoute } from "@/app/api/chat/stream/route";
import { db, pool } from "@/db";
import { bubbleNodes, canvases } from "@/db/schema";
import { getEnv } from "@/lib/env";
import type { ChatStreamEvent, CompiledChatMessage, TaxonomyDecision } from "@/types/chat";

interface TimedSseEvent {
  atMs: number;
  event: ChatStreamEvent;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function makeDeterministicVector(seedText: string): number[] {
  const vec = new Array<number>(768).fill(0);
  let hash = 2166136261;
  for (let i = 0; i < seedText.length; i += 1) {
    hash ^= seedText.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  for (let i = 0; i < 768; i += 1) {
    hash ^= i + 1;
    hash = Math.imul(hash, 16777619);
    vec[i] = ((hash >>> 0) % 1000) / 1000;
  }
  return vec;
}

async function readSseStream(response: Response): Promise<TimedSseEvent[]> {
  assert.equal(response.status, 200, "SSE response status must be 200.");
  assert.ok(response.body, "SSE response body must be present.");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const events: TimedSseEvent[] = [];
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    buffer += decoder.decode(value, { stream: true });

    let boundary = buffer.indexOf("\n\n");
    while (boundary !== -1) {
      const rawBlock = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);

      const dataLine = rawBlock
        .split("\n")
        .find((line) => line.startsWith("data: "));
      if (dataLine) {
        const parsed = JSON.parse(dataLine.slice(6)) as ChatStreamEvent;
        events.push({ atMs: performance.now(), event: parsed });
      }
      boundary = buffer.indexOf("\n\n");
    }
  }

  return events;
}

async function runPhase2IntegrationTests(): Promise<void> {
  const env = getEnv();
  const createdCanvasIds: string[] = [];

  let nextTaxonomyDecision: TaxonomyDecision | null = null;
  let taxonomyDelayMs = 0;
  let routerCalls = 0;
  let nextRouterTier: "fast" | "pro" = "fast";
  let lastCapturedMessages: CompiledChatMessage[] = [];
  let lastCapturedChatModel = "";

  const mockProvider: AiProvider = {
    async generateStructuredJson<T>(params: GenerateStructuredJsonParams): Promise<T> {
      assert.equal(
        params.model,
        env.GEMINI_LITE_MODEL,
        "Taxonomy, router, and post-processing must use GEMINI_LITE_MODEL.",
      );

      if (params.systemInstruction.includes("dynamic taxonomy governor")) {
        if (taxonomyDelayMs > 0) {
          await sleep(taxonomyDelayMs);
        }
        assert.ok(nextTaxonomyDecision, "nextTaxonomyDecision must be configured by test.");
        return nextTaxonomyDecision as T;
      }

      if (params.systemInstruction.includes("complexity router")) {
        routerCalls += 1;
        return {
          tier: nextRouterTier,
          reason: `Test routed to ${nextRouterTier}.`,
        } as T;
      }

      if (params.systemInstruction.includes("completed conversation bubble")) {
        return {
          shortTitle: "Test Bubble Title",
          summary: "Dense factual summary of the bubble response for deep-tree compression.",
        } as T;
      }

      throw new Error(`Unexpected structured JSON prompt: ${params.systemInstruction}`);
    },

    async *streamChatResponse(params: StreamChatParams): AsyncGenerator<string, void, unknown> {
      lastCapturedMessages = params.messages;
      lastCapturedChatModel = params.model;
      await sleep(15);
      yield "Hello ";
      await sleep(15);
      yield "from BubbleTree!";
    },

    async embedText768(text: string): Promise<number[]> {
      return makeDeterministicVector(text);
    },
  };

  setAiProviderForTesting(mockProvider);

  try {
    // -----------------------------------------------------------------------
    // 1. Verify LangGraph PostgresSaver Schema Isolation
    // -----------------------------------------------------------------------
    await getLangGraphCheckpointer();

    const publicTablesRes = await pool.query<{ tablename: string }>(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename;",
    );
    assert.deepEqual(
      publicTablesRes.rows.map((r) => r.tablename),
      ["bubble_nodes", "canvases", "categories"],
      "public schema must remain strictly isolated from LangGraph checkpoint tables.",
    );

    const langgraphTablesRes = await pool.query<{ tablename: string }>(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'langgraph' ORDER BY tablename;",
    );
    assert.ok(
      langgraphTablesRes.rows.some((r) => r.tablename === "checkpoints"),
      "PostgresSaver checkpoints table must live inside the langgraph schema.",
    );

    // -----------------------------------------------------------------------
    // 2. Cold-Start Parallel Classification & Zero-TTFT Proof
    // -----------------------------------------------------------------------
    taxonomyDelayMs = 250;
    nextTaxonomyDecision = {
      action: "create_new",
      categoryName: "software architecture",
      scopeHint: "System design, distributed backends, and database modeling.",
    };
    nextRouterTier = "pro";

    const coldStartRes = await streamChatRoute(
      new Request("http://localhost/api/chat/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: "How should I design a multi-tenant PostgreSQL schema?",
          selectedModelMode: "auto",
        }),
      }),
    );

    const coldEvents = await readSseStream(coldStartRes);
    const turnStarted = coldEvents.find((e) => e.event.type === "turn_started");
    const firstToken = coldEvents.find((e) => e.event.type === "token");
    const categoryUpdated = coldEvents.find((e) => e.event.type === "category_updated");
    const bubbleCompleted = coldEvents.find((e) => e.event.type === "bubble_completed");
    const postProcessed = coldEvents.find((e) => e.event.type === "bubble_post_processed");

    assert.ok(turnStarted && turnStarted.event.type === "turn_started");
    assert.ok(firstToken && firstToken.event.type === "token");
    assert.ok(categoryUpdated && categoryUpdated.event.type === "category_updated");
    assert.ok(bubbleCompleted && bubbleCompleted.event.type === "bubble_completed");
    assert.ok(postProcessed && postProcessed.event.type === "bubble_post_processed");

    const rootCanvasId = turnStarted.event.canvasId;
    const rootBubbleId = turnStarted.event.bubbleId;
    createdCanvasIds.push(rootCanvasId);

    assert.ok(
      firstToken.atMs < categoryUpdated.atMs,
      `Expected TTFT (${firstToken.atMs}) to precede category_updated (${categoryUpdated.atMs}).`,
    );
    assert.equal(categoryUpdated.event.assignedCategory.name, "Software Architecture");
    assert.equal(categoryUpdated.event.categories.length, 1);
    assert.equal(lastCapturedChatModel, env.GEMINI_PRO_MODEL);
    assert.equal(routerCalls, 1);

    const dimCheck = await pool.query<{ dims: number }>(
      "SELECT vector_dims(embedding) AS dims FROM public.bubble_nodes WHERE id = $1;",
      [rootBubbleId],
    );
    assert.equal(dimCheck.rows[0]?.dims, 768, "Saved embedding must be 768 dimensions.");

    // -----------------------------------------------------------------------
    // 3. Case-Insensitive Idempotent Dedup & Reuse
    // -----------------------------------------------------------------------
    taxonomyDelayMs = 0;
    nextTaxonomyDecision = {
      action: "create_new",
      categoryName: "  SOFTWARE   architecture ",
      scopeHint: "Duplicate casing should idempotently reuse existing category.",
    };

    const dedupRes = await streamChatRoute(
      new Request("http://localhost/api/chat/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: "Compare B-tree vs HNSW indexes in Postgres.",
          selectedModelMode: "fast",
        }),
      }),
    );
    const dedupEvents = await readSseStream(dedupRes);
    const dedupTurn = dedupEvents.find((e) => e.event.type === "turn_started");
    const dedupCat = dedupEvents.find((e) => e.event.type === "category_updated");
    assert.ok(dedupTurn && dedupTurn.event.type === "turn_started");
    assert.ok(dedupCat && dedupCat.event.type === "category_updated");
    createdCanvasIds.push(dedupTurn.event.canvasId);

    assert.equal(
      dedupCat.event.categories.length,
      1,
      "Case-insensitive duplicate category name must reuse existing row.",
    );
    assert.equal(
      dedupCat.event.assignedCategory.id,
      categoryUpdated.event.assignedCategory.id,
    );

    // -----------------------------------------------------------------------
    // 4. 9-Category Hard Cap & Single-Transaction Rebalance/Merge
    // -----------------------------------------------------------------------
    const macroTopics = [
      "Personal Finance",
      "Health & Fitness",
      "Travel & Culture",
      "Product Strategy",
      "Data Science",
      "Creative Writing",
      "Career Growth",
      "Home & Cooking",
    ];

    for (const topic of macroTopics) {
      nextTaxonomyDecision = {
        action: "create_new",
        categoryName: topic,
        scopeHint: `Conversations about ${topic}.`,
      };
      const res = await streamChatRoute(
        new Request("http://localhost/api/chat/stream", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prompt: `Tell me about ${topic}.`,
            selectedModelMode: "fast",
          }),
        }),
      );
      const evs = await readSseStream(res);
      const started = evs.find((e) => e.event.type === "turn_started");
      assert.ok(started && started.event.type === "turn_started");
      createdCanvasIds.push(started.event.canvasId);
    }

    const catListAtCapRes = await listCategoriesRoute();
    const catListAtCap = (await catListAtCapRes.json()) as {
      categories: Array<{ id: string; name: string; canvasCount: number }>;
    };
    assert.equal(catListAtCap.categories.length, 9, "Taxonomy must reach exactly 9 categories.");

    // 4a. Test merge rebalance (9 -> 8 categories, zero orphaned canvases)
    const primaryCat = catListAtCap.categories[1];
    const secondaryCat = catListAtCap.categories[2];
    nextTaxonomyDecision = {
      action: "rebalance_and_assign",
      mode: "merge",
      targetCategoryId: primaryCat.id,
      secondaryCategoryId: secondaryCat.id,
      categoryName: "Lifestyle & Wellness",
      scopeHint: "Combined personal finance, health, and wellness topics.",
    };

    const mergeRes = await streamChatRoute(
      new Request("http://localhost/api/chat/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: "How do I balance budgeting and fitness?",
          selectedModelMode: "fast",
        }),
      }),
    );
    const mergeEvents = await readSseStream(mergeRes);
    const mergeStarted = mergeEvents.find((e) => e.event.type === "turn_started");
    const mergeCat = mergeEvents.find((e) => e.event.type === "category_updated");
    assert.ok(mergeStarted && mergeStarted.event.type === "turn_started");
    assert.ok(mergeCat && mergeCat.event.type === "category_updated");
    createdCanvasIds.push(mergeStarted.event.canvasId);

    assert.equal(mergeCat.event.categories.length, 8, "Merge must reduce category count to 8.");
    assert.equal(mergeCat.event.assignedCategory.name, "Lifestyle & Wellness");

    // 4b. Re-expand to 9, then test defensive hard-cap guard when LLM tries create_new at 9
    nextTaxonomyDecision = {
      action: "create_new",
      categoryName: "Physics & Math",
      scopeHint: "Physics, calculus, and formal mathematics.",
    };
    const expandBackRes = await streamChatRoute(
      new Request("http://localhost/api/chat/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: "Explain Noether's theorem.",
          selectedModelMode: "pro",
        }),
      }),
    );
    const expandBackEvents = await readSseStream(expandBackRes);
    const expandStarted = expandBackEvents.find((e) => e.event.type === "turn_started");
    assert.ok(expandStarted && expandStarted.event.type === "turn_started");
    createdCanvasIds.push(expandStarted.event.canvasId);

    nextTaxonomyDecision = {
      action: "create_new",
      categoryName: "Forbidden Tenth Category",
      scopeHint: "Should be blocked by hard cap.",
    };
    const blockedRes = await streamChatRoute(
      new Request("http://localhost/api/chat/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: "Random tenth topic.",
          selectedModelMode: "fast",
        }),
      }),
    );
    const blockedEvents = await readSseStream(blockedRes);
    const blockedStarted = blockedEvents.find((e) => e.event.type === "turn_started");
    const blockedCat = blockedEvents.find((e) => e.event.type === "category_updated");
    assert.ok(blockedStarted && blockedStarted.event.type === "turn_started");
    assert.ok(blockedCat && blockedCat.event.type === "category_updated");
    createdCanvasIds.push(blockedStarted.event.canvasId);

    assert.equal(
      blockedCat.event.categories.length,
      9,
      "Total categories MUST NEVER exceed 9.",
    );

    // -----------------------------------------------------------------------
    // 5. Tree Branching, Manual/Auto Routing, <quoted_focus>, and >8-Hop Compression
    // -----------------------------------------------------------------------
    const routerCallsBeforeManual = routerCalls;
    const directDraftRes = await createBubbleRoute(
      new Request("http://localhost/api/bubbles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          canvasId: rootCanvasId,
          parentId: rootBubbleId,
          replyType: "direct_reply",
          selectedModelMode: "fast",
        }),
      }),
    );
    assert.equal(directDraftRes.status, 201);
    const { bubble: directDraft } = (await directDraftRes.json()) as {
      bubble: { id: string };
    };

    const directStreamRes = await streamChatRoute(
      new Request("http://localhost/api/chat/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bubbleId: directDraft.id,
          prompt: "Show me an index example.",
          selectedModelMode: "fast",
        }),
      }),
    );
    const directEvents = await readSseStream(directStreamRes);
    const directRouted = directEvents.find((e) => e.event.type === "model_routed");
    assert.ok(directRouted && directRouted.event.type === "model_routed");
    assert.equal(directRouted.event.bypassedRouter, true);
    assert.equal(directRouted.event.actualModelUsed, env.GEMINI_FAST_MODEL);
    assert.equal(
      routerCalls,
      routerCallsBeforeManual,
      "Manual Fast selection must skip router LLM call.",
    );

    // Quote reply with <quoted_focus>
    nextRouterTier = "pro";
    const quoteStreamRes = await streamChatRoute(
      new Request("http://localhost/api/chat/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          canvasId: rootCanvasId,
          parentId: directDraft.id,
          replyType: "quote_reply",
          quotedSnippet: "multi-tenant PostgreSQL schema",
          prompt: "How do I enforce RLS here?",
          selectedModelMode: "auto",
        }),
      }),
    );
    await readSseStream(quoteStreamRes);
    const lastUserMsg = lastCapturedMessages[lastCapturedMessages.length - 1];
    assert.equal(lastUserMsg.role, "user");
    assert.ok(
      lastUserMsg.text.includes("<quoted_focus>\nmulti-tenant PostgreSQL schema\n</quoted_focus>"),
      "Quote reply must wrap quoted_snippet inside <quoted_focus>.",
    );
    assert.equal(
      lastCapturedMessages[0].role,
      "user",
      "Prefix order must start strictly from Root user prompt.",
    );

    // Toggle collapse via PATCH /api/bubbles/[id]
    const patchRes = await patchBubbleRoute(
      new Request(`http://localhost/api/bubbles/${directDraft.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isCollapsed: true }),
      }),
      { params: Promise.resolve({ id: directDraft.id }) },
    );
    assert.equal(patchRes.status, 200);

    // Deep-tree >8-hop summary compression test (10-hop chain)
    const deepCanvasInserted = await db
      .insert(canvases)
      .values({ title: "Deep Tree Test", categoryId: null })
      .returning({ id: canvases.id });
    const deepCanvasId = deepCanvasInserted[0].id;
    createdCanvasIds.push(deepCanvasId);

    let prevId: string | null = null;
    const chainIds: string[] = [];
    for (let depth = 0; depth <= 10; depth += 1) {
      const insertedNode: Array<{ id: string }> = await db
        .insert(bubbleNodes)
        .values({
          canvasId: deepCanvasId,
          parentId: prevId,
          replyType: depth === 0 ? "root" : "direct_reply",
          status: depth === 10 ? "draft" : "completed",
          shortTitle: `Node ${depth}`,
          userPrompt: `Prompt at depth ${depth}`,
          aiResponse: depth === 10 ? "" : `Full AI response at depth ${depth}`,
          summary: depth === 10 ? "" : `Summary at depth ${depth}`,
          selectedModelMode: "auto",
        })
        .returning({ id: bubbleNodes.id });
      prevId = insertedNode[0].id;
      chainIds.push(prevId);
    }

    const compiledDeep = await compileTreeContext(chainIds[10]);
    assert.equal(compiledDeep.treeDepth, 10);
    // Depth 0 (10 hops away) and Depth 1 (9 hops away) must use compressed summary.
    assert.equal(
      compiledDeep.messages[1].text,
      "[Compressed Ancestor Summary]\nSummary at depth 0",
    );
    assert.equal(
      compiledDeep.messages[3].text,
      "[Compressed Ancestor Summary]\nSummary at depth 1",
    );
    // Depth 2 (8 hops away) must retain full aiResponse.
    assert.equal(compiledDeep.messages[5].text, "Full AI response at depth 2");

    // -----------------------------------------------------------------------
    // 6. Canvas Query & Empty-Category Auto-Deletion
    // -----------------------------------------------------------------------
    const listCanvasesRes = await listCanvasesRoute(
      new Request("http://localhost/api/canvases"),
    );
    assert.equal(listCanvasesRes.status, 200);

    const detailRes = await getCanvasRoute(
      new Request(`http://localhost/api/canvases/${rootCanvasId}`),
      { params: Promise.resolve({ id: rootCanvasId }) },
    );
    assert.equal(detailRes.status, 200);

    for (const cid of createdCanvasIds) {
      const delRes = await deleteCanvasRoute(
        new Request(`http://localhost/api/canvases/${cid}`, { method: "DELETE" }),
        { params: Promise.resolve({ id: cid }) },
      );
      assert.equal(delRes.status, 200);
    }

    const finalCatRes = await listCategoriesRoute();
    const finalCats = (await finalCatRes.json()) as { categories: unknown[] };
    assert.equal(
      finalCats.categories.length,
      0,
      "All categories must auto-delete when their last canvas is removed.",
    );

    console.log("Phase 2 integration tests passed: schema isolation, parallel zero-TTFT taxonomy, 9-cap merge/dedup, >8-hop context compression, routing, and empty-category cleanup verified.");
  } finally {
    setAiProviderForTesting(null);
    await db.execute(sql`DELETE FROM public.canvases;`);
    await db.execute(sql`DELETE FROM public.categories;`);
    await pool.query(
      "TRUNCATE TABLE langgraph.checkpoint_writes, langgraph.checkpoint_blobs, langgraph.checkpoints;",
    );
    await pool.end();
  }
}

runPhase2IntegrationTests().catch((error: unknown) => {
  console.error("Phase 2 integration tests failed:", error);
  process.exit(1);
});
