/**
 * DESIGN: Studio Control Room — Products Repository
 * Grid of product cards fetched from /api/products with async research status.
 */
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "wouter";
import { motion, AnimatePresence } from "framer-motion";
import {
  Plus, Search, Package, ExternalLink, Clock, CheckCircle2,
  Loader2, Link2, X, ArrowRight, Filter, AlertTriangle,
} from "lucide-react";
import {
  createProduct, listProducts,
  type Product,
} from "@/lib/api";
import { useBrand } from "@/contexts/BrandContext";
import {
  ImageUploadSlot,
  emptyImageSlot,
  handleImageFile,
  type ImageSlot,
} from "@/components/ImageUploadSlot";

type Status = Product["researchStatus"];

function ResearchStatusBadge({ status }: { status: Status }) {
  const config: Record<Status, { label: string; color: string; icon: React.ElementType }> = {
    pending: { label: "Pending", color: "text-foreground/40 bg-foreground/[0.04] border-foreground/[0.08]", icon: Clock },
    researching: { label: "Researching...", color: "text-warning bg-warning/10 border-warning/25", icon: Loader2 },
    complete: { label: "Complete", color: "text-ok bg-ok/10 border-ok/25", icon: CheckCircle2 },
    failed: { label: "Failed", color: "text-destructive bg-destructive/10 border-destructive/25", icon: AlertTriangle },
  };
  const { label, color, icon: Icon } = config[status];
  return (
    <span className={`inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider px-2 py-1 rounded border ${color}`}>
      <Icon size={10} className={status === "researching" ? "animate-spin" : ""} />
      {label}
    </span>
  );
}

function formatDate(iso: string) {
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

export default function ProductsPage() {
  const { activeBrandId } = useBrand();
  const [showAddForm, setShowAddForm] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Add-form state — input is either a product URL or a pasted fact sheet
  // (the same toggle pattern as CreateBrandDialog). Front + back product
  // shots are optional; they upload to fal.storage as the user picks
  // each file, and the resulting public URLs are submitted alongside
  // the URL/fact-sheet payload. Category dropped — the brand-extract +
  // product-research pipelines derive category automatically.
  const [formMode, setFormMode] = useState<"url" | "factSheet">("url");
  const [formUrl, setFormUrl] = useState("");
  const [formFactSheet, setFormFactSheet] = useState("");
  const [formName, setFormName] = useState("");
  const [front, setFront] = useState<ImageSlot>(emptyImageSlot());
  const [back, setBack] = useState<ImageSlot>(emptyImageSlot());
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  async function refresh() {
    if (!activeBrandId) return;
    try {
      const { products } = await listProducts(activeBrandId);
      setProducts(products);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!activeBrandId) return;
    setLoading(true);
    setProducts([]);
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBrandId]);

  // Poll while any product is researching (so the badge flips to Complete live)
  useEffect(() => {
    const anyRunning = products.some((p) => p.researchStatus === "pending" || p.researchStatus === "researching");
    if (!anyRunning) return;
    const id = setInterval(refresh, 5000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [products]);

  // Whether the user has provided one of the two valid product sources.
  // Images are optional, so they don't gate submission.
  const hasProductSource =
    formMode === "url" ? !!formUrl.trim() : !!formFactSheet.trim();
  const imagesUploading = front.uploading || back.uploading;
  const canSubmit = !submitting && !imagesUploading && hasProductSource && !!activeBrandId;

  function resetAddForm() {
    setFormMode("url");
    setFormUrl("");
    setFormFactSheet("");
    setFormName("");
    setFront(emptyImageSlot());
    setBack(emptyImageSlot());
    setSubmitError(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      await createProduct({
        brandId: activeBrandId!,
        // Exactly one of productUrl / factSheet is sent — the server
        // requires one of the two and rejects requests with neither.
        productUrl: formMode === "url" ? formUrl.trim() : undefined,
        factSheet: formMode === "factSheet" ? formFactSheet.trim() : undefined,
        // Optional user-supplied product name (overrides whatever the
        // page-scraper / fact-sheet parser would otherwise extract).
        name: formName.trim() || undefined,
        // Optional clean product shots, already uploaded to fal.storage
        // by the ImageUploadSlot helper. Only sent if the slot has a
        // successfully-uploaded URL.
        productImageUrl: front.uploadedUrl ?? undefined,
        productBackImageUrl: back.uploadedUrl ?? undefined,
      });
      resetAddForm();
      setShowAddForm(false);
      await refresh();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }

  const filteredProducts = products.filter((p) =>
    p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    p.category.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const completeCount = products.filter((p) => p.researchStatus === "complete").length;

  return (
    <div className="min-h-screen">
      {/* Header */}
      <div className="border-b border-foreground/[0.06] px-6 py-5" style={{ background: "var(--background)" }}>
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-lg font-medium text-foreground/90 flex items-center gap-2">
              <Package size={18} className="text-primary" />
              Product Repository
            </h1>
            <p className="text-[13px] text-foreground/30 mt-1">
              {products.length} products · {completeCount} researched
            </p>
          </div>
          <button
            onClick={() => setShowAddForm(true)}
            className="flex items-center gap-2 px-4 py-2.5 rounded-full text-xs font-medium transition-all"
            style={{
              background: "linear-gradient(135deg, var(--primary) 0%, var(--primary) 100%)",
              color: "var(--background)",
              boxShadow: "none",
            }}
          >
            <Plus size={14} />
            Add Product
          </button>
        </div>

        {/* Search Bar */}
        <div className="mt-4 flex items-center gap-3">
          <div className="flex-1 flex items-center gap-2 bg-foreground/[0.03] border border-foreground/[0.08] rounded-lg px-3 py-2">
            <Search size={14} className="text-foreground/30" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search products..."
              className="bg-transparent text-sm text-foreground/80 placeholder:text-foreground/20 outline-none flex-1 text-xs"
            />
          </div>
          <button className="flex items-center gap-2 px-3 py-2 rounded-full text-xs text-foreground/40 border border-foreground/[0.08] hover:bg-foreground/[0.03] transition-all">
            <Filter size={12} />
            Filter
          </button>
        </div>
      </div>

      {/* Products Grid */}
      <div className="p-6">
        {loadError && (
          <div className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-[13px] text-destructive">
            Failed to load products: {loadError}
          </div>
        )}

        {loading && products.length === 0 ? (
          <div className="flex items-center justify-center py-20">
            <Loader2 size={24} className="text-foreground/20 animate-spin" />
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {filteredProducts.map((product, i) => (
              <motion.div
                key={product.id}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: Math.min(i * 0.03, 0.3) }}
              >
                <Link href={`/workspace/products/${product.id}`}>
                  <div
                    className="rounded-xl border border-foreground/[0.06] overflow-hidden hover:border-foreground/[0.12] transition-all group cursor-pointer"
                    style={{ background: "var(--card)" }}
                  >
                    {/* Product Images */}
                    <div className="flex h-44">
                      <div className="w-1/2 border-r border-foreground/[0.06] bg-foreground/[0.02] flex items-center justify-center p-4">
                        {product.productImageUrl ? (
                          <img
                            src={product.productImageUrl}
                            alt={product.name}
                            className="max-h-full max-w-full object-contain group-hover:scale-105 transition-transform duration-300"
                          />
                        ) : (
                          <Package size={32} className="text-foreground/10" />
                        )}
                      </div>
                      <div className="w-1/2 overflow-hidden bg-foreground/[0.01] flex items-center justify-center">
                        {product.contentImageUrl ? (
                          <img
                            src={product.contentImageUrl}
                            alt={`${product.name} content`}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                        ) : (
                          <div className="text-xs text-foreground/20">No content image</div>
                        )}
                      </div>
                    </div>

                    {/* Product Info */}
                    <div className="p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex-1 min-w-0">
                          <h3 className="text-sm font-medium text-foreground/90 group-hover:text-primary transition-colors truncate">
                            {product.name}
                          </h3>
                          <div className="text-xs text-foreground/30 mt-1 flex items-center gap-2">
                            <span className="px-1.5 py-0.5 rounded bg-foreground/[0.04] border border-foreground/[0.06]">{product.category}</span>
                            <span>Added {formatDate(product.createdAt)}</span>
                          </div>
                        </div>
                        <ArrowRight size={14} className="text-foreground/20 group-hover:text-primary transition-colors mt-1 shrink-0" />
                      </div>

                      <div className="mt-3 flex items-center justify-between">
                        <ResearchStatusBadge status={product.researchStatus} />
                        <span
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            if (product.productUrl) window.open(product.productUrl, "_blank");
                          }}
                          className={`text-xs transition-colors flex items-center gap-1 ${
                            product.productUrl
                              ? "text-foreground/20 hover:text-primary cursor-pointer"
                              : "text-foreground/10 cursor-default"
                          }`}
                        >
                          <ExternalLink size={10} />
                          Link
                        </span>
                      </div>
                    </div>
                  </div>
                </Link>
              </motion.div>
            ))}

            {/* Add Product Card */}
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
              <button
                onClick={() => setShowAddForm(true)}
                className="w-full h-full min-h-[280px] rounded-xl border-2 border-dashed border-foreground/[0.08] hover:border-primary/30 transition-all flex flex-col items-center justify-center gap-3 group cursor-pointer"
                style={{ background: "transparent" }}
              >
                <div className="w-12 h-12 rounded-xl bg-foreground/[0.03] border border-foreground/[0.06] flex items-center justify-center group-hover:bg-primary/10 group-hover:border-primary/30 transition-all">
                  <Plus size={20} className="text-foreground/20 group-hover:text-primary transition-colors" />
                </div>
                <span className="text-[13px] text-foreground/30 group-hover:text-primary transition-colors">Add New Product</span>
              </button>
            </motion.div>
          </div>
        )}
      </div>

      {/* Add Product Modal — portaled to <body> so the fixed overlay escapes
          any ancestor stacking context (e.g. transformed page wrappers) and
          reliably covers the whole viewport instead of being painted over by
          sibling content. */}
      {createPortal(
        <AnimatePresence>
        {showAddForm && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            // z-[60] sits above the BrandSwitcher dropdown + sidebar
            // tooltips (both z-50) so the modal can't get visually
            // sandwiched under sibling chrome.
            className="fixed inset-0 z-[60] flex items-center justify-center p-4"
            style={{ background: "rgba(0,0,0,0.78)", backdropFilter: "blur(8px)" }}
            onClick={() => { if (!submitting) { resetAddForm(); setShowAddForm(false); } }}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="w-full max-w-lg rounded-xl border border-foreground/[0.08] overflow-hidden"
              style={{ background: "var(--card)" }}
              onClick={(e) => e.stopPropagation()}
            >
              <form onSubmit={handleSubmit}>
                {/* Modal Header */}
                <div className="flex items-center justify-between px-5 py-4 border-b border-foreground/[0.06]">
                  <div>
                    <h2 className="text-sm font-medium text-foreground/90">Add New Product</h2>
                    <p className="text-xs text-foreground/30 mt-0.5">Strategic research starts automatically (2–4 min)</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => { resetAddForm(); setShowAddForm(false); }}
                    disabled={submitting}
                    className="w-7 h-7 rounded-full bg-foreground/[0.04] flex items-center justify-center text-foreground/30 hover:text-foreground/60 hover:bg-foreground/[0.08] transition-all disabled:opacity-50"
                  >
                    <X size={14} />
                  </button>
                </div>

                {/* Modal Body */}
                <div className="p-5 space-y-4">
                  {/* Source toggle — Product URL vs. Fact Sheet ──────── */}
                  <div className="space-y-2">
                    <span className="text-[10px] font-mono text-foreground/40 uppercase tracking-widest block">
                      Product source *
                    </span>
                    <div className="inline-flex rounded-lg border border-foreground/[0.08] p-0.5 bg-background">
                      <button
                        type="button"
                        onClick={() => setFormMode("url")}
                        className={`px-3 py-1.5 rounded-full text-xs transition ${
                          formMode === "url"
                            ? "bg-primary/15 text-primary"
                            : "text-foreground/40 hover:text-foreground/70"
                        }`}
                      >
                        Product URL
                      </button>
                      <button
                        type="button"
                        onClick={() => setFormMode("factSheet")}
                        className={`px-3 py-1.5 rounded-full text-xs transition ${
                          formMode === "factSheet"
                            ? "bg-primary/15 text-primary"
                            : "text-foreground/40 hover:text-foreground/70"
                        }`}
                      >
                        Fact sheet
                      </button>
                    </div>

                    {formMode === "url" ? (
                      <div className="flex items-center gap-2 bg-foreground/[0.03] border border-foreground/[0.08] rounded-lg px-3 py-2.5 focus-within:border-primary/40 transition-colors">
                        <Link2 size={14} className="text-foreground/30" />
                        <input
                          type="url"
                          autoFocus
                          value={formUrl}
                          onChange={(e) => setFormUrl(e.target.value)}
                          placeholder="https://your-store.com/product"
                          className="bg-transparent text-sm text-foreground/80 placeholder:text-foreground/20 outline-none flex-1 text-xs"
                        />
                      </div>
                    ) : (
                      <textarea
                        autoFocus
                        value={formFactSheet}
                        onChange={(e) => setFormFactSheet(e.target.value)}
                        placeholder={"Paste product details here:\n• Name, category\n• Ingredients / contents\n• Claims, benefits, mechanism\n• Target customer, pricing"}
                        rows={7}
                        className="w-full bg-foreground/[0.03] border border-foreground/[0.08] rounded-lg px-3 py-2.5 text-xs text-foreground/85 placeholder:text-foreground/25 outline-none leading-relaxed resize-y focus:border-primary/40 transition-colors"
                      />
                    )}
                  </div>

                  {/* Optional product name */}
                  <div>
                    <label className="text-[10px] font-mono text-foreground/40 uppercase tracking-widest block mb-2">
                      Product name <span className="text-foreground/20 normal-case">(optional — auto-detected otherwise)</span>
                    </label>
                    <div className="flex items-center gap-2 bg-foreground/[0.03] border border-foreground/[0.08] rounded-lg px-3 py-2.5 focus-within:border-primary/40 transition-colors">
                      <input
                        type="text"
                        value={formName}
                        onChange={(e) => setFormName(e.target.value)}
                        placeholder="e.g. Golden Radiance Serum"
                        className="bg-transparent text-sm text-foreground/80 placeholder:text-foreground/20 outline-none flex-1 text-xs"
                      />
                    </div>
                  </div>

                  {/* Optional product shots — front + back ─────────── */}
                  <div className="space-y-2">
                    <div className="flex items-baseline justify-between">
                      <span className="text-[10px] font-mono text-foreground/40 uppercase tracking-widest">
                        Clean product shots <span className="text-foreground/20 normal-case">(optional)</span>
                      </span>
                      <span className="text-xs text-foreground/30 normal-case">
                        Upload front only, or front + back
                      </span>
                    </div>
                    <p className="text-xs text-foreground/30 leading-relaxed">
                      Plain background, clean shots — these become the canonical references for every
                      downstream image / video generator. Skip if you'd rather have the research
                      pipeline scrape them from the URL.
                    </p>
                    <div className="grid grid-cols-2 gap-3 pt-1">
                      <ImageUploadSlot
                        label="Front"
                        slot={front}
                        onChange={(file) => void handleImageFile(file, setFront)}
                        onClear={() => setFront(emptyImageSlot())}
                      />
                      <ImageUploadSlot
                        label="Back"
                        slot={back}
                        onChange={(file) => void handleImageFile(file, setBack)}
                        onClear={() => setBack(emptyImageSlot())}
                        disabled={!front.dataUrl}
                        disabledHint="Add front first"
                      />
                    </div>
                  </div>

                  <div className="text-xs text-foreground/30 leading-relaxed border border-foreground/[0.06] rounded-lg p-3 bg-foreground/[0.02]">
                    Strategic diagnosis + 5 elaborated angles run automatically in the background after submit (~2–4 min).
                  </div>

                  {submitError && (
                    <div className="text-xs text-destructive border border-destructive/30 bg-destructive/10 rounded-lg px-3 py-2">
                      {submitError}
                    </div>
                  )}
                </div>

                {/* Modal Footer */}
                <div className="px-5 py-4 border-t border-foreground/[0.06] flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => { resetAddForm(); setShowAddForm(false); }}
                    disabled={submitting}
                    className="px-4 py-2 rounded-full text-xs text-foreground/40 border border-foreground/[0.08] hover:bg-foreground/[0.03] transition-all disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={!canSubmit}
                    title={
                      imagesUploading ? "Wait for image upload to finish" :
                      !hasProductSource ? (formMode === "url" ? "Paste a product URL" : "Paste a fact sheet") :
                      undefined
                    }
                    className="px-4 py-2 rounded-full text-xs font-medium transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                    style={{
                      background: "linear-gradient(135deg, var(--primary) 0%, var(--primary) 100%)",
                      color: "var(--background)",
                    }}
                  >
                    {submitting ? <><Loader2 size={12} className="animate-spin" /> Adding...</> : <>Add Product</>}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
        </AnimatePresence>,
        document.body
      )}
    </div>
  );
}
