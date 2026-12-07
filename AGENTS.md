# BubbleTree Global Project Rules

1. **English-Only Codebase & UI (STRICT):**
   - All source code, identifiers, types, comments, docstrings, log/error messages, and commit messages MUST be written strictly in English.
   - All frontend UI copy (sidebar labels, buttons, context menus, placeholders, tooltips, badges, empty states, notifications) and database seed data MUST be strictly in English.
   - All AI-generated taxonomy metadata (`categories.name` and `categories.scope_hint`) MUST always be generated in concise English (Title Case, 1-3 words), regardless of the language the user types in a chat prompt.
2. **Pure Single-Parent Tree Architecture:**
   - Represent parent-child relationships exclusively via `bubble_nodes.parent_id`.
   - NEVER create a `bubble_edges` table, multi-parent merge logic, or cycle-detection graphs.
3. **Selection-Only Canvas & Automatic Tree Layout:**
   - Configure React Flow strictly with `nodesDraggable={false}`, `nodesConnectable={false}`, and `elementsSelectable={true}`.
   - Compute all node positions deterministically via `dagre` automatic tree layout.
4. **Environment-Driven Model Registry:**
   - NEVER hardcode Gemini model IDs in source code. Read `GEMINI_LITE_MODEL`, `GEMINI_FAST_MODEL`, `GEMINI_PRO_MODEL`, and `GEMINI_EMBEDDING_MODEL` (explicitly set to `outputDimensionality: 768`) from `.env`.
5. **PostgreSQL Schema Isolation:**
   - Lock `drizzle.config.ts` with `schemaFilter: ['public']`.
   - Initialize LangGraph's `PostgresSaver` strictly inside a dedicated `langgraph` PostgreSQL schema so Drizzle migrations never conflict with checkpoint tables.
6. **Dynamic Taxonomy Hard Cap:**
   - Total categories MUST remain strictly fewer than 10 (maximum 9 rows). Any category rename, generalization, or merge MUST run inside a single PostgreSQL transaction with zero orphaned canvases.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
