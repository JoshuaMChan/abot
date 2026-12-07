import { GoogleGenAI, ThinkingLevel } from "@google/genai";

import { getEnv, hasRealGeminiApiKey } from "@/lib/env";
import type { CompiledChatMessage, ModelThinkingLevel, ModelTier } from "@/types/chat";

export const CHAT_SYSTEM_INSTRUCTION = [
  "You are BubbleTree, a helpful and precise AI assistant inside a non-linear tree-based chat workspace.",
  "Format responses using clean Markdown when appropriate.",
  "When a <quoted_focus> block is provided before the user's question, treat that excerpt as the primary focal point of the follow-up.",
  "Always respond in the exact natural language used by the user in their latest prompt.",
].join(" ");

export const LOW_HALLUCINATION_SYSTEM_ADDENDUM = [
  "Low-Hallucination Mode is active: prioritize strict factual accuracy over speculation.",
  "Never fabricate citations, URLs, statistics, APIs, or unverified details.",
  "If a claim cannot be verified with high confidence from established facts or the provided context, explicitly state the uncertainty.",
].join(" ");

export interface GenerateStructuredJsonParams {
  model: string;
  systemInstruction: string;
  prompt: string;
  schema: Record<string, unknown>;
  signal?: AbortSignal;
}

export interface StreamChatParams {
  model: string;
  thinkingLevel?: ModelThinkingLevel;
  systemInstruction: string;
  messages: CompiledChatMessage[];
  signal?: AbortSignal;
}

export interface AiProvider {
  generateStructuredJson<T>(params: GenerateStructuredJsonParams): Promise<T>;
  streamChatResponse(params: StreamChatParams): AsyncGenerator<string, void, unknown>;
  embedText768(text: string, signal?: AbortSignal): Promise<number[]>;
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
    const useVertexExpress = process.env.GOOGLE_GENAI_USE_VERTEXAI === "true";
    cachedClient = useVertexExpress
      ? new GoogleGenAI({ vertexai: true, apiKey: env.GEMINI_API_KEY })
      : new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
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
    case "low_hallucination":
      return env.GEMINI_LOW_HALLUCINATION_MODEL;
    case "embedding":
      return env.GEMINI_EMBEDDING_MODEL;
  }
}

/**
 * Resolve the configured thinking level for Low-Hallucination mode from .env.
 */
export function resolveLowHallucinationThinkingLevel(): ModelThinkingLevel {
  return getEnv().GEMINI_LOW_HALLUCINATION_THINKING_LEVEL;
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
        abortSignal: params.signal,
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
        ...(params.thinkingLevel
          ? {
              thinkingConfig: {
                thinkingLevel: params.thinkingLevel as ThinkingLevel,
              },
            }
          : {}),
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

  async embedText768(text: string, signal?: AbortSignal): Promise<number[]> {
    const client = getGoogleClient();
    const model = resolveModelByTier("embedding");
    const response = await client.models.embedContent({
      model,
      contents: text,
      config: {
        outputDimensionality: EMBEDDING_DIMENSIONS,
        abortSignal: signal,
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

/**
 * Return the active AI provider (test override or Google GenAI client).
 */
export function getAiProvider(): AiProvider {
  return overrideProvider ?? defaultGoogleAiProvider;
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
export async function embedText768(
  text: string,
  signal?: AbortSignal,
): Promise<number[]> {
  return getAiProvider().embedText768(text, signal);
}
