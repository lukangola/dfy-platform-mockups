/**
 * Self-check for the Inana MCP server over Streamable HTTP.
 *
 *   INANA_TOKEN=inana_… pnpm mcp:smoke                 # against http://localhost:3001/mcp
 *   INANA_TOKEN=… MCP_URL=https://app.inana.ai/mcp pnpm mcp:smoke
 *
 * Connects as a client, lists tools, reads brands → products → angles, runs a search, checks that a bad argument comes back as a tool error and that
 * a missing token is rejected with 401. Exits non-zero on any failure. Read-only.
 */
import { strict as assert } from "node:assert";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

const url = new URL(process.env.MCP_URL ?? "http://localhost:3001/mcp");
const token = process.env.INANA_TOKEN;
if (!token) {
  console.error("INANA_TOKEN is required (Inana → Settings → Claude / MCP).");
  process.exit(1);
}

const EXPECTED_TOOLS = [
  "inana_get_angle",
  "inana_get_brand",
  "inana_get_keywords",
  "inana_get_product",
  "inana_get_product_research",
  "inana_list_angles",
  "inana_list_assets",
  "inana_list_brands",
  "inana_list_competitors",
  "inana_list_products",
  "inana_search",
];

type ToolResult = { isError?: boolean; content: Array<{ type: string; text?: string }>; structuredContent?: unknown };
const textOf = (r: ToolResult) => r.content.map((c) => c.text ?? "").join("\n");

async function main() {
  // 1. No token → 401 with a WWW-Authenticate challenge.
  const unauth = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "smoke", version: "0" } } }),
  });
  assert.equal(unauth.status, 401, `expected 401 without a token, got ${unauth.status}`);
  assert.ok(unauth.headers.get("www-authenticate")?.startsWith("Bearer"), "401 must carry a Bearer challenge");

  // 2. Authenticated client.
  const client = new Client({ name: "inana-mcp-smoke", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));

  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), EXPECTED_TOOLS, "tool list differs");
  for (const t of tools) {
    assert.ok(t.description && t.description.length > 20, `${t.name} needs a description`);
    assert.ok(t.annotations, `${t.name} needs annotations`);
  }

  const brands = (await client.callTool({ name: "inana_list_brands", arguments: { response_format: "json" } })) as ToolResult;
  assert.ok(!brands.isError, `list_brands failed: ${textOf(brands)}`);
  const brandList = (brands.structuredContent as { brands: Array<{ id: string; name: string; productCount: number }> }).brands;
  console.error(`brands visible: ${brandList.map((b) => `${b.name} (${b.productCount})`).join(", ") || "none"}`);

  // Markdown mode too.
  const brandsMd = (await client.callTool({ name: "inana_list_brands", arguments: {} })) as ToolResult;
  assert.ok(!brandsMd.isError && textOf(brandsMd).length > 0);

  // Bad brand → tool error that names the visible brands.
  const bad = (await client.callTool({ name: "inana_get_brand", arguments: { brand: "definitely-not-a-brand-xyz" } })) as ToolResult;
  assert.equal(bad.isError, true, "unknown brand must be a tool error");
  assert.ok(/inana_list_brands|no access/i.test(textOf(bad)), `error should point at inana_list_brands: ${textOf(bad)}`);

  // Invalid argument → validation error.
  const invalid = (await client.callTool({ name: "inana_search", arguments: { brand: "x", query: "a" } })) as ToolResult;
  assert.equal(invalid.isError, true, "a one-character query should be rejected");

  const brand = brandList.find((b) => b.productCount > 0) ?? brandList[0];
  if (!brand) {
    console.error("No brands visible to this token; skipping brand-level checks.");
  } else {
    const g = (await client.callTool({ name: "inana_get_brand", arguments: { brand: brand.name, response_format: "json" } })) as ToolResult;
    assert.ok(!g.isError, `get_brand failed: ${textOf(g)}`);
    const gd = g.structuredContent as { name: string; sections: Array<{ index: number; heading: string }> };
    assert.equal(gd.name, brand.name);
    assert.ok(textOf(g).length <= 25_000, "get_brand must respect the character limit");
    if (gd.sections.length) {
      const sec = (await client.callTool({ name: "inana_get_brand", arguments: { brand: brand.id, section: String(gd.sections[0].index) } })) as ToolResult;
      assert.ok(!sec.isError, `get_brand section failed: ${textOf(sec)}`);
    }

    const products = (await client.callTool({ name: "inana_list_products", arguments: { brand: brand.id, response_format: "json" } })) as ToolResult;
    assert.ok(!products.isError, `list_products failed: ${textOf(products)}`);
    const productList = (products.structuredContent as { products: Array<{ id: string; name: string; angleCount: number; researchStatus: string }> }).products;
    console.error(`products: ${productList.map((p) => `${p.name} (${p.angleCount} angles, ${p.researchStatus})`).join(", ") || "none"}`);

    const product = productList.find((p) => p.angleCount > 0) ?? productList[0];
    if (product) {
      const p = (await client.callTool({ name: "inana_get_product", arguments: { product_id: product.id } })) as ToolResult;
      assert.ok(!p.isError, `get_product failed: ${textOf(p)}`);
      assert.ok(textOf(p).length <= 25_000);

      const research = (await client.callTool({ name: "inana_get_product_research", arguments: { product_id: product.id, limit: 5000, response_format: "json" } })) as ToolResult;
      assert.ok(!research.isError, `get_product_research failed: ${textOf(research)}`);
      const rd = research.structuredContent as { total?: number; has_more?: boolean; next_offset?: number } | undefined;
      if (rd?.has_more) {
        const page2 = (await client.callTool({ name: "inana_get_product_research", arguments: { product_id: product.id, offset: rd.next_offset, limit: 5000, response_format: "json" } })) as ToolResult;
        assert.ok(!page2.isError, "second research page failed");
        assert.equal((page2.structuredContent as { offset: number }).offset, rd.next_offset);
      }

      const angles = (await client.callTool({ name: "inana_list_angles", arguments: { product_id: product.id, response_format: "json" } })) as ToolResult;
      assert.ok(!angles.isError, `list_angles failed: ${textOf(angles)}`);
      const angleList = (angles.structuredContent as { angles: Array<{ id: string | null; number: number; name: string }> }).angles;
      if (angleList.length) {
        const a = (await client.callTool({ name: "inana_get_angle", arguments: { product_id: product.id, angle: String(angleList[0].number) } })) as ToolResult;
        assert.ok(!a.isError, `get_angle failed: ${textOf(a)}`);
        assert.ok(textOf(a).length <= 25_000, "get_angle must respect the character limit");
        const byId = (await client.callTool({ name: "inana_get_angle", arguments: { product_id: product.id, angle: angleList[0].id, include: ["block"], response_format: "json" } })) as ToolResult;
        assert.ok(!byId.isError, `get_angle by id failed: ${textOf(byId)}`);
        assert.equal((byId.structuredContent as { name: string }).name, angleList[0].name);
      }
    }

    for (const name of ["inana_list_competitors", "inana_get_keywords", "inana_list_assets"]) {
      const r = (await client.callTool({ name, arguments: { brand: brand.id } })) as ToolResult;
      assert.ok(!r.isError, `${name} failed: ${textOf(r)}`);
    }

    const search = (await client.callTool({ name: "inana_search", arguments: { brand: brand.id, query: brand.name.split(" ")[0], limit: 5 } })) as ToolResult;
    assert.ok(!search.isError, `search failed: ${textOf(search)}`);
    console.error(`search "${brand.name.split(" ")[0]}": ${textOf(search).split("\n")[0]}`);

    // Access control: a product id that is not a UUID is rejected, a random UUID is "not visible".
    const nope = (await client.callTool({ name: "inana_get_product", arguments: { product_id: "00000000-0000-4000-8000-000000000000" } })) as ToolResult;
    assert.equal(nope.isError, true);

    const { resources } = await client.listResources();
    console.error(`resources listed: ${resources.length}`);
    const { prompts } = await client.listPrompts();
    assert.ok(prompts.some((p) => p.name === "inana_brand_briefing"), "briefing prompt missing");
  }

  await client.close();
  console.error("Inana MCP smoke test passed");
}

main().catch((err) => {
  console.error("Smoke test failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
