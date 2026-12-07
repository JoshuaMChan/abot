import "dotenv/config";
import { Client } from "pg";

/**
 * Initialize PostgreSQL prerequisites:
 * 1. Enable the pgvector extension for 768-dim HNSW vector indexing.
 * 2. Create the isolated langgraph schema for LangGraph PostgresSaver checkpoints.
 *
 * Note: Categories table remains empty (Zero-Seed Cold Start).
 */
async function initializeDatabase(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL environment variable is required.");
  }

  const client = new Client({ connectionString: databaseUrl });
  await client.connect();

  try {
    await client.query("CREATE EXTENSION IF NOT EXISTS vector;");
    await client.query("CREATE SCHEMA IF NOT EXISTS langgraph;");

    const extResult = await client.query<{ extname: string }>(
      "SELECT extname FROM pg_extension WHERE extname = 'vector';",
    );
    if (extResult.rowCount === 0) {
      throw new Error("Failed to enable pgvector extension.");
    }

    const schemaResult = await client.query<{ schema_name: string }>(
      "SELECT schema_name FROM information_schema.schemata WHERE schema_name = 'langgraph';",
    );
    if (schemaResult.rowCount === 0) {
      throw new Error("Failed to create langgraph schema.");
    }

    console.log("Database initialization complete: vector extension enabled and langgraph schema ready.");
  } finally {
    await client.end();
  }
}

initializeDatabase().catch((error: unknown) => {
  console.error("Database initialization failed:", error);
  process.exit(1);
});
