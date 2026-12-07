import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  vector,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";

/**
 * AI-managed dynamic taxonomy categories (Zero-Seed Cold Start, hard cap <= 9 rows).
 */
export const categories = pgTable(
  "categories",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: text("name").notNull(),
    scopeHint: text("scope_hint").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("categories_name_lower_trim_uidx").on(sql`lower(btrim(${table.name}))`),
  ],
);

/**
 * Conversation trees (canvases) belonging to an AI-assigned category.
 */
export const canvases = pgTable(
  "canvases",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    categoryId: uuid("category_id").references(() => categories.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("canvases_category_id_idx").on(table.categoryId)],
);

/**
 * Single-parent adjacency tree nodes (strict Pure Tree; no bubble_edges table).
 */
export const bubbleNodes = pgTable(
  "bubble_nodes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    canvasId: uuid("canvas_id")
      .notNull()
      .references(() => canvases.id, { onDelete: "cascade" }),
    parentId: uuid("parent_id").references((): AnyPgColumn => bubbleNodes.id, {
      onDelete: "cascade",
    }),
    replyType: text("reply_type", {
      enum: ["root", "direct_reply", "quote_reply"],
    }).notNull(),
    status: text("status", {
      enum: ["draft", "streaming", "completed", "error"],
    })
      .notNull()
      .default("draft"),
    shortTitle: text("short_title").notNull().default(""),
    userPrompt: text("user_prompt").notNull().default(""),
    aiResponse: text("ai_response").notNull().default(""),
    summary: text("summary").notNull().default(""),
    quotedSnippet: text("quoted_snippet"),
    selectedModelMode: text("selected_model_mode", {
      enum: ["auto", "fast", "pro", "low_hallucination"],
    })
      .notNull()
      .default("auto"),
    actualModelUsed: text("actual_model_used").notNull().default(""),
    isCollapsed: boolean("is_collapsed").notNull().default(false),
    embedding: vector("embedding", { dimensions: 768 }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("bubble_nodes_canvas_id_idx").on(table.canvasId),
    index("bubble_nodes_parent_id_idx").on(table.parentId),
    index("bubble_nodes_embedding_hnsw_idx").using(
      "hnsw",
      table.embedding.op("vector_cosine_ops"),
    ),
  ],
);

export type Category = typeof categories.$inferSelect;
export type NewCategory = typeof categories.$inferInsert;

export type Canvas = typeof canvases.$inferSelect;
export type NewCanvas = typeof canvases.$inferInsert;

export type BubbleNode = typeof bubbleNodes.$inferSelect;
export type NewBubbleNode = typeof bubbleNodes.$inferInsert;
