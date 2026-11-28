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
      className="px-2.5 py-1.5 rounded text-[10px] font-mono uppercase tracking-wider bg-white/[0.04] text-white/60 border border-white/[0.08] hover:bg-white/[0.08] hover:text-white/80 transition-all flex items-center gap-1.5 shrink-0"
    >
      {copied ? <Check size={11} /> : <Copy size={11} />} {copied ? "Copied" : label}
    </button>
  );
}

function Snippet({ title, code, note }: { title: string; code: string; note?: string }) {
  return (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <div className="text-[11px] text-white/70">{title}</div>
        <CopyButton value={code} />
      </div>
      <pre className="rounded-lg border border-white/[0.08] bg-black/40 p-3 text-[11px] font-mono text-white/70 overflow-x-auto whitespace-pre-wrap break-all">{code}</pre>
      {note && <p className="text-[11px] text-white/35 font-mono mt-1.5">{note}</p>}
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
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-[12px] text-rose-300 font-mono flex items-start gap-2">
          <AlertTriangle size={14} className="shrink-0 mt-0.5" />
          <span>{error}</span>
          <button onClick={() => setError(null)} className="ml-auto text-rose-300/70 hover:text-rose-300">×</button>
        </div>
      )}

      {/* What it is */}
      <div className="rounded-lg border border-white/[0.08] bg-white/[0.02] p-5">
        <div className="flex items-center gap-2 text-[10px] font-mono text-white/40 uppercase tracking-widest mb-3">
          <Plug size={12} /> Inana MCP server
        </div>
        <p className="text-[12px] text-white/60 leading-relaxed">
          Plug a brand's knowledge into any Claude conversation: brand guidelines, products and their research reports,
          strategic angles with test messages and ad copy, competitors, keywords and saved assets. Claude
          only sees the brands you can see here. The server runs at{" "}
          <code className="text-cyan-300/80">{mcpUrl}</code> and authenticates with a personal token.
        </p>
      </div>

      {/* Tokens */}
      <div className="rounded-lg border border-white/[0.08] bg-white/[0.02] p-5">
        <div className="flex items-center justify-between mb-4">
          <div>
            <div className="text-[10px] font-mono text-white/40 uppercase tracking-widest mb-1">Your tokens</div>
            <div className="text-sm text-white/85">
              {tokens === null ? "Loading…" : `${tokens.length} active token${tokens.length === 1 ? "" : "s"}`}
            </div>
          </div>
          <div className="flex items-center gap-1.5 text-[10px] font-mono text-cyan-300/70 uppercase tracking-wider">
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
            className="flex-1 bg-black/30 border border-white/[0.1] rounded px-3 py-2 text-[12px] text-white/85 placeholder:text-white/25 focus:outline-none focus:border-cyan-500/40"
          />
          <button
            type="submit"
            disabled={creating || !name.trim()}
            className="px-3 py-2 rounded text-[10px] font-mono uppercase tracking-wider bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 hover:bg-cyan-500/25 disabled:opacity-40 disabled:cursor-not-allowed transition-all flex items-center gap-1.5"
          >
            {creating ? <Loader2 size={11} className="animate-spin" /> : <KeyRound size={11} />} Create token
          </button>
        </form>

        {fresh && (
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 mb-4">
            <div className="text-[11px] text-emerald-300 font-mono mb-2">
              Token "{fresh.name}" created. Copy it now: it is shown only once.
            </div>
            <div className="flex items-center gap-2">
              <code className="flex-1 text-[12px] font-mono text-white/85 break-all">{fresh.token}</code>
              <CopyButton value={fresh.token} label="Copy token" />
            </div>
          </div>
        )}

        {tokens && tokens.length === 0 ? (
          <p className="text-[11px] text-white/35 font-mono">No tokens yet. Create one, then follow the setup below.</p>
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {tokens?.map((t) => (
              <div key={t.id} className="flex items-center gap-3 py-2.5">
                <div className="flex-1 min-w-0">
                  <div className="text-[12px] text-white/85 truncate">{t.name}</div>
                  <div className="text-[10px] font-mono text-white/35">
                    {t.tokenPrefix}… · created {formatDate(t.createdAt)} · last used {formatDate(t.lastUsedAt)}
                  </div>
                </div>
                <button
                  onClick={() => void revoke(t)}
                  disabled={busyId === t.id}
                  className="px-2.5 py-1.5 rounded text-[10px] font-mono uppercase tracking-wider bg-white/[0.04] text-rose-300/70 border border-white/[0.08] hover:bg-rose-500/10 hover:text-rose-300 disabled:opacity-40 transition-all flex items-center gap-1.5"
                >
                  {busyId === t.id ? <Loader2 size={11} className="animate-spin" /> : <Trash2 size={11} />} Revoke
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Setup */}
      <div className="rounded-lg border border-white/[0.08] bg-white/[0.02] p-5 space-y-5">
        <div>
          <div className="text-[10px] font-mono text-white/40 uppercase tracking-widest mb-1">Connect Claude</div>
          <p className="text-[11px] text-white/40 font-mono">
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
        <p className="text-[11px] text-white/35 font-mono">
          Once connected, the “inana_brand_briefing” prompt loads a brand's whole context in one step. Revoking the token here disconnects it everywhere.
        </p>
      </div>
    </>
  );
}
