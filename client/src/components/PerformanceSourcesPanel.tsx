/**
 * "Connect data sources" panel for the Performance dashboard.
 *
 * Managers paste the Shopify / Amazon / Meta / Google Ads credentials once; the server
 * stores them encrypted and only ever reports "set". Each source has a Test
 * button (credential check, no data written) and the panel shows sync
 * freshness per source. Switching "Data source" to Live swaps the dashboard
 * from the mock generator to the synced tables.
 *
 * Every connection is read-only: Shopify read_* scopes (the Test button lists
 * the scopes the token really has and flags write_* ones), Amazon SP-API Orders
 * role only, Meta ads_read only, Google Ads read queries only. No economics
 * inputs — margin comes from Shopify unit costs (Amazon SKUs matched to them).
 */
import { useEffect, useState } from "react";
import { CheckCircle2, AlertTriangle, ChevronDown, ChevronRight, Loader2, Plug, RefreshCw, Save, ShieldCheck } from "lucide-react";
import {
  savePerformanceConfig, startPerformanceSync, testPerformanceSource,
  type PerformanceAccountMap, type PerformanceConfig, type PerformanceConfigPatch, type PerformanceProductLineDef, type PerformanceRegionDef, type PerformanceSource, type PerformanceSyncState, type PerformanceTestResult,
} from "@/lib/api";

const OTHER_KEY = "OTH";
/** Region keys an account may map to: the brand's regions plus Other. */
function regionKeys(regions: PerformanceRegionDef[]): string[] {
  return [...regions.map((r) => r.key), OTHER_KEY];
}

const input = "w-full bg-background border border-foreground/[0.08] rounded-md px-2.5 py-1.5 text-[12px] text-foreground/85 placeholder:text-foreground/25 focus:outline-none focus:border-primary/40";
const label = "block text-[10px] font-mono uppercase tracking-wider text-foreground/35 mb-1";
const btn = "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[13px] transition-colors disabled:opacity-50";
const btnGhost = `${btn} border-foreground/[0.08] bg-background text-foreground/70 hover:text-foreground hover:border-foreground/[0.16]`;
const btnPrimary = `${btn} border-primary/30 bg-primary/15 text-primary hover:bg-primary/25`;

export function relTime(iso: string | null | undefined): string {
  if (!iso) return "never";
  const s = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

/** "act_123:NLBE, act_456:UK" ⇄ [{id, region}] — unknown regions are dropped */
function parseAccounts(text: string, keys: string[]): PerformanceAccountMap[] {
  return text.split(/[\n,]+/).map((s) => s.trim()).filter(Boolean).flatMap((pair) => {
    const [id, region] = pair.split(/[:=\s]+/);
    const r = (region ?? "").toUpperCase();
    return id && keys.includes(r) ? [{ id: id.trim(), region: r }] : [];
  });
}
function accountsText(list: PerformanceAccountMap[]): string {
  return list.map((a) => `${a.id}:${a.region}`).join(", ");
}

/** "NL/BE: NL, BE; UK: GB; USA: US" ⇄ [{label, countries}] — the server validates (keys, duplicates, codes). */
function parseRegionsText(text: string): Array<{ label: string; countries: string[] }> {
  return text.split(/[;\n]+/).map((s) => s.trim()).filter(Boolean).map((part) => {
    const i = part.indexOf(":");
    const label = (i >= 0 ? part.slice(0, i) : part).trim();
    const countries = (i >= 0 ? part.slice(i + 1) : "").split(/[,\s]+/).map((c) => c.trim().toUpperCase()).filter(Boolean);
    return { label, countries };
  });
}
function regionsText(list: PerformanceRegionDef[]): string {
  return list.map((r) => `${r.label}: ${r.countries.join(", ")}`).join("; ");
}

/** "75", "75%", "72,5 %" → 0.75 / 0.725; "" → null; anything else throws (shown in the notice). */
function parsePercent(raw: string, what: string): number | null {
  const s = raw.trim();
  if (!s) return null;
  const m = s.match(/^(\d+(?:[.,]\d+)?)\s*%?$/);
  if (!m) throw new Error(`${what}: "${s}" is not a percentage (type e.g. 75 or 72.5)`);
  const v = Number(m[1].replace(",", "."));
  if (v > 0 && v < 1) throw new Error(`${what}: "${s}" reads as ${v}% – type ${v * 100} for ${v * 100}%`);
  return v / 100;
}
/** fraction → percent text ("" for null) */
function pctText(f: number | null): string { return f == null ? "" : String(Math.round(f * 1000) / 10); }

/**
 * One product line per row: "Label = products: kw, -excluded kw | campaigns: kw | margin: 75%" ⇄ [{label, include, exclude, campaigns, fallbackMargin}].
 * A product keyword starting with "-" excludes; margin is the fallback gross margin for line items without a Shopify cost. The server validates.
 */
function parseProductLinesText(text: string): Array<{ label: string; include: string[]; exclude: string[]; campaigns: string[]; fallbackMargin: number | null }> {
  return text.split(/\n+/).map((s) => s.trim()).filter(Boolean).map((row) => {
    const eq = row.indexOf("=");
    const label = (eq >= 0 ? row.slice(0, eq) : row).trim();
    const include: string[] = [], exclude: string[] = [], campaigns: string[] = [];
    let fallbackMargin: number | null = null, marginSeen = false;
    for (const part of (eq >= 0 ? row.slice(eq + 1) : "").split("|")) {
      const m = part.trim().match(/^(products?|campaigns?|margin)\s*:\s*(.*)$/i);
      if (!m) continue;
      if (/^margin/i.test(m[1])) {
        if (marginSeen) throw new Error(`${label}: margin given twice`);
        marginSeen = true;
        fallbackMargin = parsePercent(m[2], `product line "${label}"`);
        continue;
      }
      const list = m[2].split(",").map((k) => k.trim()).filter(Boolean);
      if (/^campaign/i.test(m[1])) campaigns.push(...list);
      else for (const k of list) (k.startsWith("-") ? exclude : include).push(k.replace(/^-\s*/, ""));
    }
    return { label, include, exclude, campaigns, fallbackMargin };
  });
}
function productLinesText(list: PerformanceProductLineDef[]): string {
  return list.map((l) => {
    const products = [...l.include, ...l.exclude.map((k) => `-${k}`)];
    const parts = [];
    if (products.length) parts.push(`products: ${products.join(", ")}`);
    if (l.campaigns.length) parts.push(`campaigns: ${l.campaigns.join(", ")}`);
    if (l.fallbackMargin != null) parts.push(`margin: ${pctText(l.fallbackMargin)}%`);
    return `${l.label} = ${parts.join(" | ")}`;
  }).join("\n");
}

function SecretField({ id, name, set, value, onChange, placeholder }: { id: string; name: string; set: boolean; value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <div>
      <label htmlFor={id} className={label}>{name} {set && <span className="text-ok/80 normal-case tracking-normal">· set</span>}</label>
      <input id={id} type="password" autoComplete="off" className={input} value={value} onChange={(e) => onChange(e.target.value)} placeholder={set ? "•••••••• (leave empty to keep)" : (placeholder ?? "paste here")} />
    </div>
  );
}

function StatusPill({ st }: { st: PerformanceSyncState | undefined }) {
  if (!st || st.status === "idle") return <span className="text-xs text-foreground/30">not connected</span>;
  if (st.status === "running") return <span className="inline-flex items-center gap-1 text-xs text-primary"><Loader2 size={10} className="animate-spin" /> syncing…</span>;
  if (st.status === "error") return <span className="inline-flex items-center gap-1 text-xs text-destructive" title={st.error ?? ""}><AlertTriangle size={10} /> error · {relTime(st.lastStartedAt)}</span>;
  return <span className="inline-flex items-center gap-1 text-xs text-ok"><CheckCircle2 size={10} /> synced {relTime(st.lastSyncedAt)} · {st.rowsTotal.toLocaleString("en-US")} rows</span>;
}

export default function PerformanceSourcesPanel({ brandId, config, sync, running, secretsKeySet, onSaved, onSyncStarted }: {
  brandId: string; config: PerformanceConfig; sync: PerformanceSyncState[]; running: boolean; secretsKeySet: boolean;
  onSaved: (c: PerformanceConfig) => void; onSyncStarted: () => void;
}) {
  const [form, setForm] = useState(() => ({
    dataSource: config.dataSource,
    ncDefinition: config.ncDefinition, ncWindowDays: String(config.ncWindowDays), revenueField: config.revenueField,
    regions: regionsText(config.regions),
    productLines: productLinesText(config.productLines),
    otherMargin: pctText(config.otherFallbackMargin),
    syncEveryMinutes: String(config.syncEveryMinutes),
    shopifyShopDomain: config.shopify.shopDomain ?? "", shopifyClientId: config.shopify.clientId ?? "", shopifyClientSecret: "", shopifyToken: "",
    amazonClientId: config.amazon.clientId ?? "", amazonClientSecret: "", amazonRefreshToken: "", amazonRegion: config.amazon.region, amazonMarketplaceIds: config.amazon.marketplaceIds.join(", "),
    metaToken: "", metaAccounts: accountsText(config.meta.accounts), metaExcludeTraffic: config.meta.excludeTraffic,
    googleDeveloperToken: "", googleClientId: config.google.clientId ?? "", googleClientSecret: "", googleRefreshToken: "",
    googleLoginCustomerId: config.google.loginCustomerId ?? "", googleAccounts: accountsText(config.google.accounts),
  }));
  useEffect(() => {
    setForm((f) => ({ ...f, dataSource: config.dataSource, regions: regionsText(config.regions), productLines: productLinesText(config.productLines), otherMargin: pctText(config.otherFallbackMargin), shopifyShopDomain: config.shopify.shopDomain ?? "", shopifyClientId: config.shopify.clientId ?? "", amazonClientId: config.amazon.clientId ?? "", amazonRegion: config.amazon.region, amazonMarketplaceIds: config.amazon.marketplaceIds.join(", "), metaAccounts: accountsText(config.meta.accounts), metaExcludeTraffic: config.meta.excludeTraffic, googleClientId: config.google.clientId ?? "", googleLoginCustomerId: config.google.loginCustomerId ?? "", googleAccounts: accountsText(config.google.accounts) }));
  }, [config]);

  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(() => {
    // landing here from /api/performance/shopify/callback
    const q = new URLSearchParams(window.location.search);
    const r = q.get("shopify");
    const g = q.get("google"); // landing here from /api/performance/google/callback
    if (!r && !g) return null;
    window.history.replaceState(null, "", window.location.pathname);
    if (g) return g === "connected"
      ? { kind: "ok", text: "Google connected, refresh token stored encrypted — click Test connection in the Google Ads card." }
      : { kind: "error", text: `Google connect failed: ${q.get("message") ?? "unknown error"}` };
    return r === "installed"
      ? { kind: "ok", text: "Shopify app installed on the store — click Test connection." }
      : { kind: "error", text: `Shopify install failed: ${q.get("message") ?? "unknown error"}` };
  });
  const appOrigin = window.location.origin;

  /** Partner-app install flow: save what's typed, then let Shopify ask for the read-only scopes on the store. */
  const installOnStore = async () => {
    if (!(await save())) return;
    window.location.assign(`/api/performance/shopify/install?brandId=${encodeURIComponent(brandId)}&origin=${encodeURIComponent(appOrigin)}`);
  };
  /** Google's own consent page: save the OAuth client, then let Google hand the refresh token to the server. */
  const connectGoogle = async () => {
    if (!(await save())) return;
    window.location.assign(`/api/performance/google/connect?brandId=${encodeURIComponent(brandId)}&origin=${encodeURIComponent(appOrigin)}`);
  };
  const [testing, setTesting] = useState<string | null>(null);
  const [tests, setTests] = useState<Record<string, PerformanceTestResult>>({});
  const [advanced, setAdvanced] = useState(false);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const by = (s: PerformanceSyncState["source"]) => sync.find((x) => x.source === s);

  const patch = (): PerformanceConfigPatch => {
    const regions = parseRegionsText(form.regions);
    const keys = [...regions.map((r) => r.label.toUpperCase().replace(/[^A-Z0-9]/g, "")), OTHER_KEY];
    return {
      dataSource: form.dataSource,
      ncDefinition: form.ncDefinition, ncWindowDays: Number(form.ncWindowDays), revenueField: form.revenueField,
      regions: regions.length ? regions : null,
      productLines: (() => { const l = parseProductLinesText(form.productLines); return l.length ? l : null; })(),
      otherFallbackMargin: parsePercent(form.otherMargin, "Other"),
      syncEveryMinutes: Number(form.syncEveryMinutes),
      shopifyShopDomain: form.shopifyShopDomain, shopifyClientId: form.shopifyClientId, shopifyClientSecret: form.shopifyClientSecret, shopifyToken: form.shopifyToken,
      amazonClientId: form.amazonClientId, amazonClientSecret: form.amazonClientSecret, amazonRefreshToken: form.amazonRefreshToken,
      amazonRegion: form.amazonRegion, amazonMarketplaceIds: form.amazonMarketplaceIds.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean),
      metaToken: form.metaToken, metaAccounts: parseAccounts(form.metaAccounts, keys), metaExcludeTraffic: form.metaExcludeTraffic,
      googleDeveloperToken: form.googleDeveloperToken, googleClientId: form.googleClientId, googleClientSecret: form.googleClientSecret,
      googleRefreshToken: form.googleRefreshToken, googleLoginCustomerId: form.googleLoginCustomerId, googleAccounts: parseAccounts(form.googleAccounts, keys),
    };
  };
  const regionKeyList = regionKeys(config.regions).join(", ");

  const save = async (): Promise<boolean> => {
    setSaving(true); setNotice(null);
    try {
      const { config: next } = await savePerformanceConfig(brandId, patch());
      onSaved(next);
      setForm((f) => ({ ...f, shopifyClientSecret: "", shopifyToken: "", amazonClientSecret: "", amazonRefreshToken: "", metaToken: "", googleDeveloperToken: "", googleClientSecret: "", googleRefreshToken: "" }));
      setNotice({ kind: "ok", text: "Saved. Credentials are stored encrypted." });
      return true;
    } catch (err) {
      setNotice({ kind: "error", text: err instanceof Error ? err.message : String(err) });
      return false;
    } finally { setSaving(false); }
  };

  const test = async (source: PerformanceSource) => {
    setTesting(source);
    try {
      if (!(await save())) return; // test what's stored
      const { result } = await testPerformanceSource(brandId, source);
      setTests((t) => ({ ...t, [source]: result }));
    } catch (err) {
      setTests((t) => ({ ...t, [source]: { ok: false, error: err instanceof Error ? err.message : String(err) } }));
    } finally { setTesting(null); }
  };

  const syncNow = async (full: boolean, history = false) => {
    if (!(await save())) return;
    await startPerformanceSync(brandId, full, history);
    onSyncStarted();
  };

  const TestLine = ({ source }: { source: PerformanceSource }) => {
    const r = tests[source];
    if (!r) return null;
    if (!r.ok) return <div className="mt-1.5 text-xs text-destructive break-words">{r.error}</div>;
    return (
      <div className="mt-1.5 text-xs text-ok">
        ✓ connected{r.shop ? ` · ${r.shop}${r.currency ? ` (${r.currency}${r.timezone ? `, ${r.timezone}` : ""})` : ""}` : ""}{r.seller !== undefined ? ` · ${r.seller ?? "seller name not readable"}${r.region ? ` (${r.region} endpoint)` : ""}` : ""}
        {r.marketplaces?.map((m) => <div key={m.id} className="text-foreground/50">{m.name} · {m.id} · {m.country ?? "?"}{m.currency ? ` · ${m.currency}` : ""}</div>)}
        {r.backfillFrom && (r.ordersSeen
          ? <div className="text-foreground/50">orders: {r.ordersSeen >= 100 ? "100+" : r.ordersSeen} since {r.backfillFrom.slice(0, 10)} on the first page, oldest {r.oldestOrder ? new Date(r.oldestOrder).toLocaleDateString("en-GB") : "—"}</div>
          : <div className="text-warning">orders: none since {r.backfillFrom.slice(0, 10)} on these marketplaces — check the marketplace ids / region</div>)}
        {r.buyerInfo === true && <div className="text-foreground/50">buyer info: readable — new/returning customers per Amazon buyer, shipping country per order</div>}
        {r.buyerInfo === false && <div className="text-warning">buyer info: not readable ({r.buyerInfoError ?? "no restricted data token"}). Revenue and margin are fine; every Amazon order will count as new-customer and the region comes from the marketplace. To fix, add the "Direct-to-Consumer Shipping (Restricted)" role to the app in Seller Central, re-authorise it and paste the new refresh token.</div>}
        {r.accounts?.map((a) => <div key={a.id} className="text-foreground/50">{a.name} · {a.id} · {a.timezone}{a.currency ? ` · ${a.currency}` : ""}</div>)}
        {r.scopes && r.scopes.length > 0 && <div className="text-foreground/50 break-words">scopes: {r.scopes.join(", ")}</div>}
        {r.missingScopes && r.missingScopes.length > 0 && (
          <div className="text-warning">missing {r.missingScopes.join(", ")} — {r.missingScopes.some((x) => x === "read_products" || x === "read_inventory") ? "cost of goods can't be loaded, margin would show 100%" : "orders / customers can't be read"}. Add the scope on the app, release a new version, approve it on the store, test again.</div>
        )}
        {r.writeScopes && r.writeScopes.length > 0 && (
          <div className="text-warning">this app can also write ({r.writeScopes.join(", ")}). The dashboard never writes, but read-only is safer — remove the write_* scopes on the app.</div>
        )}
        {r.history && (r.history.olderCount === 0
          ? <div className="text-foreground/50">history: no orders older than 60 days on this store yet</div>
          : r.history.olderReachable
            ? <div className="text-foreground/50">history: full — {r.history.olderCount.toLocaleString()} orders older than 60 days are reachable</div>
            : <div className="text-warning">history: only the last 60 days of orders are reachable ({r.history.olderCount.toLocaleString()} older orders are hidden). Shopify limits apps created under a Partner account to 60 days. Create the app from the store's own organization instead, or request "Read all orders" in the Partner Dashboard and add read_all_orders to the app.</div>)}
        {r.history === null && <div className="text-foreground/50">history: could not check how far back orders are readable</div>}
      </div>
    );
  };

  return (
    <div className="rounded-xl border border-primary/20 bg-background p-5 space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-wide text-primary/70 inline-flex items-center gap-2"><Plug size={12} /> Connect data sources</div>
          <p className="text-[13px] text-foreground/40 mt-1">Paste the credentials once. They are encrypted at rest and never shown again. All four connections are read-only — the dashboard only pulls numbers, it can't change anything in the shop, on Amazon or in the ad accounts. Then switch Data source to Live and press Save &amp; sync now.</p>
          {!secretsKeySet && <p className="text-[13px] text-warning mt-1">CONNECTIONS_KEY is missing in .env.local — credentials can't be saved until it is set (see docs/performance-dashboard.md).</p>}
        </div>
        <div className="flex items-center gap-2">
          <label className="inline-flex items-center gap-2 text-[10px] font-mono uppercase tracking-wider text-foreground/35">Data source
            <select className={`${input} w-auto`} value={form.dataSource} onChange={set("dataSource")}>
              <option value="mock">Mock (generated)</option>
              <option value="live">Live (Shopify / Amazon + ads)</option>
            </select>
          </label>
          <button type="button" className={btnPrimary} onClick={() => void save()} disabled={saving}>{saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} Save</button>
        </div>
      </div>

      {notice && <div className={`text-[13px] ${notice.kind === "ok" ? "text-ok" : "text-destructive"}`}>{notice.text}</div>}

      <div className="grid gap-5 lg:grid-cols-2 xl:grid-cols-4">
        {/* Shopify */}
        <section className="rounded-lg border border-foreground/[0.07] p-4 space-y-3">
          <div className="flex items-center justify-between"><div className="text-[11px] font-semibold text-foreground/85">Shopify · sales</div><StatusPill st={by("shopify")} /></div>
          <div><label htmlFor="shopDomain" className={label}>Shop domain</label><input id="shopDomain" className={input} value={form.shopifyShopDomain} onChange={set("shopifyShopDomain")} placeholder="brand.myshopify.com" /></div>
          <div><label htmlFor="shopClientId" className={label}>Client ID (Dev Dashboard app)</label><input id="shopClientId" className={input} value={form.shopifyClientId} onChange={set("shopifyClientId")} placeholder="from the app's Settings in dev.shopify.com" autoComplete="off" /></div>
          <SecretField id="shopClientSecret" name="Client secret (read-only scopes)" set={config.shopify.clientSecretSet} value={form.shopifyClientSecret} onChange={(v) => setForm((f) => ({ ...f, shopifyClientSecret: v }))} placeholder="shpss_…" />
          <p className="text-xs text-foreground/30">dev.shopify.com → Create app → name it, leave the URLs as they are → Scopes: <span className="text-foreground/50">read_orders, read_customers, read_products, read_inventory</span> (nothing else, no write_*) → release the version → install it on the store (app and store in the same Shopify organization) → copy Client ID + Client secret from the app's Settings. Shopify shows no token any more: Inana swaps these for a 24-hour token itself and renews it once a day. Orders give revenue + new/returning customers; products + inventory give the unit costs for margin. Backfills from 1 Jan last year once, then polls only orders that changed.</p>
          <div className="rounded-md border border-foreground/[0.06] bg-foreground/[0.02] p-2 space-y-1.5">
            <div className="text-xs text-foreground/50">App created under a Partner organization (agency account)? The exchange above is refused for a client's store; install it through Shopify instead:</div>
            {config.shopifyConfigured && config.timezone && (
              <div className="text-xs text-foreground/40">store currency {config.currency} · time zone {config.timezone} — money is shown in this currency and "Today" starts at this midnight</div>
            )}
            {config.shopify.installedAt && (
              <div className="text-xs text-ok">✓ installed via Shopify on {new Date(config.shopify.installedAt).toLocaleDateString("en-GB")} — token stored encrypted, renewed automatically</div>
            )}
            <button type="button" className={btnGhost} onClick={() => void installOnStore()} disabled={saving || !form.shopifyShopDomain || !form.shopifyClientId || !(form.shopifyClientSecret || config.shopify.clientSecretSet)}>
              <Plug size={12} /> {config.shopify.installedAt ? "Reinstall on store" : "Install on store"}
            </button>
            <p className="text-xs text-foreground/30">In the app's Home choose <span className="text-foreground/50">Custom distribution</span> for this store, and under Settings add the redirect URL <span className="text-foreground/50 select-all">{appOrigin}/api/performance/shopify/callback</span>. Install the app once through Shopify's own install link (Distribution page → copy link → open it logged in to the store → Install); a custom-distribution app rejects any other install link until then. After that click Install on store: Shopify sends you straight back here with the token. Shopify shows Partner-organization apps only the last 60 days of orders until "Read all orders" is approved for the app — Test connection reports this.</p>
          </div>
          <SecretField id="shopToken" name="Legacy access token (only for apps made in the admin before 2026)" set={config.shopify.tokenSet && !config.shopify.installedAt} value={form.shopifyToken} onChange={(v) => setForm((f) => ({ ...f, shopifyToken: v }))} placeholder="shpat_… — leave empty for a Dev Dashboard app" />
          <button type="button" className={btnGhost} onClick={() => void test("shopify")} disabled={testing !== null}>{testing === "shopify" ? <Loader2 size={12} className="animate-spin" /> : <ShieldCheck size={12} />} Test connection</button>
          <TestLine source="shopify" />
        </section>

        {/* Amazon */}
        <section className="rounded-lg border border-foreground/[0.07] p-4 space-y-3">
          <div className="flex items-center justify-between"><div className="text-[11px] font-semibold text-foreground/85">Amazon · sales</div><StatusPill st={by("amazon")} /></div>
          <div><label htmlFor="amzClientId" className={label}>LWA client id</label><input id="amzClientId" className={input} value={form.amazonClientId} onChange={set("amazonClientId")} placeholder="amzn1.application-oa2-client.…" autoComplete="off" /></div>
          <SecretField id="amzClientSecret" name="LWA client secret" set={config.amazon.clientSecretSet} value={form.amazonClientSecret} onChange={(v) => setForm((f) => ({ ...f, amazonClientSecret: v }))} placeholder="amzn1.oa2-cs.v1.…" />
          <SecretField id="amzRefresh" name="Refresh token (self-authorisation)" set={config.amazon.refreshTokenSet} value={form.amazonRefreshToken} onChange={(v) => setForm((f) => ({ ...f, amazonRefreshToken: v }))} placeholder="Atzr|…" />
          <div className="grid grid-cols-2 gap-2">
            <div><label htmlFor="amzRegion" className={label}>Region endpoint</label>
              <select id="amzRegion" className={input} value={form.amazonRegion} onChange={set("amazonRegion")}>
                <option value="EU">EU (Europe, UK, IN, AE, SA)</option>
                <option value="NA">NA (US, CA, MX, BR)</option>
                <option value="FE">FE (JP, AU, SG)</option>
              </select></div>
            <div><label htmlFor="amzMarkets" className={label}>Marketplace ids (optional)</label><input id="amzMarkets" className={input} value={form.amazonMarketplaceIds} onChange={set("amazonMarketplaceIds")} placeholder="empty = all; A1PA6795UKMFR9 = .de" /></div>
          </div>
          <p className="text-xs text-foreground/30">Seller Central → Apps &amp; Services → <span className="text-foreground/50">Develop Apps</span> → Add new app client: name it (e.g. Inana), API type SP API, OAuth redirect/login URIs can stay empty, Roles: tick only <span className="text-foreground/50">Inventory and Order Tracking</span> (that is the Orders API; nothing else — the dashboard only reads orders). Also tick <span className="text-foreground/50">Direct-to-Consumer Shipping (Restricted)</span> if you want new/returning customers and the shipping country per order; without it every Amazon order counts as new and the region is the marketplace's country. Save → <span className="text-foreground/50">View</span> → copy LWA client id + client secret → back in the list click <span className="text-foreground/50">Authorize</span> → the refresh token appears once; paste all three here. Order totals in the marketplace currency; cost of goods comes from Shopify's "Cost per item" matched by SKU — Amazon SKUs must equal the Shopify variant SKUs. Backfills from 1 Jan last year once (slow: Amazon allows one page a minute), then polls only orders that changed.</p>
          <button type="button" className={btnGhost} onClick={() => void test("amazon")} disabled={testing !== null}>{testing === "amazon" ? <Loader2 size={12} className="animate-spin" /> : <ShieldCheck size={12} />} Test connection</button>
          <TestLine source="amazon" />
        </section>

        {/* Meta */}
        <section className="rounded-lg border border-foreground/[0.07] p-4 space-y-3">
          <div className="flex items-center justify-between"><div className="text-[11px] font-semibold text-foreground/85">Meta · ad spend</div><StatusPill st={by("meta")} /></div>
          <SecretField id="metaToken" name="System-user token (ads_read only)" set={config.meta.tokenSet} value={form.metaToken} onChange={(v) => setForm((f) => ({ ...f, metaToken: v }))} placeholder="EAAB…" />
          <div><label htmlFor="metaAccounts" className={label}>Ad accounts → region</label><input id="metaAccounts" className={input} value={form.metaAccounts} onChange={set("metaAccounts")} placeholder={`act_123:${config.regions[0]?.key ?? OTHER_KEY}, act_456:${config.regions[1]?.key ?? OTHER_KEY}`} /></div>
          <label htmlFor="metaExcludeTraffic" className="flex items-start gap-2 text-xs text-foreground/70 cursor-pointer">
            <input id="metaExcludeTraffic" type="checkbox" className="mt-0.5 accent-primary" checked={form.metaExcludeTraffic} onChange={(e) => setForm((f) => ({ ...f, metaExcludeTraffic: e.target.checked }))} />
            <span>Leave out Traffic campaigns<span className="block text-foreground/30">Spend from campaigns with the Traffic objective is not counted, in the past and from now on. After saving, the Meta history is read again, which takes a few minutes.</span></span>
          </label>
          <p className="text-xs text-foreground/30">Meta Business settings → Users → System users → Generate token: tick only <span className="text-foreground/50">ads_read</span>, assign the ad accounts, no expiry. Read-only — spend per hour per account, nothing else. Spend is split by country from Meta's daily country report and mapped to the regions like orders; the region here is only the fallback for spend without a country. Regions: {regionKeyList} (Advanced settings). Incremental runs re-pull only the last 3 days.</p>
          <button type="button" className={btnGhost} onClick={() => void test("meta")} disabled={testing !== null}>{testing === "meta" ? <Loader2 size={12} className="animate-spin" /> : <ShieldCheck size={12} />} Test connection</button>
          <TestLine source="meta" />
        </section>

        {/* Google */}
        <section className="rounded-lg border border-foreground/[0.07] p-4 space-y-3">
          <div className="flex items-center justify-between"><div className="text-[11px] font-semibold text-foreground/85">Google Ads · ad spend</div><StatusPill st={by("google")} /></div>
          <SecretField id="gDev" name="Developer token (retired by Google, leave empty)" set={config.google.developerTokenSet} value={form.googleDeveloperToken} onChange={(v) => setForm((f) => ({ ...f, googleDeveloperToken: v }))} />
          <div><label htmlFor="gClientId" className={label}>OAuth client id</label><input id="gClientId" className={input} value={form.googleClientId} onChange={set("googleClientId")} placeholder="….apps.googleusercontent.com" /></div>
          <SecretField id="gSecret" name="OAuth client secret" set={config.google.clientSecretSet} value={form.googleClientSecret} onChange={(v) => setForm((f) => ({ ...f, googleClientSecret: v }))} />
          <div className="rounded-md border border-foreground/[0.06] bg-foreground/[0.02] p-2 space-y-1.5">
            <button type="button" className={btnGhost} onClick={() => void connectGoogle()} disabled={saving || !form.googleClientId || !(form.googleClientSecret || config.google.clientSecretSet)}>
              <Plug size={12} /> {config.google.refreshTokenSet ? "Reconnect Google" : "Connect Google"}
            </button>
            <p className="text-xs text-foreground/30">Fills the refresh token for you: log in with the Google account that can see the Ads account and allow access. The OAuth client needs the redirect URI <span className="text-foreground/50 select-all">{appOrigin}/api/performance/google/callback</span>. While Google's consent screen is in Testing the token expires after 7 days — click Reconnect Google to renew it.</p>
          </div>
          <SecretField id="gRefresh" name="Refresh token (filled by Connect Google)" set={config.google.refreshTokenSet} value={form.googleRefreshToken} onChange={(v) => setForm((f) => ({ ...f, googleRefreshToken: v }))} />
          <div><label htmlFor="gMcc" className={label}>Login customer id (MCC, optional)</label><input id="gMcc" className={input} value={form.googleLoginCustomerId} onChange={set("googleLoginCustomerId")} placeholder="1234567890" /></div>
          <div><label htmlFor="gAccounts" className={label}>Customer ids → region</label><input id="gAccounts" className={input} value={form.googleAccounts} onChange={set("googleAccounts")} placeholder={`1234567890:${config.regions[0]?.key ?? OTHER_KEY}, 2345678901:${config.regions[1]?.key ?? OTHER_KEY}`} /></div>
          <p className="text-xs text-foreground/30">Google Ads has one API scope for everything; the dashboard only runs read reports (cost per hour, cost per country). Spend is split by country from Google's daily user-location report and mapped to the regions like orders; the region here is only the fallback for spend without a country. Regions: {regionKeyList} (Advanced settings). Incremental runs re-pull only the last 3 days.</p>
          <button type="button" className={btnGhost} onClick={() => void test("google")} disabled={testing !== null}>{testing === "google" ? <Loader2 size={12} className="animate-spin" /> : <ShieldCheck size={12} />} Test connection</button>
          <TestLine source="google" />
        </section>
      </div>

      {/* Definitions — defaults are right for almost every shop; margin is not an input (it comes from Shopify unit costs) */}
      <section className="rounded-lg border border-foreground/[0.07] p-4">
        <button type="button" className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground/70 hover:text-foreground" onClick={() => setAdvanced((v) => !v)} aria-expanded={advanced}>
          {advanced ? <ChevronDown size={12} /> : <ChevronRight size={12} />} Advanced settings
          <span className="text-xs font-normal text-foreground/30 ml-2">regions = {config.regions.map((r) => r.label).join(", ") || "none"} + Other · product lines = {config.productLines.map((l) => l.label).join(", ") || "none"} · new customer = {form.ncDefinition === "window_days" ? `first order in ${form.ncWindowDays} days` : "first-ever order"} · revenue = {form.revenueField === "subtotal" ? "subtotal" : "order total"} · sync every {form.syncEveryMinutes || "10"} min</span>
        </button>
        {advanced && (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 mt-3">
            <div className="sm:col-span-2 lg:col-span-4">
              <label htmlFor="regions" className={label}>Regions = label: countries; …</label>
              <input id="regions" className={input} value={form.regions} onChange={set("regions")} placeholder="NL/BE: NL, BE; UK: GB; USA: US" />
              <p className="text-xs text-foreground/30 mt-1">Up to 8 regions, 2-letter country codes (shipping country of the order); everything else is <span className="text-foreground/50">Other</span>. The key for ad-account mapping is the label without punctuation ({config.regions.map((r) => `${r.label} → ${r.key}`).join(", ") || "—"}). Empty = NL/BE, UK, USA. Saving re-assigns the synced orders; the first-ever-order rule only counts customers whose first order is inside the synced history.</p>
            </div>
            <div className="sm:col-span-2 lg:col-span-4">
              <label htmlFor="productLines" className={label}>Product lines = one per row: Label = products: keyword, -excluded | campaigns: keyword | margin: 75%</label>
              <textarea id="productLines" className={`${input} min-h-[64px]`} rows={3} value={form.productLines} onChange={set("productLines")} placeholder={"GGK & single bundle products = products: -laundry, -durga, -protection | campaigns: ggk | margin: 75%\nLaundry = products: laundry, durga | campaigns: laundry | margin: 70%"} />
              <p className="text-xs text-foreground/30 mt-1">Front-end offers for the "By product line" table. A line item belongs to the first product line whose product keywords match its title (case-insensitive; "-kw" = title must not contain kw; no plain keyword = any title). An order counts in every product line it contains; its revenue is split across them by line value. Ad spend follows the campaign name keywords; spend no rule claims (promo, retargeting, Google without campaign data) is distributed pro-rata over the attributed product spend of the same country and day, like the tracker's promo split. Leftovers show as <span className="text-foreground/50">Other / unassigned</span>. <span className="text-foreground/50">margin: 75%</span> = gross margin used for that line's items without a Shopify cost. Saving re-assigns stored line items and campaigns; if line items were never synced, the next sync re-pulls the orders once.</p>
              <div className="mt-2 flex items-center gap-2">
                <label htmlFor="otherMargin" className={label}>Fallback margin for Other (%)</label>
                <input id="otherMargin" className={`${input} w-24`} inputMode="decimal" value={form.otherMargin} onChange={set("otherMargin")} placeholder="60" />
                <span className="text-xs text-foreground/30">Used for items in no product line and without a Shopify cost.</span>
              </div>
            </div>
            <div><label htmlFor="ncd" className={label}>New customer =</label>
              <select id="ncd" className={input} value={form.ncDefinition} onChange={set("ncDefinition")}>
                <option value="first_ever">first-ever order (per channel: Shopify customer / Amazon buyer)</option>
                <option value="window_days">first order in N days</option>
              </select></div>
            <div><label htmlFor="ncw" className={label}>N days</label><input id="ncw" className={input} value={form.ncWindowDays} onChange={set("ncWindowDays")} disabled={form.ncDefinition !== "window_days"} /></div>
            <div><label htmlFor="rf" className={label}>Revenue =</label>
              <select id="rf" className={input} value={form.revenueField} onChange={set("revenueField")}>
                <option value="total">order total (incl. tax, shipping)</option>
                <option value="subtotal">subtotal (products after discounts)</option>
              </select></div>
            <div><label htmlFor="sem" className={label}>Sync every (min)</label><input id="sem" className={input} value={form.syncEveryMinutes} onChange={set("syncEveryMinutes")} /></div>
          </div>
        )}
      </section>

      <div className="flex items-center gap-2 flex-wrap">
        <button type="button" className={btnPrimary} onClick={() => void syncNow(false)} disabled={running || saving}>{running ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />} {running ? "Syncing…" : "Save & sync now"}</button>
        <button type="button" className={btnGhost} onClick={() => { if (confirm("Delete all synced rows for this brand and backfill again from 1 Jan last year?")) void syncNow(true); }} disabled={running || saving}>Full re-sync</button>
        <button type="button" className={btnGhost} onClick={() => void syncNow(false, true)} disabled={running || saving} title="Re-reads every Shopify order since 1 Jan last year without deleting anything. Takes a while; the dashboard keeps working.">Re-pull order history (keeps data)</button>
        <span className="text-xs text-foreground/30">Sync runs in the background every {form.syncEveryMinutes || "10"} min while the source is Live — only changed orders and the last 3 days of spend, never the whole history. Refresh on the dashboard just re-reads the database.</span>
      </div>
    </div>
  );
}
