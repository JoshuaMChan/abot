import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";

import { pool } from "@/db";

export const LANGGRAPH_SCHEMA = "langgraph";

let checkpointerPromise: Promise<PostgresSaver> | null = null;

/**
 * Initialize and cache LangGraph's PostgresSaver strictly inside the dedicated
 * `langgraph` PostgreSQL schema so Drizzle migrations in `public` never conflict.
 */
export async function getLangGraphCheckpointer(): Promise<PostgresSaver> {
  if (!checkpointerPromise) {
    checkpointerPromise = (async () => {
      await pool.query(`CREATE SCHEMA IF NOT EXISTS ${LANGGRAPH_SCHEMA};`);
      const checkpointer = new PostgresSaver(pool, undefined, {
        schema: LANGGRAPH_SCHEMA,
      });
      await checkpointer.setup();
      return checkpointer;
    })().catch((error: unknown) => {
      checkpointerPromise = null;
      throw error;
    });
  }

  return checkpointerPromise;
}
