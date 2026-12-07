import type { BubbleStatus, ModelMode, ReplyType } from "@/types/chat";

export interface CategoryDto {
  id: string;
  name: string;
  scopeHint: string;
  sortOrder: number;
  canvasCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CanvasSummaryDto {
  id: string;
  categoryId: string | null;
  categoryName: string | null;
  title: string;
  bubbleCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface BubbleNodeDto {
  id: string;
  canvasId: string;
  parentId: string | null;
  replyType: ReplyType;
  status: BubbleStatus;
  shortTitle: string;
  userPrompt: string;
  aiResponse: string;
  summary: string;
  quotedSnippet: string | null;
  selectedModelMode: ModelMode;
  actualModelUsed: string;
  isCollapsed: boolean;
  hasEmbedding: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CanvasDetailDto {
  canvas: {
    id: string;
    categoryId: string | null;
    categoryName: string | null;
    title: string;
    createdAt: string;
    updatedAt: string;
  };
  nodes: BubbleNodeDto[];
}

export interface BubbleSearchResultDto {
  bubbleId: string;
  canvasId: string;
  canvasTitle: string;
  categoryName: string | null;
  shortTitle: string;
  snippet: string;
  isCollapsed: boolean;
  similarity: number;
}
