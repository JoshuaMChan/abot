CREATE TABLE "bubble_nodes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"canvas_id" uuid NOT NULL,
	"parent_id" uuid,
	"reply_type" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"short_title" text DEFAULT '' NOT NULL,
	"user_prompt" text DEFAULT '' NOT NULL,
	"ai_response" text DEFAULT '' NOT NULL,
	"summary" text DEFAULT '' NOT NULL,
	"quoted_snippet" text,
	"selected_model_mode" text DEFAULT 'auto' NOT NULL,
	"actual_model_used" text DEFAULT '' NOT NULL,
	"is_collapsed" boolean DEFAULT false NOT NULL,
	"embedding" vector(768),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "canvases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"category_id" uuid,
	"title" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"scope_hint" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "bubble_nodes" ADD CONSTRAINT "bubble_nodes_canvas_id_canvases_id_fk" FOREIGN KEY ("canvas_id") REFERENCES "public"."canvases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bubble_nodes" ADD CONSTRAINT "bubble_nodes_parent_id_bubble_nodes_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."bubble_nodes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "canvases" ADD CONSTRAINT "canvases_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bubble_nodes_canvas_id_idx" ON "bubble_nodes" USING btree ("canvas_id");--> statement-breakpoint
CREATE INDEX "bubble_nodes_parent_id_idx" ON "bubble_nodes" USING btree ("parent_id");--> statement-breakpoint
CREATE INDEX "bubble_nodes_embedding_hnsw_idx" ON "bubble_nodes" USING hnsw ("embedding" vector_cosine_ops);--> statement-breakpoint
CREATE INDEX "canvases_category_id_idx" ON "canvases" USING btree ("category_id");--> statement-breakpoint
CREATE UNIQUE INDEX "categories_name_lower_trim_uidx" ON "categories" USING btree (lower(btrim("name")));