/**
 * Personal access tokens for the MCP server.
 *
 *   GET    /api/tokens      → { tokens: ApiTokenSummary[] }   the caller's active tokens
 *   POST   /api/tokens      → { token, summary }              body { name }; `token` is shown once
 *   DELETE /api/tokens/:id  → { ok: true }                    revoke one of the caller's tokens
 *
 * Tokens always belong to the signed-in user; admins cannot list or mint
 * tokens for others (a token acts as its owner, so that would be impersonation).
 */
import { type Request, type Response, Router } from "express";
import { requireAuth } from "../lib/auth.js";
import { createApiToken, listApiTokens, revokeApiToken } from "../lib/apiTokens.js";

export const apiTokensRouter: Router = Router();

function sendError(res: Response, status: number, message: string) {
  res.status(status).json({ error: message });
}

apiTokensRouter.get("/", requireAuth, async (req: Request, res: Response) => {
  try {
    res.json({ tokens: await listApiTokens(req.auth!.user.id) });
  } catch (err) {
    console.error("[api-tokens] list failed:", err);
    sendError(res, 500, err instanceof Error ? err.message : String(err));
  }
});

apiTokensRouter.post("/", requireAuth, async (req: Request, res: Response) => {
  try {
    const raw = (req.body ?? {}) as { name?: unknown };
    const name = typeof raw.name === "string" ? raw.name.trim() : "";
    if (!name) return sendError(res, 400, "Give the token a name, e.g. \"Claude Desktop\".");
    if (name.length > 80) return sendError(res, 400, "Token name must be 80 characters or fewer.");
    const existing = await listApiTokens(req.auth!.user.id);
    if (existing.length >= 20) return sendError(res, 400, "You already have 20 active tokens. Revoke one before creating another.");
    const created = await createApiToken({ userId: req.auth!.user.id, name });
    res.status(201).json(created);
  } catch (err) {
    console.error("[api-tokens] create failed:", err);
    sendError(res, 500, err instanceof Error ? err.message : String(err));
  }
});

apiTokensRouter.delete("/:id", requireAuth, async (req: Request, res: Response) => {
  try {
    const ok = await revokeApiToken(req.auth!.user.id, req.params.id);
    if (!ok) return sendError(res, 404, "Token not found");
    res.json({ ok: true });
  } catch (err) {
    console.error("[api-tokens] revoke failed:", err);
    sendError(res, 500, err instanceof Error ? err.message : String(err));
  }
});
