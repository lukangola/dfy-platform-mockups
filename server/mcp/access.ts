/**
 * Who may see what inside the MCP server. Every tool runs as the user behind
 * the API token (AuthContext) and goes through these helpers, which reuse the
 * platform's brand access rules (server/lib/brandAccess.ts). Errors thrown
 * here reach the model as tool errors, so each one says what to do next.
 */
import { and, asc, eq, inArray } from "drizzle-orm";
import type { AuthContext } from "../lib/auth.js";
import { canSeeBrand, visibleBrandIds } from "../lib/brandAccess.js";
import { db, schema } from "../lib/db.js";
import { randomUUID } from "node:crypto";
import type { StoredAngle } from "../lib/angle-artifacts.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

/** Brands on the caller's team that the caller may see, sorted by name. */
export async function visibleBrands(auth: AuthContext): Promise<schema.Brand[]> {
  const ids = await visibleBrandIds(auth.user.id, auth.role, auth.team.id);
  if (ids.size === 0) return [];
  return db
    .select()
    .from(schema.brands)
    .where(and(eq(schema.brands.teamId, auth.team.id), inArray(schema.brands.id, Array.from(ids))))
    .orderBy(asc(schema.brands.name));
}

/**
 * Resolve "brand" the way a person would type it: a brand id, the exact name
 * (any case), or a name fragment that matches exactly one visible brand.
 */
export async function resolveBrand(auth: AuthContext, ref: string): Promise<schema.Brand> {
  const brands = await visibleBrands(auth);
  const needle = ref.trim();
  if (!needle) throw new Error("brand is required: pass a brand id or name. Call inana_list_brands to see them.");
  if (brands.length === 0) {
    throw new Error("You have no access to any brand in Inana. Ask a team admin to grant you a workspace in Settings → Team.");
  }
  if (isUuid(needle)) {
    const byId = brands.find((b) => b.id === needle);
    if (byId) return byId;
    throw new Error(`No visible brand has id ${needle}. Call inana_list_brands for the brands you can see.`);
  }
  const lower = needle.toLowerCase();
  const exact = brands.filter((b) => b.name.toLowerCase() === lower);
  if (exact.length === 1) return exact[0];
  const partial = brands.filter((b) => b.name.toLowerCase().includes(lower));
  if (partial.length === 1) return partial[0];
  const names = brands.map((b) => `"${b.name}"`).join(", ");
  if (partial.length > 1) {
    throw new Error(`"${needle}" matches several brands (${partial.map((b) => `"${b.name}"`).join(", ")}). Use the full name or the id.`);
  }
  throw new Error(`No brand matches "${needle}". Visible brands: ${names}. Use inana_list_brands for their ids.`);
}

/** Load a product the caller may see (via its brand), or explain how to find a valid id. */
export async function loadProduct(auth: AuthContext, productId: string): Promise<{ product: schema.Product; brand: schema.Brand }> {
  if (!isUuid(productId)) throw new Error(`product_id must be a UUID; "${productId}" is not. Call inana_list_products for valid ids.`);
  const [product] = await db.select().from(schema.products).where(eq(schema.products.id, productId)).limit(1);
  const denied = new Error(`No product with id ${productId} is visible to you. Call inana_list_products for the brand first.`);
  if (!product) throw denied;
  const [brand] = await db.select().from(schema.brands).where(eq(schema.brands.id, product.brandId)).limit(1);
  if (!brand || brand.teamId !== auth.team.id) throw denied;
  if (!(await canSeeBrand(auth.user.id, auth.role, brand.id))) throw denied;
  return { product, brand };
}

export type ProductResearch = {
  markdown?: string;
  completedAt?: string;
  angles?: StoredAngle[];
  mechanism?: unknown[];
  mechanismStatus?: string;
  bundle?: unknown;
  [key: string]: unknown;
};

export function researchOf(product: schema.Product): ProductResearch {
  return (product.research ?? {}) as ProductResearch;
}

/**
 * A product's angles with stable ids. Products researched before angles carried
 * ids get them stamped and persisted here, the same lazy heal the web app does,
 * so angle ids stay valid across calls.
 */
export async function anglesWithIds(product: schema.Product): Promise<StoredAngle[]> {
  const research = researchOf(product);
  const raw = Array.isArray(research.angles) ? research.angles : [];
  let changed = false;
  const angles = raw.map((a) => {
    if (a && typeof a === "object" && !a.id) {
      changed = true;
      return { ...a, id: randomUUID() };
    }
    return a;
  });
  if (changed) {
    await db
      .update(schema.products)
      .set({ research: { ...research, angles } })
      .where(eq(schema.products.id, product.id));
  }
  return angles;
}

/** Pick one angle by id, 1-based number, or (unique, case-insensitive) name fragment. */
export function pickAngle(angles: StoredAngle[], ref: string): StoredAngle {
  const needle = ref.trim();
  const byId = angles.find((a) => a.id === needle);
  if (byId) return byId;
  if (/^\d+$/.test(needle)) {
    const n = Number(needle);
    if (n >= 1 && n <= angles.length) return angles[n - 1];
    throw new Error(`This product has ${angles.length} angle(s); there is no angle number ${n}. Call inana_list_angles.`);
  }
  const lower = needle.toLowerCase();
  const exact = angles.filter((a) => a.name.toLowerCase() === lower);
  if (exact.length === 1) return exact[0];
  const partial = angles.filter((a) => a.name.toLowerCase().includes(lower));
  if (partial.length === 1) return partial[0];
  const names = angles.map((a, i) => `${i + 1}. ${a.name}`).join("; ");
  throw new Error(
    partial.length > 1
      ? `"${needle}" matches several angles. Angles: ${names}. Use the number or the id.`
      : `No angle matches "${needle}". Angles: ${names || "none yet (research not complete)"}.`,
  );
}
