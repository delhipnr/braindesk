import "server-only";
import { Pool } from "pg";

const globalForDb = globalThis as unknown as { pool?: Pool };

export function db(): Pool {
  if (!globalForDb.pool) {
    const pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      connectionTimeoutMillis: 2000,
      query_timeout: 2000,
      max: 5,
    });
    // An idle connection dropping must not crash the server.
    pool.on("error", (error) => console.error("Database pool error:", error.message));
    globalForDb.pool = pool;
  }
  return globalForDb.pool;
}
