import { Pool, types, type PoolClient } from "pg";

// A DATE has no time or time zone. Keep it as the text "2026-11-28".
types.setTypeParser(types.builtins.DATE, (value) => value);

// BIGINT (our ids, and count(*)) arrives as text. Turn it into a number,
// but fail loudly if it is ever too big for JavaScript to hold exactly.
types.setTypeParser(types.builtins.INT8, (value) => {
  const n = Number(value);
  if (!Number.isSafeInteger(n)) throw new Error(`BIGINT too large: ${value}`);
  return n;
});

// NUMERIC (money, quantities) is deliberately left as text.

function createPool() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set (see web/.env.local)");
  }

  const pool = new Pool({
    connectionString,
    max: 10,
    connectionTimeoutMillis: 5000,
  });

  // An idle connection can break (database restarted). Without this, Node crashes.
  pool.on("error", (err) => {
    console.error("Idle database connection failed:", err.message);
  });

  return pool;
}

// In development Next.js reloads files after each edit.
// Store the pool on globalThis so a reload reuses it.
const globalForDb = globalThis as unknown as { pool?: Pool };

export const pool = globalForDb.pool ?? createPool();

if (process.env.NODE_ENV !== "production") {
  globalForDb.pool = pool;
}

// Runs fn inside BEGIN ... COMMIT on ONE connection. If fn throws, everything
// it did is rolled back, so the database never keeps half a change.
export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let broken = false;
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      broken = true; // the connection itself failed; do not reuse it
    }
    throw err;
  } finally {
    client.release(broken);
  }
}
