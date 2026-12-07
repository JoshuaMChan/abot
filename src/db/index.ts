import "dotenv/config";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import * as schema from "./schema";

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL environment variable is required.");
}

const globalForDb = globalThis as unknown as {
  pgPool?: Pool;
};

/**
 * Singleton PostgreSQL connection pool for Drizzle ORM.
 */
export const pool =
  globalForDb.pgPool ??
  new Pool({
    connectionString: process.env.DATABASE_URL,
  });

if (process.env.NODE_ENV !== "production") {
  globalForDb.pgPool = pool;
}

/**
 * Drizzle ORM database instance bound to public schema tables.
 */
export const db = drizzle(pool, { schema });
