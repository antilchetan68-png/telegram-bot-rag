import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

// The database is optional. Live chess, chat and voice all run in memory on the
// Node server, so the app boots and plays fine without Postgres. When
// DATABASE_URL is present, completed games are archived and shown in the lobby.
const databaseUrl = process.env.DATABASE_URL;

export const hasDatabase = Boolean(databaseUrl);

const globalForDb = globalThis as typeof globalThis & {
  __chessPgPool?: Pool;
};

export const pool = databaseUrl
  ? globalForDb.__chessPgPool ?? new Pool({ connectionString: databaseUrl, max: 5 })
  : null;

if (pool) {
  // An unreachable database must never take the realtime server down.
  pool.on("error", (error) => {
    console.error("Postgres pool error:", error.message);
  });
}

if (pool && process.env.NODE_ENV !== "production") {
  globalForDb.__chessPgPool = pool;
}

export const db = pool ? drizzle(pool) : null;
