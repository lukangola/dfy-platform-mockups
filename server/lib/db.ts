import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { env } from "./env.js";
import * as schema from "../db/schema.js";

// TCP keep-alive: without it a connection that died silently (laptop sleep, network change, pooler
// restart) is never noticed, and a query waiting on it never returns. With it the dead connection
// errors out after ~20 s and the query fails instead of hanging.
const pool = new pg.Pool({ connectionString: env.DATABASE_URL, keepAlive: true, keepAliveInitialDelayMillis: 10_000 });

// An idle pooled connection that drops (sleep, Wi-Fi change, pooler restart) makes the pool emit
// 'error'. Without a listener Node treats that as fatal and the whole API server exits. The pool
// has already discarded the broken connection, so logging is all that is needed; the next query
// opens a fresh one.
pool.on("error", (err) => {
  console.error(`[db] idle connection dropped: ${(err as NodeJS.ErrnoException).code ?? ""} ${err.message}`.trim());
});

export const db = drizzle(pool, { schema });
export { schema };
