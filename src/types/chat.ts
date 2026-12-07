export type ReplyType = "root" | "direct_reply" | "quote_reply";

export type BubbleStatus = "draft" | "streaming" | "completed" | "error";

export const MODEL_MODES = [
  "auto",
  "fast",
  "pro",
  "low_hallucination",
] as const;

export type ModelMode = (typeof MODEL_MODES)[number];

export type ChatExecutionTier = "fast" | "pro" | "low_hallucination";

export type ModelTier =
  | "lite"
  | "fast"
  | "pro"
  | "low_hallucination"
  | "embedding";

export type ModelThinkingLevel = "MINIMAL" | "LOW" | "MEDIUM" | "HIGH";

export interface CompiledChatMessage {
  role: "user" | "model";
  text: string;
}

export interface CategoryWithCount {
  id: string;
  name: string;
  scopeHint: string;
  sortOrder: number;
  canvasCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export type TaxonomyAction = "create_new" | "assign_existing" | "rebalance_and_assign";

export interface TaxonomyDecision {
  action: TaxonomyAction;
  targetCategoryId?: string | null;
  secondaryCategoryId?: string | null;
  categoryName?: string | null;
  scopeHint?: string | null;
  mode?: "rename" | "merge" | null;
}

export interface TaxonomyGovernanceResult {
  canvasId: string;
  assignedCategory: CategoryWithCount;
  categories: CategoryWithCount[];
  appliedAction: TaxonomyAction;
}

export interface RouteDecisionResult {
  tier: ChatExecutionTier;
  modelId: string;
  thinkingLevel?: ModelThinkingLevel;
  actualModelUsed: string;
  bypassedRouter: boolean;
  reason: string;
}

export interface PostProcessResult {
  bubbleId: string;
  canvasId: string;
  shortTitle: string;
  summary: string;
  hasEmbedding: boolean;
  canvasTitle?: string;
}

export type ChatStreamEvent =
  | {
      type: "turn_started";
      canvasId: string;
      bubbleId: string;
      parentId: string | null;
      replyType: ReplyType;
      isRoot: boolean;
    }
  | {
      type: "model_routed";
      bubbleId: string;
      selectedModelMode: ModelMode;
      actualModelUsed: string;
      tier: ChatExecutionTier;
      bypassedRouter: boolean;
    }
  | {
      type: "token";
      bubbleId: string;
      delta: string;
    }
  | {
      type: "category_updated";
      canvasId: string;
      assignedCategory: CategoryWithCount;
      categories: CategoryWithCount[];
      appliedAction: TaxonomyAction;
    }
  | {
      type: "bubble_completed";
      canvasId: string;
      bubbleId: string;
      aiResponse: string;
      actualModelUsed: string;
    }
  | {
      type: "bubble_post_processed";
      canvasId: string;
      bubbleId: string;
      shortTitle: string;
      summary: string;
      hasEmbedding: boolean;
      canvasTitle?: string;
    }
  | {
      type: "error";
      canvasId?: string;
      bubbleId?: string;
      message: string;
    };
