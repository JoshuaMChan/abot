import { GoogleGenAI } from "@google/genai";

import { getEnv, hasRealGeminiApiKey } from "@/lib/env";
import type { CompiledChatMessage, ModelTier } from "@/types/chat";

export const CHAT_SYSTEM_INSTRUCTION = [
  "You are BubbleTree, a helpful and precise AI assistant inside a non-linear tree-based chat workspace.",
  "Format responses using clean Markdown when appropriate.",
  "When a <quoted_focus> block is provided before the user's question, treat that excerpt as the primary focal point of the follow-up.",
  "Always respond in the exact natural language used by the user in their latest prompt.",
].join(" ");

export interface GenerateStructuredJsonParams {
  model: string;
  systemInstruction: string;
  prompt: string;
  schema: Record<string, unknown>;
}

export interface StreamChatParams {
  model: string;
  systemInstruction: string;
  messages: CompiledChatMessage[];
  signal?: AbortSignal;
}

export interface AiProvider {
  generateStructuredJson<T>(params: GenerateStructuredJsonParams): Promise<T>;
  streamChatResponse(params: StreamChatParams): AsyncGenerator<string, void, unknown>;
  embedText768(text: string): Promise<number[]>;
}

const EMBEDDING_DIMENSIONS = 768;

let cachedClient: GoogleGenAI | null = null;
let overrideProvider: AiProvider | null = null;

function getGoogleClient(): GoogleGenAI {
  if (!hasRealGeminiApiKey()) {
    throw new Error(
      "GEMINI_API_KEY in .env is still set to the placeholder value. Please configure a valid Google Gemini API key.",
    );
  }
  if (!cachedClient) {
    const env = getEnv();
    cachedClient = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
  }
  return cachedClient;
}

/**
 * Resolve a model name strictly from .env variables.
 */
export function resolveModelByTier(tier: ModelTier): string {
  const env = getEnv();
  switch (tier) {
    case "lite":
      return env.GEMINI_LITE_MODEL;
    case "fast":
      return env.GEMINI_FAST_MODEL;
    case "pro":
      return env.GEMINI_PRO_MODEL;
    case "embedding":
      return env.GEMINI_EMBEDDING_MODEL;
  }
}

const defaultGoogleAiProvider: AiProvider = {
  async generateStructuredJson<T>(params: GenerateStructuredJsonParams): Promise<T> {
    const client = getGoogleClient();
    const response = await client.models.generateContent({
      model: params.model,
      contents: params.prompt,
      config: {
        systemInstruction: params.systemInstruction,
        responseMimeType: "application/json",
        responseJsonSchema: params.schema,
        temperature: 0.2,
      },
    });

    const rawText = response.text?.trim();
    if (!rawText) {
      throw new Error(`Model ${params.model} returned an empty structured JSON response.`);
    }
    return JSON.parse(rawText) as T;
  },

  async *streamChatResponse(params: StreamChatParams): AsyncGenerator<string, void, unknown> {
    const client = getGoogleClient();
    const contents = params.messages.map((msg) => ({
      role: msg.role,
      parts: [{ text: msg.text }],
    }));

    const stream = await client.models.generateContentStream({
      model: params.model,
      contents,
      config: {
        systemInstruction: params.systemInstruction,
        abortSignal: params.signal,
      },
    });

    for await (const chunk of stream) {
      if (params.signal?.aborted) {
        break;
      }
      const delta = chunk.text;
      if (delta) {
        yield delta;
      }
    }
  },

  async embedText768(text: string): Promise<number[]> {
    const client = getGoogleClient();
    const model = resolveModelByTier("embedding");
    const response = await client.models.embedContent({
      model,
      contents: text,
      config: {
        outputDimensionality: EMBEDDING_DIMENSIONS,
      },
    });

    const values = response.embeddings?.[0]?.values;
    if (!values || values.length !== EMBEDDING_DIMENSIONS) {
      throw new Error(
        `Expected ${EMBEDDING_DIMENSIONS}-dimensional embedding from ${model}, received ${values?.length ?? 0}.`,
      );
    }
    return values;
  },
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildDeterministicVector(text: string): number[] {
  const vec = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  let normSq = 0;
  for (let i = 0; i < EMBEDDING_DIMENSIONS; i += 1) {
    hash ^= i + 1;
    hash = Math.imul(hash, 16777619);
    const val = ((hash >>> 0) % 1000) / 1000;
    vec[i] = val;
    normSq += val * val;
  }
  const norm = Math.sqrt(normSq) || 1;
  return vec.map((v) => v / norm);
}

const e2eMockAiProvider: AiProvider = {
  async generateStructuredJson<T>(params: GenerateStructuredJsonParams): Promise<T> {
    if (params.systemInstruction.includes("dynamic taxonomy governor")) {
      await sleep(350);
      const isColdStart = params.prompt.includes("Current category count: 0");
      const lowerPrompt = params.prompt.toLowerCase();
      const categoryName = lowerPrompt.includes("postgres") || lowerPrompt.includes("database")
        ? "Database Engineering"
        : "Software Architecture";
      const scopeHint =
        categoryName === "Database Engineering"
          ? "Relational schemas, indexing strategies, and query performance."
          : "System design, APIs, and distributed application architecture.";

      if (isColdStart) {
        return {
          action: "create_new",
          categoryName,
          scopeHint,
        } as T;
      }

      return {
        action: "create_new",
        categoryName,
        scopeHint,
      } as T;
    }

    if (params.systemInstruction.includes("complexity router")) {
      const lower = params.prompt.toLowerCase();
      const tier =
        lower.includes("architecture") ||
        lower.includes("prefix") ||
        lower.includes("postgres")
          ? "pro"
          : "fast";
      return {
        tier,
        reason: `Routed by ${resolveModelByTier("lite")} to ${tier} tier.`,
      } as T;
    }

    if (params.systemInstruction.includes("completed conversation bubble")) {
      const lower = params.prompt.toLowerCase();
      const shortTitle = lower.includes("prefix caching")
        ? "Prefix Cache Optimization"
        : lower.includes("index")
          ? "Ancestor Lookup Indexes"
          : "Single-Parent Tree Design";
      return {
        shortTitle,
        summary:
          "Single-parent adjacency trees store each node with a nullable parent_id foreign key, avoiding join tables and cycle checks while supporting fast recursive ancestor queries and immutable root-to-leaf prefix caching.",
      } as T;
    }

    throw new Error(`Unsupported structured JSON prompt in E2E mock: ${params.systemInstruction}`);
  },

  async *streamChatResponse(params: StreamChatParams): AsyncGenerator<string, void, unknown> {
    const lastMessage = params.messages[params.messages.length - 1]?.text ?? "";
    const quoteMatch = lastMessage.match(/<quoted_focus>\n([\s\S]*?)\n<\/quoted_focus>/);
    const quotedFocus = quoteMatch?.[1]?.trim();

    const chunks = quotedFocus
      ? [
          `### Focused Analysis\n\n`,
          `Focusing specifically on your quoted excerpt:\n`,
          `> "${quotedFocus}"\n\n`,
          `Because BubbleTree preserves an **immutable Root-to-Leaf prefix**, `,
          `every follow-up branch reuses the exact ancestor token sequence `,
          `while placing \`<quoted_focus>\` right before your new question.\n\n`,
          `- **Cache Efficiency:** Shared ancestors hit implicit KV prefix cache.\n`,
          `- **Branch Isolation:** Diverging child nodes never pollute sibling context.`,
        ]
      : [
          `### Single-Parent Tree Storage\n\n`,
          `Storing conversational trees via \`bubble_nodes.parent_id\` keeps the schema minimal and strictly acyclic:\n\n`,
          `- **Direct Adjacency:** Each bubble references one parent (\`NULL\` for root).\n`,
          `- **Recursive Traversal:** A \`WITH RECURSIVE\` CTE reconstructs the Root-to-Leaf chain in one round trip.\n\n`,
          `\`\`\`sql\nCREATE INDEX bubble_nodes_parent_id_idx ON bubble_nodes (parent_id);\n\`\`\``,
        ];

    for (const chunk of chunks) {
      if (params.signal?.aborted) {
        break;
      }
      await sleep(45);
      yield chunk;
    }
  },

  async embedText768(text: string): Promise<number[]> {
    return buildDeterministicVector(text);
  },
};

/**
 * Return the active AI provider (test override, opt-in E2E mock, or Google GenAI client).
 */
export function getAiProvider(): AiProvider {
  if (overrideProvider) {
    return overrideProvider;
  }
  if (process.env.BUBBLETREE_E2E_MOCK === "1" && !hasRealGeminiApiKey()) {
    return e2eMockAiProvider;
  }
  return defaultGoogleAiProvider;
}

/**
 * Override the AI provider in automated tests. Pass null to restore default.
 */
export function setAiProviderForTesting(provider: AiProvider | null): void {
  overrideProvider = provider;
}

/**
 * Convenience helper to compute a 768-dimensional embedding via the active provider.
 */
export async function embedText768(text: string): Promise<number[]> {
  return getAiProvider().embedText768(text);
}
