/**
 * Mint an Inana MCP token from the command line (no UI needed), e.g. on the
 * production host's shell or for a smoke test against the dev database.
 *
 *   pnpm mcp:token <user email> [token name]
 *
 * Prints the plaintext token once. It acts as that user, with their brand access.
 */
import { eq } from "drizzle-orm";
import { createApiToken } from "../server/lib/apiTokens.js";
import { db, schema } from "../server/lib/db.js";

async function main() {
  const [email, ...nameParts] = process.argv.slice(2);
  if (!email) {
    console.error("Usage: pnpm mcp:token <user email> [token name]");
    process.exit(1);
  }
  const [user] = await db.select().from(schema.users).where(eq(schema.users.email, email.trim().toLowerCase())).limit(1);
  if (!user) {
    console.error(`No user with email ${email}`);
    process.exit(1);
  }
  const name = nameParts.join(" ").trim() || "CLI token";
  const { token, summary } = await createApiToken({ userId: user.id, name });
  console.log(`Token "${summary.name}" for ${user.email} (shown once):`);
  console.log(token);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
