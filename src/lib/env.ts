import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required."),
  GEMINI_API_KEY: z.string().min(1, "GEMINI_API_KEY is required."),
  GEMINI_LITE_MODEL: z.string().min(1, "GEMINI_LITE_MODEL is required."),
  GEMINI_FAST_MODEL: z.string().min(1, "GEMINI_FAST_MODEL is required."),
  GEMINI_PRO_MODEL: z.string().min(1, "GEMINI_PRO_MODEL is required."),
  GEMINI_LOW_HALLUCINATION_MODEL: z
    .string()
    .min(1, "GEMINI_LOW_HALLUCINATION_MODEL is required."),
  GEMINI_LOW_HALLUCINATION_THINKING_LEVEL: z
    .enum(["MINIMAL", "LOW", "MEDIUM", "HIGH"])
    .default("HIGH"),
  GEMINI_EMBEDDING_MODEL: z.string().min(1, "GEMINI_EMBEDDING_MODEL is required."),
});

export type AppEnv = z.infer<typeof envSchema>;

let cachedEnv: AppEnv | null = null;

/**
 * Load and validate runtime environment variables from process.env.
 * Never hardcode model identifiers in application source code.
 */
export function getEnv(): AppEnv {
  if (cachedEnv) {
    return cachedEnv;
  }

  const parsed = envSchema.safeParse({
    DATABASE_URL: process.env.DATABASE_URL,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    GEMINI_LITE_MODEL: process.env.GEMINI_LITE_MODEL,
    GEMINI_FAST_MODEL: process.env.GEMINI_FAST_MODEL,
    GEMINI_PRO_MODEL: process.env.GEMINI_PRO_MODEL,
    GEMINI_LOW_HALLUCINATION_MODEL: process.env.GEMINI_LOW_HALLUCINATION_MODEL,
    GEMINI_LOW_HALLUCINATION_THINKING_LEVEL:
      process.env.GEMINI_LOW_HALLUCINATION_THINKING_LEVEL,
    GEMINI_EMBEDDING_MODEL: process.env.GEMINI_EMBEDDING_MODEL,
  });

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  cachedEnv = parsed.data;
  return cachedEnv;
}

/**
 * Return true when a non-placeholder Gemini API key is configured.
 */
export function hasRealGeminiApiKey(): boolean {
  const { GEMINI_API_KEY } = getEnv();
  return GEMINI_API_KEY.trim().length > 0 && GEMINI_API_KEY !== "your-gemini-api-key";
}
