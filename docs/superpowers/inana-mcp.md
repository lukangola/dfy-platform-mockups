# Inana MCP server: plug a brand's knowledge into Claude

Inana exposes its brand knowledge as an MCP (Model Context Protocol) server. Connect it to Claude Code or Claude Desktop and any conversation can read a brand's guidelines, products, research, angles, test messages, ad copy, competitors, keywords and saved assets, scoped to the brands your Inana account can see.

## 1. Create a token (two minutes)

1. Open Inana → **Settings → Claude / MCP**.
2. Give the token a name (for example "Claude Desktop") and click **Create token**.
3. Copy the token. It is shown once. It acts as you: Claude sees exactly the brands you see, nothing more.

Revoke a token on the same page when a machine is retired. Alternatively, on a host with database access: `pnpm mcp:token <your email> "<name>"`.

## 2. Connect Claude

The endpoint is `https://app.inana.ai/mcp` (in local development `http://localhost:3001/mcp`). The settings page shows both snippets with your token already filled in.

**Claude Code**

```bash
claude mcp add --transport http inana https://app.inana.ai/mcp --header "Authorization: Bearer <your token>"
```

**Claude Desktop** (Settings → Developer → Edit Config, merge into `mcpServers`; needs Node.js installed):

```json
{
  "mcpServers": {
    "inana": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://app.inana.ai/mcp", "--header", "Authorization:${INANA_AUTH}"],
      "env": { "INANA_AUTH": "Bearer <your token>" }
    }
  }
}
```

Restart Claude Desktop afterwards. `mcp-remote` is needed because Claude Desktop cannot send a static bearer header to a remote server on its own.

**claude.ai custom connectors** require OAuth, which this server does not provide yet. Use Claude Desktop or Claude Code until then.

**Local stdio** (developer machine with `.env.local`): `INANA_TOKEN=<your token> pnpm mcp:stdio` runs the same tools over stdio against the dev database.

## 3. Use it

Start with the built-in prompt **inana_brand_briefing** (type `/` in Claude Code, or the prompts menu in Claude Desktop) and pick a brand. Claude reads the guidelines, products and angles once and keeps them in mind. Or just ask: "Brief yourself on wellbe from Inana, then write three hooks for the sleep product in its voice."

Tools (all prefixed `inana_`, all read-only):

| Tool | What it returns |
| --- | --- |
| `list_brands` | Brands you can see, with ids. Call this first. |
| `get_brand` | Website, niche, colors, fonts and the guidelines document; `section` reads one section (`"6"`, `"voice"`). |
| `list_products`, `get_product` | Products; facts, fact sheet, images, mechanism, angle list. |
| `get_product_research` | The strategic research report, paged by characters (`offset` / `next_offset`). |
| `list_angles`, `get_angle` | The five angles; one angle with its test messages, primary ad copy and customer statements (`include` picks parts). |
| `list_competitors`, `get_keywords`, `list_assets` | Ad Inspo Console competitors, keyword sets and search terms, saved brand assets. |
| `search` | Ranked snippets across all of the above with the tool call that reads the full source. |

Every tool takes `response_format: "json"` for structured output. Results stay under 25,000 characters; lists page with `offset`, and the model is told how to fetch the rest.

Resources: `inana://brands/{brandId}/guidelines` and `inana://products/{productId}/research` can be attached as context by clients that support resources.

## 4. How it is built

- `server/mcp/server.ts` creates one `McpServer` per request (SDK v2, `@modelcontextprotocol/server`), bound to the authenticated user. Tools live in `server/mcp/tools.ts`, access rules in `server/mcp/access.ts` (reusing `server/lib/brandAccess.ts`), pure formatting in `server/mcp/format.ts`.
- `server/mcp/http.ts` mounts Streamable HTTP at `/mcp` on the existing Express app. Auth is a bearer token checked by `server/lib/apiTokens.ts` (SHA-256 hashes in the `api_tokens` table, migration 0040). Missing or bad tokens get a 401 with a `WWW-Authenticate: Bearer` challenge.
- `server/routes/apiTokens.ts` serves `GET/POST /api/tokens` and `DELETE /api/tokens/:id` for the settings tab (`client/src/components/settings/McpTab.tsx`).
- No new secrets or environment variables. Deploying the branch is enough; the migration runs on boot in production.

## 5. Checking it

```bash
pnpm test                                   # unit tests, incl. server/mcp/format.test.ts and server/lib/apiTokens.test.ts
INANA_TOKEN=<token> pnpm mcp:smoke          # end-to-end against http://localhost:3001/mcp (read-only)
INANA_TOKEN=<token> MCP_URL=https://app.inana.ai/mcp pnpm mcp:smoke
npx @modelcontextprotocol/inspector         # interactive: connect to the URL with the Authorization header
```

The smoke test lists the tools, walks brands → products → angles, runs a search, and checks that a missing token is rejected.

Team notes (the Slack employees' brand memory) live on the `ai-employees` branch; once that branch is merged, a `list_team_notes` / `add_team_note` pair can be added here in a few lines.
