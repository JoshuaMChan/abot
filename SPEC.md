# Project Specification: BubbleTree — Non-Linear Tree Chat Application

## 1. Project Overview
Build a full-stack, non-linear "Bubble Tree" AI chat web application. Conversations start from a root bubble and branch outward into a strict tree via direct replies or text-selection quote replies. Bubbles can collapse into compact pills or expand to show full Q&A. Conversations are automatically organized by an AI-managed dynamic taxonomy (Zero-Seed Cold Start, strictly fewer than 10 categories), and each turn is dynamically routed across fast/flagship Gemini models via LangGraph.js.

## 2. Tech Stack & Architectural Constraints
- **Framework:** Next.js (App Router, TypeScript), Tailwind CSS, shadcn/ui.
- **Canvas Engine:** `@xyflow/react` (React Flow) + `dagre` (deterministic automatic tree layout).
- **AI & Orchestration:** `LangGraph.js` (`@langchain/langgraph`, `@langchain/langgraph-checkpoint-postgres`) + `@google/genai` (or `@langchain/google-genai`).
- **Database (Unified PostgreSQL):** Single PostgreSQL 17 instance with `pgvector` (`pgvector/pgvector:pg17` via `docker-compose.yml`), managed via **Drizzle ORM**.
  - **Schema Isolation (STRICT):** Application tables live in the `public` schema managed by Drizzle (`drizzle.config.ts` locked with `schemaFilter: ['public']`). Isolate LangGraph's `PostgresSaver` checkpoint tables inside a dedicated `langgraph` PostgreSQL schema so `drizzle-kit` migrations never conflict with `checkpointer.setup()`.
- **Environment-Driven Model Registry (STRICT):** NEVER hardcode model names in code. Read from `.env`:
  - `GEMINI_LITE_MODEL`: Ultra-low-latency small model for dynamic taxonomy management, model routing, and short title/summary generation.
  - `GEMINI_FAST_MODEL`: High-speed model for everyday chat and rapid branching.
  - `GEMINI_PRO_MODEL`: Flagship reasoning model for complex coding, math, and deep architectural queries.
  - `GEMINI_EMBEDDING_MODEL`: `gemini-embedding-001` configured explicitly with `outputDimensionality: 768`.
- **English-Only Codebase, UI & Taxonomy (STRICT):** All source code, identifiers, types, comments, docstrings, log/error messages, commit messages, and frontend UI copy (`"All"`, `"New Chat"`, `"Classifying..."`, `"Auto"`, `"Fast"`, `"Pro"`, `"Reply"`, `"Quote & Reply"`, empty states, tooltips, badges, notifications) MUST be strictly in English. All AI-generated `categories.name` (Title Case, 1–3 macro words) and `categories.scope_hint` MUST be strictly in English regardless of the user's prompt language.

## 3. Database Schema (Drizzle + pgvector, Pure Tree)
1. **`categories`** (AI-Managed Dynamic Taxonomy, Zero-Seed Cold Start, Hard Cap <= 9):
   - `id` (UUID, PK), `name` (text, case-insensitively unique via `LOWER(TRIM(name))`, English Title Case, 1–3 words / 2–30 chars), `scope_hint` (text, concise English AI-generated description of what belongs here), `sort_order` (int), `created_at`, `updated_at`.
   - **Zero-Seed Cold Start:** No preset categories are seeded (`categories` starts at `0` rows). The left sidebar initially displays only `"All"`, and categories are created, reused, generalized/merged, and cleaned up dynamically by AI with total row count strictly `< 10` (maximum 9).
2. **`canvases`** (Conversations / Trees):
   - `id` (UUID, PK), `category_id` (FK -> `categories.id`, nullable briefly while initial async classification runs), `title` (text), `created_at`, `updated_at`.
3. **`bubble_nodes`** (Single-Parent Adjacency Tree — NO `bubble_edges` table):
   - `id` (UUID, PK), `canvas_id` (FK -> `canvases.id` ON DELETE CASCADE).
   - `parent_id` (UUID, nullable, self-referencing FK -> `bubble_nodes.id`; `null` = root bubble).
   - `reply_type` (`'root' | 'direct_reply' | 'quote_reply'`).
   - `status` (`'draft' | 'streaming' | 'completed' | 'error'`).
   - `short_title` (text, concise 3–6 words / up to 40 chars displayed when collapsed), `user_prompt` (text), `ai_response` (text), `summary` (text, ~150 words for deep-branch compression).
   - `quoted_snippet` (text, nullable — stores the selected passage from parent when `reply_type = 'quote_reply'`).
   - `selected_model_mode` (`'auto' | 'fast' | 'pro'`), `actual_model_used` (text).
   - `is_collapsed` (boolean, default `false`).
   - `embedding` (`vector(768)` with HNSW cosine index `vector_cosine_ops`).

## 4. Core Functional Requirements

### Feature 1: AI Dynamic Category Taxonomy (Zero-Seed Cold Start, Strictly < 10 Categories)
- **Left Sidebar:** Starts with only `"All"` on cold start (`0` categories). Once conversations exist, displays `"All"` plus AI-maintained English categories (strictly `< 10`, max 9) with conversation counts. Clicking a category filters the conversation list. When a user deletes a conversation and its category's remaining conversation count drops to `0`, the system automatically deletes that empty category inside the same database transaction.
- **Dynamic Taxonomy Governance (`GEMINI_LITE_MODEL`):**
  When a `"New Chat"` (New Canvas) submits its root prompt, pass the root prompt + current `categories` list (`id`, `name`, `scope_hint`, `canvas_count`) to `GEMINI_LITE_MODEL` with structured JSON output (always generating English Title Case 1–3 word macro category names, avoiding narrow single-question labels, regardless of prompt language):
  1. `create_new` (Cold Start & Expansion):
     - **Cold Start (`categories` has `0` rows):** Automatically execute `create_new` to establish the first broad, macro-level English category (`1–3 words`, Title Case, avoiding overly granular single-question naming) + concise English `scope_hint`, and assign the new canvas to it.
     - **Subsequent Conversations:** Allowed ONLY when current category count `< 9` AND existing categories clearly do not fit.
     - **Case-Insensitive Idempotent Deduplication:** Enforce case-insensitive uniqueness on `categories.name` (`LOWER(TRIM(name))`) when writing so concurrent or repeated creations of the same category name (ignoring case/whitespace) idempotently reuse the existing category row rather than duplicating or throwing an error.
  2. `assign_existing` (Reuse Preference): Once categories exist, prefer matching an existing macro category to prevent fragmentation.
  3. `rebalance_and_assign` (Cap & Overlap Consolidation): When category count reaches `9` (or two existing categories semantically overlap), generalize/rename an existing category OR merge two overlapping categories into one broader English macro category (with case-insensitive name deduplication) and reassign affected `canvases.category_id` inside a **single PostgreSQL transaction** so total categories NEVER reach 10 and zero conversations are orphaned.
- **Zero-Blocking Parallel Execution:** Run taxonomy governance **in parallel** with main chat routing & token streaming. Immediately render the new conversation in the sidebar with a pulsing `"Classifying..."` badge, then push a `category_updated` SSE event to update its assigned category once `GEMINI_LITE_MODEL` finishes.

### Feature 2: Small-Model Auto Router + Manual Override
- Provide a clean model selector in the prompt input bar: `Auto` (default), `Fast`, `Pro`.
- If `Fast` or `Pro` is manually chosen, skip the router LLM call and invoke the corresponding model directly.
- If `Auto`, `GEMINI_LITE_MODEL` evaluates prompt intent, reasoning/code complexity, quoted snippet context, and tree depth to pick `GEMINI_FAST_MODEL` vs `GEMINI_PRO_MODEL`, persisting `actual_model_used` to show as a badge on the bubble.

### Feature 3: Pure Tree Canvas, Auto-Layout & Selection-Only Interaction
- **No Node/Edge Dragging:** Configure React Flow with `nodesDraggable={false}`, `nodesConnectable={false}`, and `elementsSelectable={true}`. Allow smooth viewport panning/zooming on the empty canvas background (`panOnDrag` only on pane, never hijacking pointer events inside bubbles).
- **Automatic Tree Layout:** Compute clean hierarchical coordinates (`dagre`, Left-to-Right or Top-to-Bottom) automatically whenever nodes are created, expanded, or collapsed. Render smooth non-interactive edges derived directly from `bubble_nodes.parent_id`.
- **Collapse / Expand Selection:** Clicking a bubble header/toggle switches `is_collapsed`. Collapsed bubbles shrink into a neat pill (`short_title` + model tag); expanded bubbles render `user_prompt`, optional `quoted_snippet` callout, and full Markdown `ai_response`.
- **Direct Reply & Text-Selection Right-Click Quote:**
  - **Direct Reply:** Clicking `"Reply"` on a selected bubble creates a child node (`parent_id = current.id`, `reply_type = 'direct_reply'`) extending outward.
  - **Passage Selection Quote:** Bubble text uses native text selection (`select-text nowheel`). Selecting any text passage inside an expanded bubble and right-clicking (opening a custom context menu `"Quote & Reply"`, plus a lightweight floating button near the selection) spawns a child bubble (`parent_id = current.id`, `reply_type = 'quote_reply'`) pre-loaded with `quoted_snippet` and focuses its input box.

## 5. LangGraph.js Execution Pipeline & Prefix-Cache Optimization
Implement a streamlined `StateGraph` streamed to the client via SSE:
1. `compile_tree_context`: Walk upward via `parent_id` (`[Root -> ... -> Parent -> Current]`). Keep ancestor message order strictly immutable from Root downward to maximize Gemini API implicit KV cache hits. For ancestor nodes more than 8 hops away from current leaf, substitute `summary` instead of full text. If `quoted_snippet` exists, append it cleanly inside `<quoted_focus>` right before the current user prompt.
2. Parallel branch (Root node only): `govern_and_assign_category` (`GEMINI_LITE_MODEL` + transactional DB update -> emits `category_updated` SSE event).
3. `route_model`: Conditional edge (`manual` -> direct; `auto` -> `GEMINI_LITE_MODEL` classifier).
4. `stream_chat_response`: Streams tokens to frontend and updates `bubble_nodes`.
5. `post_process_bubble`: Async step generating `short_title`, `summary` (`GEMINI_LITE_MODEL`), and `768-dim` embedding (`GEMINI_EMBEDDING_MODEL`) persisted to Postgres.
