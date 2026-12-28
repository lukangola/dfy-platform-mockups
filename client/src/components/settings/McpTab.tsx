/**
 * Settings → Claude / MCP. Lets a user mint and revoke personal access tokens
 * for the Inana MCP server and shows the copy-paste setup for Claude Code and
 * Claude Desktop. The plaintext token is shown once, right after creation.
 */
import { useEffect, useState } from "react";
import { AlertTriangle, Check, Copy, KeyRound, Loader2, Plug, Trash2 } from "lucide-react";
import { createApiToken, listApiTokens, revokeApiToken, type ApiTokenSummary } from "@/lib/api";

function formatDate(value: string | null | undefined) {
  if (!value) return "—";
  try {
    return new Date(value).toLocaleDateString();
  } catch {
    return "—";
  }
}

function CopyButton({ value, label = "Copy" }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          // ignore
        }
      }}
      className="px-2.5 py-1.5 rounded-full text-xs bg-foreground/[0.04] text-foreground/60 border border-foreground/[0.08] hover:bg-foreground/[0.08] hover:text-foreground/80 transition-all flex items-center gap-1.5 shrink-0"
    >
      {copied ? <Check size={11} /> : <Copy size={11} />} {copied ? "Copied" : label}
    </button>
  );
}

function Snippet({ title, code, note }: { title: string; code: string; note?: string }) {
  return (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <div className="text-[11px] text-foreground/70">{title}</div>
        <CopyButton value={code} />
      </div>
      <pre className="rounded-lg border border-foreground/[0.08] bg-black/40 p-3 text-[13px] text-foreground/70 overflow-x-auto whitespace-pre-wrap break-all">{code}</pre>
      {note && <p className="text-[13px] text-foreground/35 mt-1.5">{note}</p>}
    </div>
  );
}

export function McpTab() {
  const [tokens, setTokens] = useState<ApiTokenSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const [fresh, setFresh] = useState<{ token: string; name: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const origin = typeof window !== "undefined" ? window.location.origin : "https://app.inana.ai";
  const mcpUrl = `${origin}/mcp`;
  const tokenValue = fresh?.token ?? "<your token>";

  async function refresh() {
    setError(null);
    try {
      setTokens((await listApiTokens()).tokens);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  useEffect(() => { void refresh(); }, []);

  async function create() {
    const trimmed = name.trim();
    if (!trimmed || creating) return;
    setCreating(true);
    setError(null);
    try {
      const created = await createApiToken(trimmed);
      setFresh({ token: created.token, name: created.summary.name });
      setName("");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setCreating(false);
    }
  }

  async function revoke(t: ApiTokenSummary) {
    if (busyId) return;
    if (!window.confirm(`Revoke "${t.name}"? Anything using it stops working immediately.`)) return;
    setBusyId(t.id);
    setError(null);
    try {
      await revokeApiToken(t.id);
      if (fresh && fresh.name === t.name) setFresh(null);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  }

  const claudeCode = `claude mcp add --transport http inana ${mcpUrl} --header "Authorization: Bearer ${tokenValue}"`;
  const claudeDesktop = JSON.stringify(
    {
      mcpServers: {
        inana: {
          command: "npx",
          args: ["-y", "mcp-remote", mcpUrl, "--header", "Authorization:${INANA_AUTH}"],
          env: { INANA_AUTH: `Bearer ${tokenValue}` },
        },
      },
    },
    null,
    2,
  );

  return (
    <>
      {error && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-[12px] text-destructive flex items-start gap-2">
          <AlertTriangle size={14} className="shrink-0 mt-0.5" />
          <span>{error}</span>
          <button onClick={() => setError(null)} className="ml-auto text-destructive/70 hover:text-destructive">×</button>
        </div>
      )}

      {/* What it is */}
      <div className="rounded-lg border border-foreground/[0.08] bg-foreground/[0.02] p-5">
        <div className="flex items-center gap-2 text-[10px] font-mono text-foreground/40 uppercase tracking-widest mb-3">
          <Plug size={12} /> Inana MCP server
        </div>
        <p className="text-[12px] text-foreground/60 leading-relaxed">
          Plug a brand's knowledge into any Claude conversation: brand guidelines, products and their research reports,
          strategic angles with test messages and ad copy, competitors, keywords and saved assets. Claude
          only sees the brands you can see here. The server runs at{" "}
          <code className="text-primary/80">{mcpUrl}</code> and authenticates with a personal token.
        </p>
      </div>

      {/* Tokens */}
      <div className="rounded-lg border border-foreground/[0.08] bg-foreground/[0.02] p-5">
        <div className="flex items-center justify-between mb-4">
          <div>
            <div className="text-[10px] font-mono text-foreground/40 uppercase tracking-widest mb-1">Your tokens</div>
            <div className="text-sm text-foreground/85">
              {tokens === null ? "Loading…" : `${tokens.length} active token${tokens.length === 1 ? "" : "s"}`}
            </div>
          </div>
          <div className="flex items-center gap-1.5 text-[10px] font-mono text-primary/70 uppercase tracking-wider">
            <KeyRound size={12} /> Acts as you
          </div>
        </div>

        <form
          onSubmit={(e) => { e.preventDefault(); void create(); }}
          className="flex items-center gap-2 mb-4"
        >
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Token name, e.g. Claude Desktop"
            maxLength={80}
            className="flex-1 bg-black/30 border border-foreground/[0.1] rounded-lg px-3 py-2 text-[12px] text-foreground/85 placeholder:text-foreground/25 focus:outline-none focus:border-primary/40"
          />
          <button
            type="submit"
            disabled={creating || !name.trim()}
            className="px-3 py-2 rounded-full text-xs bg-primary text-primary-foreground border border-primary hover:bg-primary/90 disabled:opacity-40 disabled:cursor-not-allowed transition-all flex items-center gap-1.5"
          >
            {creating ? <Loader2 size={11} className="animate-spin" /> : <KeyRound size={11} />} Create token
          </button>
        </form>

        {fresh && (
          <div className="rounded-lg border border-ok/30 bg-ok/10 p-3 mb-4">
            <div className="text-[13px] text-ok mb-2">
              Token "{fresh.name}" created. Copy it now: it is shown only once.
            </div>
            <div className="flex items-center gap-2">
              <code className="flex-1 text-[12px] text-foreground/85 break-all">{fresh.token}</code>
              <CopyButton value={fresh.token} label="Copy token" />
            </div>
          </div>
        )}

        {tokens && tokens.length === 0 ? (
          <p className="text-[13px] text-foreground/35">No tokens yet. Create one, then follow the setup below.</p>
        ) : (
          <div className="divide-y divide-foreground/[0.06]">
            {tokens?.map((t) => (
              <div key={t.id} className="flex items-center gap-3 py-2.5">
                <div className="flex-1 min-w-0">
                  <div className="text-[12px] text-foreground/85 truncate">{t.name}</div>
                  <div className="text-xs text-foreground/35">
                    {t.tokenPrefix}… · created {formatDate(t.createdAt)} · last used {formatDate(t.lastUsedAt)}
                  </div>
                </div>
                <button
                  onClick={() => void revoke(t)}
                  disabled={busyId === t.id}
                  className="px-2.5 py-1.5 rounded-full text-xs bg-foreground/[0.04] text-destructive/70 border border-foreground/[0.08] hover:bg-destructive/10 hover:text-destructive disabled:opacity-40 transition-all flex items-center gap-1.5"
                >
                  {busyId === t.id ? <Loader2 size={11} className="animate-spin" /> : <Trash2 size={11} />} Revoke
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Setup */}
      <div className="rounded-lg border border-foreground/[0.08] bg-foreground/[0.02] p-5 space-y-5">
        <div>
          <div className="text-[10px] font-mono text-foreground/40 uppercase tracking-widest mb-1">Connect Claude</div>
          <p className="text-[13px] text-foreground/40">
            {fresh ? "The snippets below already contain your new token." : "Create a token above and the snippets fill in automatically, or paste yours where it says <your token>."}
          </p>
        </div>
        <Snippet
          title="Claude Code (terminal)"
          code={claudeCode}
          note="Then start a conversation and ask, e.g. “Brief yourself on wellbe from Inana.” Use `claude mcp remove inana` to disconnect."
        />
        <Snippet
          title="Claude Desktop (claude_desktop_config.json → mcpServers)"
          code={claudeDesktop}
          note="Settings → Developer → Edit Config. Merge the “inana” entry into your existing mcpServers, save, and restart Claude Desktop. Requires Node.js on the Mac."
        />
        <p className="text-[13px] text-foreground/35">
          Once connected, the “inana_brand_briefing” prompt loads a brand's whole context in one step. Revoking the token here disconnects it everywhere.
        </p>
      </div>
    </>
  );
}
