import "dotenv/config";
import assert from "node:assert/strict";
import { Client } from "pg";

/**
 * Verify Phase 1 database schema, Pure Tree structure, schema isolation,
 * zero-seed cold start, and 768-dim HNSW vector index.
 */
async function verifyDatabase(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL environment variable is required.");
  }

  const client = new Client({ connectionString: databaseUrl });
  await client.connect();

  try {
    // 1. Verify pgvector extension
    const extRes = await client.query<{ extname: string }>(
      "SELECT extname FROM pg_extension WHERE extname = 'vector';",
    );
    assert.equal(extRes.rowCount, 1, "pgvector extension must be enabled.");

    // 2. Verify public and langgraph schemas exist
    const schemaRes = await client.query<{ schema_name: string }>(
      "SELECT schema_name FROM information_schema.schemata WHERE schema_name IN ('public', 'langgraph') ORDER BY schema_name;",
    );
    assert.deepEqual(
      schemaRes.rows.map((r) => r.schema_name),
      ["langgraph", "public"],
      "Both public and langgraph schemas must exist.",
    );

    // 3. Verify public tables are strictly bubble_nodes, canvases, categories (no bubble_edges)
    const tableRes = await client.query<{ tablename: string }>(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename;",
    );
    assert.deepEqual(
      tableRes.rows.map((r) => r.tablename),
      ["bubble_nodes", "canvases", "categories"],
      "public schema must contain strictly bubble_nodes, canvases, and categories.",
    );

    // 4. Verify zero-seed cold start (all tables start with 0 rows)
    const countRes = await client.query<{
      categories_count: number;
      canvases_count: number;
      bubble_nodes_count: number;
    }>(`
      SELECT
        (SELECT COUNT(*)::int FROM public.categories) AS categories_count,
        (SELECT COUNT(*)::int FROM public.canvases) AS canvases_count,
        (SELECT COUNT(*)::int FROM public.bubble_nodes) AS bubble_nodes_count;
    `);
    const counts = countRes.rows[0];
    assert.equal(counts.categories_count, 0, "categories table must start empty (0 rows).");
    assert.equal(counts.canvases_count, 0, "canvases table must start empty (0 rows).");
    assert.equal(counts.bubble_nodes_count, 0, "bubble_nodes table must start empty (0 rows).");

    // 5. Verify bubble_nodes.embedding is vector(768)
    const colRes = await client.query<{ data_type: string }>(
      `
      SELECT format_type(a.atttypid, a.atttypmod) AS data_type
      FROM pg_attribute a
      JOIN pg_class c ON a.attrelid = c.oid
      JOIN pg_namespace n ON c.relnamespace = n.oid
      WHERE n.nspname = 'public'
        AND c.relname = 'bubble_nodes'
        AND a.attname = 'embedding'
        AND NOT a.attisdropped;
      `,
    );
    assert.equal(colRes.rows[0]?.data_type, "vector(768)", "embedding column must be vector(768).");

    // 6. Verify HNSW cosine index and case-insensitive category name unique index
    const idxRes = await client.query<{ indexname: string; indexdef: string }>(
      `
      SELECT indexname, indexdef
      FROM pg_indexes
      WHERE schemaname = 'public'
        AND indexname IN ('bubble_nodes_embedding_hnsw_idx', 'categories_name_lower_trim_uidx')
      ORDER BY indexname;
      `,
    );
    assert.equal(idxRes.rowCount, 2, "Expected HNSW and case-insensitive unique indexes.");
    const hnswIdx = idxRes.rows.find((r) => r.indexname === "bubble_nodes_embedding_hnsw_idx");
    assert.ok(
      hnswIdx?.indexdef.includes("USING hnsw") && hnswIdx.indexdef.includes("vector_cosine_ops"),
      "bubble_nodes_embedding_hnsw_idx must use HNSW with vector_cosine_ops.",
    );

    // 7. Verify self-referencing parent_id foreign key
    const fkRes = await client.query<{ constraint_name: string }>(
      `
      SELECT constraint_name
      FROM information_schema.table_constraints
      WHERE table_schema = 'public'
        AND table_name = 'bubble_nodes'
        AND constraint_type = 'FOREIGN KEY'
        AND constraint_name = 'bubble_nodes_parent_id_bubble_nodes_id_fk';
      `,
    );
    assert.equal(fkRes.rowCount, 1, "Self-referencing parent_id foreign key must exist.");

    // 8. Verify schema isolation between langgraph and public
    await client.query("CREATE TABLE IF NOT EXISTS langgraph._isolation_probe (id int primary key);");
    const probePublicRes = await client.query<{ tablename: string }>(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename = '_isolation_probe';",
    );
    assert.equal(probePublicRes.rowCount, 0, "langgraph tables must never leak into public schema.");
    await client.query("DROP TABLE IF EXISTS langgraph._isolation_probe;");

    console.log("Database verification passed: Pure Tree schema, zero-seed cold start, schema isolation, and 768-dim HNSW index confirmed.");
  } finally {
    await client.end();
  }
}

verifyDatabase().catch((error: unknown) => {
  console.error("Database verification failed:", error);
  process.exit(1);
});
