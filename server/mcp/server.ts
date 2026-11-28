/**
 * The Inana MCP server factory. One fresh McpServer per caller (per HTTP
 * request behind createMcpHandler, per connection on stdio), bound to the
 * AuthContext of the user whose API token authenticated the call.
 *
 * Tools live in tools.ts. This file adds the two read-only resources (brand
 * guidelines, product research) and the briefing prompt that pulls a brand's
 * knowledge into a conversation in one step.
 */
import { completable, McpServer, ResourceNotFoundError, ResourceTemplate } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { asc, eq, inArray } from "drizzle-orm";
import type { AuthContext } from "../lib/auth.js";
import { db, schema } from "../lib/db.js";
import { isUuid, loadProduct, researchOf, resolveBrand, visibleBrands } from "./access.js";
import { registerInanaTools } from "./tools.js";

export const INANA_MCP_NAME = "inana-mcp-server";
export const INANA_MCP_VERSION = "1.0.0";

const INSTRUCTIONS = `Inana is LVRG's creative-strategy platform. This server gives you a brand's knowledge: brand guidelines (voice, visuals, do's and don'ts), products with their strategic research reports, the five strategic angles per product with their test messages and ad copy, competitors, keywords and saved assets.

Start with inana_list_brands. Read inana_get_brand before writing in a brand's voice, and take product facts (ingredients, doses, prices, claims) only from inana_get_product and inana_get_product_research, never from memory.`;

export function createInanaMcpServer(auth: AuthContext): McpServer {
  const server = new McpServer({ name: INANA_MCP_NAME, version: INANA_MCP_VERSION }, { instructions: INSTRUCTIONS });

  registerInanaTools(server, auth);

  server.registerResource(
    "inana-brand-guidelines",
    new ResourceTemplate("inana://brands/{brandId}/guidelines", {
      list: async () => {
        const brands = await visibleBrands(auth);
        return {
          resources: brands
            .filter((b) => b.guidelinesMarkdown?.trim())
            .map((b) => ({
              uri: `inana://brands/${b.id}/guidelines`,
              name: `${b.name} brand guidelines`,
              description: `Brand guidelines for ${b.name}${b.brandUrl ? ` (${b.brandUrl})` : ""}`,
              mimeType: "text/markdown",
            })),
        };
      },
    }),
    { title: "Brand guidelines", description: "A brand's full guidelines document as markdown", mimeType: "text/markdown" },
    async (uri, { brandId }) => {
      const id = String(brandId);
      if (!isUuid(id)) throw new ResourceNotFoundError(uri.href);
      const brand = await resolveBrand(auth, id).catch(() => null);
      if (!brand || !brand.guidelinesMarkdown?.trim()) throw new ResourceNotFoundError(uri.href);
      return { contents: [{ uri: uri.href, mimeType: "text/markdown", text: brand.guidelinesMarkdown }] };
    },
  );

  server.registerResource(
    "inana-product-research",
    new ResourceTemplate("inana://products/{productId}/research", {
      list: async () => {
        const brands = await visibleBrands(auth);
        if (!brands.length) return { resources: [] };
        const products = await db
          .select({ id: schema.products.id, name: schema.products.name, brandId: schema.products.brandId, research: schema.products.research })
          .from(schema.products)
          .where(inArray(schema.products.brandId, brands.map((b) => b.id)))
          .orderBy(asc(schema.products.name));
        const brandName = new Map(brands.map((b) => [b.id, b.name]));
        return {
          resources: products
            .filter((p) => typeof (p.research as { markdown?: unknown } | null)?.markdown === "string")
            .map((p) => ({
              uri: `inana://products/${p.id}/research`,
              name: `${p.name} research report`,
              description: `Strategic research report for ${p.name} (${brandName.get(p.brandId) ?? "brand"})`,
              mimeType: "text/markdown",
            })),
        };
      },
    }),
    { title: "Product research report", description: "A product's strategic research report as markdown", mimeType: "text/markdown" },
    async (uri, { productId }) => {
      const id = String(productId);
      if (!isUuid(id)) throw new ResourceNotFoundError(uri.href);
      const loaded = await loadProduct(auth, id).catch(() => null);
      const md = loaded ? researchOf(loaded.product).markdown : undefined;
      if (!loaded || !md) throw new ResourceNotFoundError(uri.href);
      return { contents: [{ uri: uri.href, mimeType: "text/markdown", text: md }] };
    },
  );

  server.registerPrompt(
    "inana_brand_briefing",
    {
      title: "Brand briefing",
      description: "Load one brand's knowledge into the conversation: guidelines, products and angles, summarized once so the rest of the chat can build on it.",
      argsSchema: z.object({
        brand: completable(z.string().describe("Brand name"), async (value) => {
          const brands = await visibleBrands(auth);
          return brands.map((b) => b.name).filter((n) => n.toLowerCase().startsWith(value.toLowerCase()));
        }),
      }),
    },
    async ({ brand }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `Brief yourself on the brand "${brand}" from Inana before we work. Use inana_get_brand for the guidelines (read the voice & tone and do's & don'ts sections in full), inana_list_products, then inana_list_angles for each researched product. Then give me a compact briefing: who the brand is, its voice in three lines, and the products with their strongest angles. Keep this knowledge in mind for the rest of our conversation and check inana_get_product_research before stating any product fact.`,
          },
        },
      ],
    }),
  );

  return server;
}
