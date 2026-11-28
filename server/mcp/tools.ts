/**
 * The Inana MCP tools. Everything a Claude conversation can ask about a brand:
 * guidelines, products and their research, strategic angles and their test
 * messages, competitors, keywords, saved assets, and a search across all of it.
 * Every tool is read-only.
 *
 * Every tool runs as the user behind the API token; see access.ts.
 */
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import type { StoredAngle } from "../lib/angle-artifacts.js";
import type { AuthContext } from "../lib/auth.js";
import { parseBrandGuidelines } from "../lib/brandGuidelinesParse.js";
import { db, schema } from "../lib/db.js";
import { anglesWithIds, loadProduct, pickAngle, researchOf, resolveBrand, visibleBrands } from "./access.js";
import {
  bullets,
  CHARACTER_LIMIT,
  findSection,
  fitPage,
  fmtDate,
  makeSnippet,
  matchScore,
  paginate,
  searchTerms,
  sectionRef,
  splitSections,
  textPage,
  type ResponseFormat,
} from "./format.js";

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

const responseFormat = z
  .enum(["markdown", "json"])
  .default("markdown")
  .describe("'markdown' for readable text (default), 'json' for structured data");

const brandArg = z.string().min(1).max(200).describe("Brand id or brand name as shown by inana_list_brands (a unique name fragment works too)");
const productIdArg = z.string().min(1).describe("Product id (UUID) from inana_list_products");

/** Return the data as JSON (text + structuredContent) or as the given markdown. */
function respond(format: ResponseFormat, data: Record<string, unknown>, markdown: () => string): CallToolResult {
  if (format === "json") {
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }], structuredContent: data };
  }
  return { content: [{ type: "text", text: markdown() }] };
}

function text(value: string): CallToolResult {
  return { content: [{ type: "text", text: value }] };
}

function artifactStatus(angle: StoredAngle, kind: "messages" | "adCopy" | "statements"): string {
  const a = angle.artifacts?.[kind];
  if (!a) return "not generated";
  if (a.status === "complete" && a.content) return "ready";
  return a.status ?? "not generated";
}

function summarizeAngle(angle: StoredAngle, number: number) {
  return {
    number,
    id: angle.id ?? null,
    name: angle.name,
    summary: angle.block.replace(/\s+/g, " ").trim().slice(0, 400),
    messages: artifactStatus(angle, "messages"),
    adCopy: artifactStatus(angle, "adCopy"),
    statements: artifactStatus(angle, "statements"),
  };
}

export function registerInanaTools(server: McpServer, auth: AuthContext): void {
  // ── Brands ────────────────────────────────────────────────────────

  server.registerTool(
    "inana_list_brands",
    {
      title: "List brands",
      description:
        "List the Inana brands (client workspaces) you can see, with id, website, niche and product count. Call this first: every other tool takes a brand id or name from here.",
      inputSchema: z.strictObject({ response_format: responseFormat }),
      annotations: READ_ONLY,
    },
    async ({ response_format }) => {
      const brands = await visibleBrands(auth);
      const counts = brands.length
        ? await db
            .select({ brandId: schema.products.brandId, n: sql<number>`count(*)::int` })
            .from(schema.products)
            .where(inArray(schema.products.brandId, brands.map((b) => b.id)))
            .groupBy(schema.products.brandId)
        : [];
      const countBy = new Map(counts.map((c) => [c.brandId, Number(c.n)]));
      const items = brands.map((b) => ({
        id: b.id,
        name: b.name,
        website: b.brandUrl,
        niche: b.nicheType,
        isDfyClient: b.isDfyClient,
        guidelinesStatus: b.guidelinesMarkdown?.trim() ? "ready" : b.researchStatus,
        productCount: countBy.get(b.id) ?? 0,
        createdAt: b.createdAt.toISOString(),
      }));
      return respond(response_format, { brands: items, total: items.length }, () => {
        if (!items.length) return "You have no access to any brand. Ask a team admin to grant you a workspace in Settings → Team.";
        const lines = [`# Brands (${items.length})`, ""];
        for (const b of items) {
          lines.push(
            `- **${b.name}** (id ${b.id})${b.website ? ` · ${b.website}` : ""}${b.niche ? ` · niche: ${b.niche}` : ""} · ${b.productCount} product(s) · guidelines ${b.guidelinesStatus}${b.isDfyClient ? " · DFY client" : ""}`,
          );
        }
        return lines.join("\n");
      });
    },
  );

  server.registerTool(
    "inana_get_brand",
    {
      title: "Get brand guidelines",
      description: `Read a brand's identity: website, niche, and the brand guidelines document (overview, logo, colors, typography, imagery, voice & tone, applications, do's & don'ts, design system).

Without 'section' you get the whole document when it fits, otherwise the section list plus the first sections, and a note on how to fetch the rest. Pass section="6" or section="voice" to read one section.
Use this before writing anything in the brand's voice.`,
      inputSchema: z.strictObject({
        brand: brandArg,
        section: z.string().min(1).max(100).optional().describe("One section by number ('3') or heading fragment ('color', 'voice'). Omit for the whole document."),
        response_format: responseFormat,
      }),
      annotations: READ_ONLY,
    },
    async ({ brand: ref, section, response_format }) => {
      const brand = await resolveBrand(auth, ref);
      const md = brand.guidelinesMarkdown?.trim() ?? "";
      const sections = md ? splitSections(md) : [];
      const parsed = md ? parseBrandGuidelines(md) : null;
      const head = {
        id: brand.id,
        name: brand.name,
        website: brand.brandUrl,
        logoUrl: brand.logoUrl ?? parsed?.logoUrl ?? null,
        niche: brand.nicheType,
        guidelinesStatus: md ? "ready" : brand.researchStatus,
        guidelinesError: md ? null : brand.researchError,
        colors: parsed?.colors ?? [],
        fonts: parsed?.fonts ?? [],
        sections: sections.map((s) => ({ index: s.index, heading: s.heading })),
      };
      const headMd = () =>
        [
          `# ${brand.name}`,
          bullets([
            ["Website", brand.brandUrl],
            ["Niche", brand.nicheType],
            ["Colors", head.colors.map((c) => `${c.name} ${c.hex}`)],
            ["Fonts", head.fonts.map((f) => `${f.name} (${f.role})`)],
          ]),
        ].join("\n");

      if (!md) {
        const why = brand.researchStatus === "researching" ? "They are being generated right now; try again in a minute." : "Nobody has generated or written them yet in Inana.";
        return respond(response_format, { ...head, guidelines: null }, () => `${headMd()}\n\nNo brand guidelines exist for this brand yet. ${why}`);
      }

      if (section) {
        const hit = findSection(sections, section);
        if (!hit) {
          const list = sections.map((s) => `- ${s.heading} (section="${sectionRef(s)}")`).join("\n");
          throw new Error(`No single section matches "${section}". Sections:\n${list}\nPass the number or a unique heading fragment.`);
        }
        return respond(response_format, { ...head, section: { index: hit.index, heading: hit.heading, markdown: hit.content } }, () => `# ${brand.name}: ${hit.heading}\n\n${hit.content}`);
      }

      // Whole document when it fits; otherwise the sections that fit plus pointers to the rest.
      const render = (included: typeof sections) => {
        const left = sections.filter((s) => !included.includes(s));
        const data = {
          ...head,
          guidelines: included.map((s) => s.content).join("\n\n"),
          includedSections: included.map((s) => s.index),
          omittedSections: left.map((s) => ({ index: s.index, heading: s.heading })),
        };
        const mdOut = [
          headMd(),
          "",
          `Sections: ${sections.map((s) => s.heading).join(" · ")}`,
          "",
          ...included.map((s) => s.content),
        ];
        if (left.length) {
          mdOut.push("", `Omitted for length: ${left.map((s) => `${s.heading} (section="${sectionRef(s)}")`).join("; ")}. Read each with inana_get_brand(brand, section).`);
        }
        return { data, text: response_format === "json" ? JSON.stringify(data, null, 2) : mdOut.join("\n") };
      };
      let included = sections;
      let out = render(included);
      while (included.length > 1 && out.text.length > CHARACTER_LIMIT) {
        included = included.slice(0, included.length - 1);
        out = render(included);
      }
      return respond(response_format, out.data, () => out.text);
    },
  );

  // ── Products ──────────────────────────────────────────────────────

  server.registerTool(
    "inana_list_products",
    {
      title: "List products",
      description: "List a brand's products with id, category, research status and how many strategic angles exist. Use the ids with inana_get_product, inana_get_product_research and inana_list_angles.",
      inputSchema: z.strictObject({ brand: brandArg, response_format: responseFormat }),
      annotations: READ_ONLY,
    },
    async ({ brand: ref, response_format }) => {
      const brand = await resolveBrand(auth, ref);
      const rows = await db.select().from(schema.products).where(eq(schema.products.brandId, brand.id)).orderBy(asc(schema.products.createdAt));
      const items = rows.map((p) => {
        const r = researchOf(p);
        return {
          id: p.id,
          name: p.name,
          category: p.category,
          url: p.productUrl,
          researchStatus: p.researchStatus,
          researchCompletedAt: r.completedAt ?? null,
          angleCount: Array.isArray(r.angles) ? r.angles.length : 0,
          hasFactSheet: Boolean(p.factSheet?.trim()),
          hasMechanism: Array.isArray(r.mechanism) && r.mechanism.length > 0,
          hasProductImage: Boolean(p.productImageUrl),
        };
      });
      return respond(response_format, { brand: { id: brand.id, name: brand.name }, products: items, total: items.length }, () => {
        if (!items.length) return `${brand.name} has no products in Inana yet.`;
        const lines = [`# ${brand.name}: products (${items.length})`, ""];
        for (const p of items) {
          lines.push(`- **${p.name}** (id ${p.id}) · ${p.category} · research ${p.researchStatus} · ${p.angleCount} angle(s)${p.hasMechanism ? " · mechanism extracted" : ""}${p.url ? ` · ${p.url}` : ""}`);
        }
        return lines.join("\n");
      });
    },
  );

  server.registerTool(
    "inana_get_product",
    {
      title: "Get product",
      description: "Read one product's facts: URL, fact sheet, images, research status, the list of its angles, and the extracted physical mechanism (how the product looks, opens and dispenses). For the full research report use inana_get_product_research.",
      inputSchema: z.strictObject({ product_id: productIdArg, response_format: responseFormat }),
      annotations: READ_ONLY,
    },
    async ({ product_id, response_format }) => {
      const { product, brand } = await loadProduct(auth, product_id);
      const r = researchOf(product);
      const angles = await anglesWithIds(product);
      const data = {
        id: product.id,
        brand: { id: brand.id, name: brand.name },
        name: product.name,
        category: product.category,
        url: product.productUrl,
        images: { front: product.productImageUrl, back: product.productBackImageUrl, content: product.contentImageUrl },
        researchStatus: product.researchStatus,
        researchError: product.researchError,
        researchCompletedAt: r.completedAt ?? null,
        factSheet: product.factSheet ?? null,
        angles: angles.map((a, i) => ({ number: i + 1, id: a.id ?? null, name: a.name })),
        mechanism: Array.isArray(r.mechanism) ? r.mechanism : [],
        bundle: r.bundle ?? null,
        createdAt: product.createdAt.toISOString(),
      };
      return respond(response_format, data, () => {
        const lines = [
          `# ${product.name} (${brand.name})`,
          bullets([
            ["Id", product.id],
            ["Category", product.category],
            ["URL", product.productUrl],
            ["Research", `${product.researchStatus}${r.completedAt ? `, completed ${fmtDate(r.completedAt)}` : ""}`],
            ["Front image", product.productImageUrl],
            ["Back image", product.productBackImageUrl],
          ]),
          "",
          "## Angles",
          angles.length ? angles.map((a, i) => `${i + 1}. ${a.name} (id ${a.id})`).join("\n") : "None yet.",
          "",
          "## Fact sheet",
          product.factSheet?.trim() || "No fact sheet.",
        ];
        if (Array.isArray(r.mechanism) && r.mechanism.length) {
          lines.push("", "## Physical mechanism", "```json", JSON.stringify(r.mechanism, null, 2), "```");
        }
        let out = lines.join("\n");
        if (out.length > CHARACTER_LIMIT) out = out.slice(0, CHARACTER_LIMIT - 120) + "\n\n[Fact sheet truncated. Use inana_search within this brand for a specific fact.]";
        return out;
      });
    },
  );

  server.registerTool(
    "inana_get_product_research",
    {
      title: "Get product research report",
      description: `Read a product's strategic research report (markdown): the market and customer diagnosis followed by the five strategic angles. Reports are long, so this pages by characters: start at offset=0 and follow next_offset until has_more is false. Product facts (ingredients, doses, claims, prices) come from here, never from memory.`,
      inputSchema: z.strictObject({
        product_id: productIdArg,
        offset: z.number().int().min(0).default(0).describe("Character offset to start from (use next_offset from the previous page)"),
        limit: z.number().int().min(1000).max(24_000).default(20_000).describe("Characters per page"),
        response_format: responseFormat,
      }),
      annotations: READ_ONLY,
    },
    async ({ product_id, offset, limit, response_format }) => {
      const { product, brand } = await loadProduct(auth, product_id);
      const r = researchOf(product);
      const md = r.markdown?.trim() ?? "";
      if (!md) {
        const why =
          product.researchStatus === "researching"
            ? "Research is running right now; check again in a few minutes."
            : product.researchStatus === "failed"
              ? `The last research run failed${product.researchError ? `: ${product.researchError}` : ""}. Someone needs to retry it in Inana.`
              : "Research has not been started for this product in Inana.";
        return text(`No research report exists for ${product.name} yet. ${why}`);
      }
      const page = textPage(md, offset, limit);
      const data = {
        productId: product.id,
        name: product.name,
        brand: brand.name,
        completedAt: r.completedAt ?? null,
        total: page.total,
        offset: page.offset,
        count: page.count,
        has_more: page.has_more,
        ...(page.has_more ? { next_offset: page.next_offset } : {}),
        markdown: page.text,
      };
      return respond(response_format, data, () => {
        const lines = [`# ${product.name}: research report (characters ${page.offset}–${page.offset + page.count} of ${page.total})`, "", page.text];
        if (page.has_more) lines.push("", `More: call again with offset=${page.next_offset}.`);
        return lines.join("\n");
      });
    },
  );

  // ── Angles ────────────────────────────────────────────────────────

  server.registerTool(
    "inana_list_angles",
    {
      title: "List strategic angles",
      description: "List a product's strategic angles with number, id, a short summary, and whether their ten test messages, primary ad copy and customer statements exist. Use inana_get_angle for the full angle and its artifacts.",
      inputSchema: z.strictObject({ product_id: productIdArg, response_format: responseFormat }),
      annotations: READ_ONLY,
    },
    async ({ product_id, response_format }) => {
      const { product, brand } = await loadProduct(auth, product_id);
      const angles = await anglesWithIds(product);
      const items = angles.map((a, i) => summarizeAngle(a, i + 1));
      return respond(response_format, { productId: product.id, product: product.name, brand: brand.name, angles: items, total: items.length }, () => {
        if (!items.length) return `${product.name} has no strategic angles yet (research ${product.researchStatus}).`;
        const lines = [`# ${product.name}: angles (${items.length})`, ""];
        for (const a of items) {
          lines.push(`## ${a.number}. ${a.name}`, `id ${a.id} · messages ${a.messages} · ad copy ${a.adCopy} · statements ${a.statements}`, "", a.summary, "");
        }
        return lines.join("\n");
      });
    },
  );

  const ANGLE_PARTS = ["block", "messages", "adCopy", "statements"] as const;

  server.registerTool(
    "inana_get_angle",
    {
      title: "Get angle with test messages and ad copy",
      description: `Read one strategic angle in full: the angle itself (block), its ten first-person test messages (messages), the complete primary ad (adCopy), and the web-mined customer resonance statements (statements). Pick parts with 'include' when you only need some; everything is returned by default when it fits.`,
      inputSchema: z.strictObject({
        product_id: productIdArg,
        angle: z.string().min(1).max(200).describe("Angle id, 1-based number, or a unique name fragment (see inana_list_angles)"),
        include: z.array(z.enum(ANGLE_PARTS)).min(1).default([...ANGLE_PARTS]).describe("Which parts to return"),
        response_format: responseFormat,
      }),
      annotations: READ_ONLY,
    },
    async ({ product_id, angle: ref, include, response_format }) => {
      const { product, brand } = await loadProduct(auth, product_id);
      const angles = await anglesWithIds(product);
      if (!angles.length) throw new Error(`${product.name} has no strategic angles yet (research ${product.researchStatus}).`);
      const angle = pickAngle(angles, ref);
      const number = angles.indexOf(angle) + 1;
      const part = (kind: "messages" | "adCopy" | "statements") => {
        const a = angle.artifacts?.[kind];
        return {
          status: artifactStatus(angle, kind),
          content: a?.status === "complete" && a.content ? a.content : null,
          generatedAt: a?.generatedAt ?? null,
          error: a?.error ?? null,
        };
      };
      const labels: Record<(typeof ANGLE_PARTS)[number], string> = {
        block: "Angle",
        messages: "Test messages",
        adCopy: "Primary ad copy",
        statements: "Customer statements",
      };
      const render = (parts: readonly (typeof ANGLE_PARTS)[number][]) => {
        const data: Record<string, unknown> = {
          productId: product.id,
          product: product.name,
          brand: brand.name,
          number,
          id: angle.id ?? null,
          name: angle.name,
          included: parts,
          omitted: include.filter((p) => !parts.includes(p)),
        };
        const lines = [`# ${product.name}: angle ${number}. ${angle.name}`, `id ${angle.id}`, ""];
        for (const p of parts) {
          if (p === "block") {
            data.block = angle.block;
            lines.push(`## ${labels.block}`, angle.block, "");
          } else {
            const v = part(p);
            data[p] = v;
            lines.push(`## ${labels[p]} (${v.status})`, v.content ?? (v.error ? `Not available: ${v.error}` : `Not generated yet. Generate it in Inana on the product page.`), "");
          }
        }
        const omitted = include.filter((p) => !parts.includes(p));
        if (omitted.length) lines.push(`Omitted for length: ${omitted.join(", ")}. Call again with include=[${omitted.map((o) => `"${o}"`).join(", ")}].`);
        return { data, text: response_format === "json" ? JSON.stringify(data, null, 2) : lines.join("\n") };
      };
      let parts = ANGLE_PARTS.filter((p) => include.includes(p));
      let out = render(parts);
      while (parts.length > 1 && out.text.length > CHARACTER_LIMIT) {
        parts = parts.slice(0, parts.length - 1);
        out = render(parts);
      }
      return respond(response_format, out.data, () => out.text);
    },
  );

  // ── Competitors, keywords, assets ─────────────────────────────────

  server.registerTool(
    "inana_list_competitors",
    {
      title: "List competitors",
      description: "List the brand's competitors tracked in the Ad Inspo Console: name, Facebook page, Instagram and TikTok handles, how they were found and why.",
      inputSchema: z.strictObject({
        brand: brandArg,
        include_archived: z.boolean().default(false).describe("Also return archived competitors"),
        response_format: responseFormat,
      }),
      annotations: READ_ONLY,
    },
    async ({ brand: ref, include_archived, response_format }) => {
      const brand = await resolveBrand(auth, ref);
      const where = include_archived ? eq(schema.competitors.brandId, brand.id) : and(eq(schema.competitors.brandId, brand.id), eq(schema.competitors.status, "active"));
      const rows = await db.select().from(schema.competitors).where(where).orderBy(asc(schema.competitors.name));
      const items = rows.map((c) => ({
        id: c.id,
        name: c.name,
        fbPageUrl: c.fbPageUrl,
        igHandle: c.igHandle,
        tiktokHandle: c.tiktokHandle,
        source: c.source,
        status: c.status,
        discoveryReason: c.discoveryReason,
        createdAt: c.createdAt.toISOString(),
      }));
      return respond(response_format, { brand: { id: brand.id, name: brand.name }, competitors: items, total: items.length }, () => {
        if (!items.length) return `No competitors are tracked for ${brand.name} yet. They are discovered in the Ad Inspo Console.`;
        const lines = [`# ${brand.name}: competitors (${items.length})`, ""];
        for (const c of items) {
          const handles = [c.igHandle && `IG @${c.igHandle.replace(/^@/, "")}`, c.tiktokHandle && `TikTok @${c.tiktokHandle.replace(/^@/, "")}`, c.fbPageUrl].filter(Boolean).join(" · ");
          lines.push(`- **${c.name}**${handles ? ` · ${handles}` : ""} · ${c.source}${c.status !== "active" ? ` · ${c.status}` : ""}${c.discoveryReason ? `\n  ${c.discoveryReason}` : ""}`);
        }
        return lines.join("\n");
      });
    },
  );

  server.registerTool(
    "inana_get_keywords",
    {
      title: "Get keywords and search terms",
      description: "Read the brand's keyword research: per strategic angle, 20 problem keywords, 20 desired-outcome keywords and 20 product/solution keywords, plus the operator-curated ad-library and organic search terms.",
      inputSchema: z.strictObject({ brand: brandArg, response_format: responseFormat }),
      annotations: READ_ONLY,
    },
    async ({ brand: ref, response_format }) => {
      const brand = await resolveBrand(auth, ref);
      const rows = await db.select().from(schema.brandKeywordSets).where(eq(schema.brandKeywordSets.brandId, brand.id)).orderBy(asc(schema.brandKeywordSets.createdAt));
      const strArr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
      const sets = rows.map((k) => ({
        angleId: k.angleId,
        angleName: k.angleName,
        productId: k.productId,
        status: k.status,
        problem: strArr(k.problemKeywords),
        outcome: strArr(k.outcomeKeywords),
        product: strArr(k.productKeywords),
      }));
      const terms = (brand.searchTerms ?? null) as { ad?: string[]; organic?: string[] } | null;
      const data = { brand: { id: brand.id, name: brand.name }, searchTerms: terms ? { ad: strArr(terms.ad), organic: strArr(terms.organic) } : null, keywordSets: sets };
      return respond(response_format, data, () => {
        const lines = [`# ${brand.name}: keywords`, ""];
        if (data.searchTerms) {
          lines.push("## Curated search terms", `- Ad library: ${data.searchTerms.ad.join(", ") || "—"}`, `- Organic: ${data.searchTerms.organic.join(", ") || "—"}`, "");
        }
        if (!sets.length) lines.push("No keyword sets extracted yet (they are generated per angle in the Ad Inspo Console).");
        for (const s of sets) {
          lines.push(`## ${s.angleName ?? s.angleId} (${s.status})`, `- Problem: ${s.problem.join(", ") || "—"}`, `- Desired outcome: ${s.outcome.join(", ") || "—"}`, `- Product / solution: ${s.product.join(", ") || "—"}`, "");
        }
        return lines.join("\n");
      });
    },
  );

  const ASSET_KINDS = ["image", "video", "document", "landing_page"] as const;

  server.registerTool(
    "inana_list_assets",
    {
      title: "List saved brand assets",
      description: "List the approved creative assets saved to the brand's asset library (images, videos, documents, landing pages) with their URLs, the app they came from and the product they belong to. Newest first.",
      inputSchema: z.strictObject({
        brand: brandArg,
        kind: z.enum(ASSET_KINDS).optional(),
        product_id: z.string().optional().describe("Only assets saved for this product"),
        limit: z.number().int().min(1).max(100).default(30),
        offset: z.number().int().min(0).default(0),
        response_format: responseFormat,
      }),
      annotations: READ_ONLY,
    },
    async ({ brand: ref, kind, product_id, limit, offset, response_format }) => {
      const brand = await resolveBrand(auth, ref);
      const conds = [eq(schema.brandAssets.brandId, brand.id)];
      if (kind) conds.push(eq(schema.brandAssets.kind, kind));
      if (product_id) conds.push(eq(schema.brandAssets.productId, product_id));
      const rows = await db.select().from(schema.brandAssets).where(and(...conds)).orderBy(desc(schema.brandAssets.createdAt));
      const all = rows.map((a) => ({
        id: a.id,
        kind: a.kind,
        title: a.title,
        url: a.url,
        thumbnailUrl: a.thumbnailUrl,
        sourceApp: a.sourceApp,
        productId: a.productId,
        createdAt: a.createdAt.toISOString(),
      }));
      if (!all.length) return text(`No saved assets for ${brand.name}${kind ? ` of kind ${kind}` : ""}${product_id ? " for that product" : ""}.`);
      const page = paginate(all, offset, limit);
      const out = fitPage(page, (p) => {
        const data = { brand: { id: brand.id, name: brand.name }, total: p.total, count: p.count, offset: p.offset, has_more: p.has_more, ...(p.has_more ? { next_offset: p.next_offset } : {}), assets: p.items };
        const lines = [`# ${brand.name}: saved assets (${p.offset + 1}–${p.offset + p.count} of ${p.total})`, ""];
        for (const a of p.items) lines.push(`- [${a.kind}] **${a.title}** · ${a.sourceApp} · ${fmtDate(a.createdAt)} · ${a.url}`);
        if (p.has_more) lines.push("", `More: call again with offset=${p.next_offset}.`);
        return { data, text: response_format === "json" ? JSON.stringify(data, null, 2) : lines.join("\n") };
      });
      return respond(response_format, out.data, () => out.text);
    },
  );

  // ── Search ────────────────────────────────────────────────────────

  server.registerTool(
    "inana_search",
    {
      title: "Search brand knowledge",
      description: `Search everything Inana knows about one brand: guideline sections, product fact sheets, research reports, angles and their messages and ad copy, and competitors. Returns ranked snippets with the ids and the tool to read the full source. Use it when you need a specific fact (an ingredient, a claim, a color) and don't know where it lives.`,
      inputSchema: z.strictObject({
        brand: brandArg,
        query: z.string().min(2).max(200).describe("Words to look for, e.g. 'magnesium dose' or 'approved hook'"),
        limit: z.number().int().min(1).max(50).default(15),
        response_format: responseFormat,
      }),
      annotations: READ_ONLY,
    },
    async ({ brand: ref, query, limit, response_format }) => {
      const brand = await resolveBrand(auth, ref);
      const terms = searchTerms(query);
      if (!terms.length) throw new Error("The query has no searchable words (each needs at least two letters or digits).");

      type Doc = { source: string; title: string; text: string; readWith: string; ids: Record<string, string | null> };
      const docs: Doc[] = [];
      for (const s of splitSections(brand.guidelinesMarkdown ?? "")) {
        docs.push({ source: "guidelines", title: s.heading, text: s.content, readWith: `inana_get_brand(brand="${brand.id}", section="${sectionRef(s)}")`, ids: { brandId: brand.id } });
      }
      const products = await db.select().from(schema.products).where(eq(schema.products.brandId, brand.id));
      for (const p of products) {
        const r = researchOf(p);
        if (p.factSheet?.trim()) docs.push({ source: "fact sheet", title: p.name, text: p.factSheet, readWith: `inana_get_product(product_id="${p.id}")`, ids: { productId: p.id } });
        for (const s of splitSections(r.markdown ?? "")) {
          docs.push({ source: "research", title: `${p.name}: ${s.heading}`, text: s.content, readWith: `inana_get_product_research(product_id="${p.id}")`, ids: { productId: p.id } });
        }
        const angles = Array.isArray(r.angles) ? r.angles : [];
        angles.forEach((a, i) => {
          const base = { ids: { productId: p.id, angleId: a.id ?? null } };
          docs.push({ source: "angle", title: `${p.name}: ${i + 1}. ${a.name}`, text: a.block, readWith: `inana_get_angle(product_id="${p.id}", angle="${a.id ?? i + 1}", include=["block"])`, ...base });
          for (const kind of ["messages", "adCopy", "statements"] as const) {
            const content = a.artifacts?.[kind]?.content;
            if (content) docs.push({ source: kind, title: `${p.name}: ${i + 1}. ${a.name}`, text: content, readWith: `inana_get_angle(product_id="${p.id}", angle="${a.id ?? i + 1}", include=["${kind}"])`, ...base });
          }
        });
      }
      const comps = await db.select().from(schema.competitors).where(eq(schema.competitors.brandId, brand.id));
      for (const c of comps) docs.push({ source: "competitor", title: c.name, text: [c.name, c.igHandle, c.tiktokHandle, c.discoveryReason].filter(Boolean).join(" · "), readWith: `inana_list_competitors(brand="${brand.id}")`, ids: { competitorId: c.id } });

      const ranked = docs
        .map((d) => ({ d, score: matchScore(d.text, terms) }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, limit)
        .map(({ d, score }) => ({ source: d.source, title: d.title, score, snippet: makeSnippet(d.text, terms), readWith: d.readWith, ...d.ids }));

      const data = { brand: { id: brand.id, name: brand.name }, query, terms, total: ranked.length, results: ranked };
      return respond(response_format, data, () => {
        if (!ranked.length) return `Nothing in ${brand.name}'s knowledge matches "${query}". Try fewer or different words.`;
        const lines = [`# ${brand.name}: search "${query}" (${ranked.length} result(s))`, ""];
        ranked.forEach((r, i) => lines.push(`${i + 1}. **${r.title}** · ${r.source}`, `   ${r.snippet}`, `   Read more: ${r.readWith}`, ""));
        return lines.join("\n");
      });
    },
  );
}
