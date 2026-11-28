#!/usr/bin/env node
/**
 * Local stdio entry for the Inana MCP server, for Claude Desktop / Claude Code
 * on a machine that has the database URL (dev) — the same tools as /mcp.
 *
 *   INANA_TOKEN=inana_… pnpm mcp:stdio
 *
 * The token comes from Inana → Settings → Claude / MCP and decides which brands
 * are visible. Never log to stdout here: it carries the protocol.
 */
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { verifyApiToken } from "../lib/apiTokens.js";
import { createInanaMcpServer } from "./server.js";

async function main() {
  const token = process.env.INANA_TOKEN?.trim();
  if (!token) {
    console.error("INANA_TOKEN is required: create a token in Inana under Settings → Claude / MCP.");
    process.exit(1);
  }
  const verified = await verifyApiToken(token);
  if (!verified) {
    console.error("INANA_TOKEN is unknown, revoked or expired. Create a new one in Inana under Settings → Claude / MCP.");
    process.exit(1);
  }
  serveStdio(() => createInanaMcpServer(verified.auth));
  console.error(`inana-mcp-server running on stdio as ${verified.auth.user.email} (${verified.auth.role})`);
}

main().catch((err) => {
  console.error("inana-mcp-server failed to start:", err);
  process.exit(1);
});
