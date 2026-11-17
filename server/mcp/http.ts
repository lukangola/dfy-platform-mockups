/**
 * Mounts the Inana MCP server on the existing Express app at /mcp (Streamable
 * HTTP, stateless: a fresh McpServer per request). Authentication is a bearer
 * API token (Settings → Claude / MCP); the resolved AuthContext travels to the
 * server factory inside authInfo.extra, so no tool ever trusts a brand id
 * from the model without the platform's access check.
 */
import type { Express, Request, Response } from "express";
import type { AuthInfo } from "@modelcontextprotocol/server";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { toNodeHandler } from "@modelcontextprotocol/node";
import type { AuthContext } from "../lib/auth.js";
import { readBearerToken, verifyApiToken } from "../lib/apiTokens.js";
import { createInanaMcpServer } from "./server.js";

export const MCP_PATH = "/mcp";

type AuthExtra = { auth: AuthContext };

function unauthorized(res: Response, message: string) {
  // Header values must be ASCII; the human-readable detail goes in the JSON body.
  res.setHeader("WWW-Authenticate", 'Bearer realm="inana", error="invalid_token"');
  res.status(401).json({ error: message });
}

export function mountInanaMcp(app: Express): void {
  const handler = createMcpHandler(
    (ctx) => {
      const extra = ctx.authInfo?.extra as AuthExtra | undefined;
      if (!extra?.auth) throw new Error("MCP request reached the factory without an authenticated user");
      return createInanaMcpServer(extra.auth);
    },
    { onerror: (err) => console.error("[mcp] handler error:", err) },
  );
  const nodeHandler = toNodeHandler(handler, { onerror: (err) => console.error("[mcp] adapter error:", err) });

  app.all(MCP_PATH, async (req: Request, res: Response) => {
    try {
      const token = readBearerToken(req.headers.authorization);
      if (!token) return unauthorized(res, "Missing bearer token. Create one in Inana under Settings → Claude / MCP and send it as Authorization: Bearer <token>.");
      const verified = await verifyApiToken(token);
      if (!verified) return unauthorized(res, "Unknown, revoked or expired token. Create a new one in Inana under Settings → Claude / MCP.");

      const authInfo: AuthInfo = {
        token,
        clientId: verified.tokenId,
        scopes: ["inana"],
        ...(verified.expiresAt ? { expiresAt: Math.floor(verified.expiresAt.getTime() / 1000) } : {}),
        extra: { auth: verified.auth } satisfies AuthExtra,
      };
      // The adapter reads `auth` off the request object as the pass-through AuthInfo. Express already uses
      // `req.auth` for the cookie session (a different type), so hand it a thin view instead of mutating req.
      const view = {
        method: req.method,
        url: req.url,
        headers: req.headers,
        auth: authInfo,
        [Symbol.asyncIterator]: () => req[Symbol.asyncIterator](),
      };
      await nodeHandler(view, res, req.body);
    } catch (err) {
      console.error("[mcp] request failed:", err);
      if (!res.headersSent) res.status(500).json({ error: "MCP request failed" });
    }
  });
}
