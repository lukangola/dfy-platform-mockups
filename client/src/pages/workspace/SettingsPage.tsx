/**
 * Settings → Team page.
 *
 * Single-tab today (Team management); the layout reserves space for future
 * tabs (Profile, Workspace, Billing, …) by rendering a left sidebar with a
 * single entry that can grow without restructuring the page.
 *
 * Team page lets the user:
 *   - See their profile + role badge
 *   - See all team members with name, email, role, joined date
 *   - (Admin) invite by email with an admin/member role; the response
 *     surfaces a copy-paste invite link the admin can share manually
 *   - (Admin) revoke pending invites and recopy their links any time
 *   - (Admin) change a member's role or remove them (with last-admin guard)
 *   - Leave the team (members only — admins demote first)
 */
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import {
  AlertTriangle, BarChart3, Building2, Check, ChevronDown, Copy, Crown, FolderOpen, Headset, KeyRound, Loader2, Mail,
  Plug, RefreshCw, Shield, ShieldCheck, Trash2, UserMinus, UserPlus, Users, X,
} from "lucide-react";
import { McpTab } from "@/components/settings/McpTab";
import { useAuth } from "@/contexts/AuthContext";
import { useBrand } from "@/contexts/BrandContext";
import {
  getTeam,
  createTeamInvite,
  revokeTeamInvite,
  updateTeamMemberRole,
  removeTeamMember,
  getMemberBrands,
  setMemberBrands,
  createPasswordReset,
  setBrandDfyClient,
  setBrandPerformance,
  type Brand,
  type MemberBrandAccess,
  type TeamSnapshot,
  type TeamRole,
} from "@/lib/api";

function formatDate(value: string | null | undefined) {
  if (!value) return "—";
  try {
    return new Date(value).toLocaleDateString();
  } catch {
    return "—";
  }
}

// Formats a pending invite's pre-assigned brandIds into a display string,
// e.g. "Acme, Beta +2 more". Unresolvable ids (deleted brands) drop out
// silently; returns null when there's nothing to show.
function formatGrantedBrands(brandIds: string[] | null, byId: Map<string, string>): string | null {
  if (!brandIds || brandIds.length === 0) return null;
  const names = brandIds.map((id) => byId.get(id)).filter((n): n is string => Boolean(n));
  if (names.length === 0) return null;
  const shown = names.slice(0, 2).join(", ");
  const more = names.length > 2 ? ` +${names.length - 2} more` : "";
  return `${shown}${more}`;
}

function buildInviteUrl(token: string) {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  return `${origin}/accept-invite?token=${token}`;
}

function buildResetUrl(token: string) {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  return `${origin}/reset-password?token=${token}`;
}

export default function SettingsPage() {
  const { user, role, logout } = useAuth();
  const { brands: brandsFromContext, loading: brandsLoading } = useBrand();
  const brands = brandsFromContext ?? [];
  // Settings sub-tabs. "clients" is admin-only (flag DFY brands, unlock
  // Performance); members and managers only ever see "team". ?tab=clients opens
  // it directly (the Performance lock screen links here).
  const [tab, setTab] = useState<"team" | "clients" | "mcp">(() => {
    const q = new URLSearchParams(window.location.search).get("tab");
    return q === "clients" || q === "mcp" ? q : "team";
  });
  useEffect(() => { if (tab === "clients" && role && role !== "admin") setTab("team"); }, [tab, role]);
  const [team, setTeam] = useState<TeamSnapshot | null>(null);
  // Manage-workspaces modal — null when closed; object holds the
  // target member's userId + display name while open.
  const [workspaceModal, setWorkspaceModal] = useState<{ userId: string; name: string } | null>(null);
  // Generated password-reset link to copy + hand to the member (admin only).
  const [resetBanner, setResetBanner] = useState<{ name: string; url: string } | null>(null);
  const [resetBusyUserId, setResetBusyUserId] = useState<string | null>(null);
  const [resetCopied, setResetCopied] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  // brandNameById resolves pre-assigned brandIds on pending invites into
  // display names (same brands array powers the invite-form picker below).
  const brandNameById = new Map(brands.map((b) => [b.id, b.name]));

  async function refresh() {
    setLoading(true);
    setError(null);
    try {
      setTeam(await getTeam());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void refresh(); }, []);

  return (
    <div className="min-h-screen flex" style={{ background: "var(--background)", color: "var(--foreground)" }}>
      {/* Sub-sidebar (reserved for future Settings tabs) */}
      <aside className="w-56 border-r border-foreground/[0.06] p-4 shrink-0" style={{ background: "var(--background)" }}>
        <div className="text-[10px] font-mono text-foreground/30 uppercase tracking-widest mb-3">Settings</div>
        <div className="space-y-1">
          <button
            onClick={() => setTab("team")}
            className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs transition-all ${
              tab === "team"
                ? "bg-primary/10 text-primary border border-primary/30"
                : "text-foreground/50 hover:text-foreground/80 hover:bg-foreground/[0.04] border border-transparent"
            }`}
          >
            <Users size={12} /> Team
          </button>
          {role === "admin" && (
            <button
              onClick={() => setTab("clients")}
              className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs transition-all ${
                tab === "clients"
                  ? "bg-primary/10 text-primary border border-primary/30"
                  : "text-foreground/50 hover:text-foreground/80 hover:bg-foreground/[0.04] border border-transparent"
              }`}
            >
              <Building2 size={12} /> Clients
            </button>
          )}
          <button
            onClick={() => setTab("mcp")}
            className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs transition-all ${
              tab === "mcp"
                ? "bg-primary/10 text-primary border border-primary/30"
                : "text-foreground/50 hover:text-foreground/80 hover:bg-foreground/[0.04] border border-transparent"
            }`}
          >
            <Plug size={12} /> Claude / MCP
          </button>
        </div>
        <p className="text-xs text-foreground/20 leading-relaxed mt-4 px-1">
          More settings tabs coming as the platform grows.
        </p>
      </aside>

      <main className="flex-1 overflow-auto">
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-4xl mx-auto p-6 md:p-10 space-y-6"
        >
          <div>
            <div className="text-[10px] font-mono text-foreground/30 uppercase tracking-widest mb-1">Workspace settings</div>
            <h1 className="text-xl font-medium text-foreground/90">{tab === "team" ? "Team" : tab === "clients" ? "Clients" : "Claude / MCP"}</h1>
            <p className="text-[12px] text-foreground/40 mt-1.5">
              {tab === "team"
                ? "Manage who can access this workspace, set roles, and invite new members."
                : tab === "clients"
                  ? "Flag Done-For-You clients (Client Console) and unlock the Performance dashboard per brand."
                  : "Plug your brands' knowledge into Claude Desktop or Claude Code with a personal token."}
            </p>
          </div>

          {tab === "team" ? (
          <>
          {error && (
            <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-[12px] text-destructive flex items-start gap-2">
              <AlertTriangle size={14} className="shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
          {actionError && (
            <div className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-[12px] text-warning flex items-start gap-2">
              <AlertTriangle size={14} className="shrink-0 mt-0.5" />
              <span>{actionError}</span>
              <button onClick={() => setActionError(null)} className="ml-auto text-warning/70 hover:text-warning">×</button>
            </div>
          )}

          {/* Profile card */}
          {user && (
            <div className="rounded-lg border border-foreground/[0.08] bg-foreground/[0.02] p-5">
              <div className="text-[10px] font-mono text-foreground/40 uppercase tracking-widest mb-3">Your profile</div>
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-primary/15 border border-primary/30 flex items-center justify-center text-primary text-sm font-medium">
                  {user.name.slice(0, 1).toUpperCase()}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm text-foreground/90">{user.name}</div>
                  <div className="text-[13px] text-foreground/40">{user.email}</div>
                </div>
                <RoleBadge role={role} />
                <button
                  onClick={() => void logout()}
                  className="ml-2 px-3 py-1.5 rounded-full text-xs bg-foreground/[0.04] text-foreground/60 border border-foreground/[0.08] hover:bg-foreground/[0.08] hover:text-foreground/80 transition-all"
                >
                  Sign out
                </button>
              </div>
            </div>
          )}

          {/* Team header + invite form */}
          {loading || !team ? (
            <div className="rounded-lg border border-foreground/[0.08] bg-foreground/[0.02] p-6 flex items-center gap-2 text-foreground/40 text-[13px]">
              <Loader2 size={12} className="animate-spin" /> Loading team...
            </div>
          ) : (
            <>
              <div className="rounded-lg border border-foreground/[0.08] bg-foreground/[0.02] p-5">
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <div className="text-[10px] font-mono text-foreground/40 uppercase tracking-widest mb-1">Team</div>
                    <div className="text-sm text-foreground/85">{team.team.name}</div>
                  </div>
                  <button
                    onClick={() => void refresh()}
                    className="px-2.5 py-1.5 rounded-full text-xs bg-foreground/[0.04] text-foreground/50 border border-foreground/[0.08] hover:bg-foreground/[0.08] hover:text-foreground/80 transition-all flex items-center gap-1.5"
                  >
                    <RefreshCw size={11} /> Refresh
                  </button>
                </div>
                {team.role === "admin" && (
                  <InviteForm
                    brands={brands}
                    brandsLoading={brandsLoading}
                    onCreated={() => void refresh()}
                    onError={setActionError}
                  />
                )}
              </div>

              {/* Pending invites — admins only */}
              {team.role === "admin" && team.invites.length > 0 && (
                <div className="rounded-lg border border-foreground/[0.08] bg-foreground/[0.02] p-5">
                  <div className="text-[10px] font-mono text-foreground/40 uppercase tracking-widest mb-3">
                    Pending invites ({team.invites.length})
                  </div>
                  <div className="space-y-2">
                    {team.invites.map((invite) => {
                      const grants = formatGrantedBrands(invite.brandIds, brandNameById);
                      return (
                      <div key={invite.id} className="flex items-center gap-3 p-3 rounded border border-foreground/[0.06] bg-foreground/[0.02]">
                        <Mail size={13} className="text-warning shrink-0" />
                        <div className="flex-1 min-w-0">
                          <div className="text-sm text-foreground/85 truncate">{invite.email}</div>
                          <div className="text-xs text-foreground/40 mt-0.5">
                            invited as <span className="text-foreground/60">{invite.role}</span> · expires {formatDate(invite.expiresAt)}
                            {grants && <> · grants <span className="text-foreground/60">{grants}</span></>}
                          </div>
                        </div>
                        <CopyInviteButton token={invite.token} />
                        <button
                          onClick={async () => {
                            try {
                              await revokeTeamInvite(invite.id);
                              await refresh();
                            } catch (err) {
                              setActionError(err instanceof Error ? err.message : String(err));
                            }
                          }}
                          className="p-2 rounded-full text-foreground/40 hover:text-destructive hover:bg-destructive/10 transition-all"
                          title="Revoke invite"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Members list */}
              <div className="rounded-lg border border-foreground/[0.08] bg-foreground/[0.02] p-5">
                <div className="text-[10px] font-mono text-foreground/40 uppercase tracking-widest mb-3">
                  Members ({team.members.length})
                </div>
                {resetBanner && (
                  <div className="mb-3 rounded-lg border border-warning/25 bg-warning/[0.06] p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] text-warning/90">
                        Reset link for <span className="text-foreground/90">{resetBanner.name}</span>
                        {resetCopied && <span className="text-ok"> · copied to clipboard</span>}
                      </span>
                      <button onClick={() => setResetBanner(null)} className="text-foreground/40 hover:text-foreground/80" title="Dismiss">
                        <X size={13} />
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        readOnly
                        value={resetBanner.url}
                        onFocusCapture={(e) => e.currentTarget.select()}
                        className="flex-1 bg-background border border-foreground/[0.08] rounded-lg px-2 py-1.5 text-xs text-foreground/70 outline-none"
                      />
                      <button
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(resetBanner.url);
                            setResetCopied(true);
                            setTimeout(() => setResetCopied(false), 2500);
                          } catch {
                            /* clipboard blocked — link is selectable above */
                          }
                        }}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs text-primary-foreground border border-primary bg-primary hover:bg-primary/90"
                      >
                        {resetCopied ? <Check size={11} /> : <Copy size={11} />} Copy
                      </button>
                    </div>
                    <p className="text-xs text-foreground/30 leading-relaxed">
                      Send this to {resetBanner.name}. It expires in 24h, works once, and signs them out everywhere — they open it, set a new password, and sign in.
                    </p>
                  </div>
                )}
                <div className="space-y-2">
                  {team.members.map((member) => {
                    const isSelf = member.userId === user?.id;
                    return (
                      <div key={member.userId} className="flex items-center gap-3 p-3 rounded border border-foreground/[0.06] bg-foreground/[0.02]">
                        <div className="w-8 h-8 rounded-full bg-foreground/[0.04] border border-foreground/[0.06] flex items-center justify-center text-foreground/70 text-xs font-medium">
                          {member.name.slice(0, 1).toUpperCase()}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="text-sm text-foreground/85 truncate">
                            {member.name}
                            {isSelf && <span className="ml-2 text-xs text-foreground/40">(you)</span>}
                          </div>
                          <div className="text-xs text-foreground/40 mt-0.5">
                            {member.email} · joined {formatDate(member.joinedAt)}
                          </div>
                        </div>

                        {team.role === "admin" && !isSelf ? (
                          <RoleSelect
                            value={member.role}
                            onChange={async (next) => {
                              try {
                                await updateTeamMemberRole(member.userId, next);
                                await refresh();
                              } catch (err) {
                                setActionError(err instanceof Error ? err.message : String(err));
                              }
                            }}
                          />
                        ) : (
                          <RoleBadge role={member.role} />
                        )}

                        {team.role === "admin" && !isSelf && member.role !== "admin" && (
                          <button
                            onClick={() => setWorkspaceModal({ userId: member.userId, name: member.name })}
                            className="p-2 rounded-full text-foreground/40 hover:text-primary hover:bg-primary/10 transition-all"
                            title={`Manage workspaces for ${member.name}`}
                          >
                            <FolderOpen size={12} />
                          </button>
                        )}
                        {team.role === "admin" && !isSelf && (
                          <button
                            onClick={async () => {
                              setResetBusyUserId(member.userId);
                              setActionError(null);
                              try {
                                const { token } = await createPasswordReset(member.userId);
                                const url = buildResetUrl(token);
                                setResetBanner({ name: member.name, url });
                                try {
                                  await navigator.clipboard.writeText(url);
                                  setResetCopied(true);
                                  setTimeout(() => setResetCopied(false), 2500);
                                } catch {
                                  /* clipboard may be blocked — the banner still shows the link */
                                }
                              } catch (err) {
                                setActionError(err instanceof Error ? err.message : String(err));
                              } finally {
                                setResetBusyUserId(null);
                              }
                            }}
                            disabled={resetBusyUserId === member.userId}
                            className="p-2 rounded-full text-foreground/40 hover:text-warning hover:bg-warning/10 transition-all disabled:opacity-50"
                            title={`Generate a password-reset link for ${member.name}`}
                          >
                            {resetBusyUserId === member.userId ? <Loader2 size={12} className="animate-spin" /> : <KeyRound size={12} />}
                          </button>
                        )}
                        {team.role === "admin" && !isSelf && (
                          <button
                            onClick={async () => {
                              if (!confirm(`Remove ${member.name} from ${team.team.name}?`)) return;
                              try {
                                await removeTeamMember(member.userId);
                                await refresh();
                              } catch (err) {
                                setActionError(err instanceof Error ? err.message : String(err));
                              }
                            }}
                            className="p-2 rounded-full text-foreground/40 hover:text-destructive hover:bg-destructive/10 transition-all"
                            title={`Remove ${member.name}`}
                          >
                            <UserMinus size={12} />
                          </button>
                        )}
                        {isSelf && team.role === "member" && (
                          <button
                            onClick={async () => {
                              if (!confirm("Leave this team?")) return;
                              try {
                                await removeTeamMember(member.userId);
                                await logout();
                              } catch (err) {
                                setActionError(err instanceof Error ? err.message : String(err));
                              }
                            }}
                            className="px-3 py-1.5 rounded-full text-xs text-destructive hover:bg-destructive/10 transition-all"
                          >
                            Leave team
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}
          </>
          ) : tab === "clients" ? (
            <ClientsTab />
          ) : (
            <McpTab />
          )}
        </motion.div>
      </main>

      {workspaceModal && (
        <ManageWorkspacesModal
          userId={workspaceModal.userId}
          userName={workspaceModal.name}
          onClose={() => setWorkspaceModal(null)}
        />
      )}
    </div>
  );
}

// ── Manage Workspaces modal ──────────────────────────────────────────
//
// Per-user × per-brand access control. Loads the brand-list-with-flags
// from /api/team/members/:userId/brands, lets the admin tick/untick each
// brand, and PUTs the full set back on save. Admin targets get a
// "User is an admin — already has full access" state with no checkboxes.
function ManageWorkspacesModal({
  userId,
  userName,
  onClose,
}: {
  userId: string;
  userName: string;
  onClose: () => void;
}) {
  const [loading, setLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [brands, setBrands] = useState<MemberBrandAccess[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Local checkbox state, keyed by brandId. Initialized from the server's
  // hasAccess flags so we can compute a clean diff on save.
  const [checked, setChecked] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await getMemberBrands(userId);
        if (cancelled) return;
        setIsAdmin(data.isAdmin);
        setBrands(data.brands);
        setChecked(Object.fromEntries(data.brands.map((b) => [b.id, b.hasAccess])));
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [userId]);

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      const brandIds = Object.entries(checked).filter(([, v]) => v).map(([k]) => k);
      await setMemberBrands(userId, brandIds);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const selectedCount = Object.values(checked).filter(Boolean).length;
  const totalCount = brands.length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="bg-[#0c0c10] border border-foreground/[0.08] rounded-lg shadow-2xl w-full max-w-md max-h-[80vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-foreground/[0.06]">
          <div>
            <div className="text-sm text-foreground/90 font-semibold">Manage Workspaces</div>
            <div className="text-[13px] text-foreground/40 mt-0.5">
              {userName}
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-full text-foreground/40 hover:text-foreground/80 hover:bg-foreground/[0.05] transition-all"
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {loading ? (
            <div className="flex items-center gap-2 text-[13px] text-foreground/40">
              <Loader2 size={12} className="animate-spin" /> Loading workspaces…
            </div>
          ) : error ? (
            <div className="flex items-start gap-2 p-3 rounded border border-destructive/30 bg-destructive/10 text-[11px] text-destructive">
              <AlertTriangle size={12} className="flex-shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          ) : isAdmin ? (
            <div className="flex items-start gap-2 p-3 rounded border border-warning/30 bg-warning/10 text-[12px] text-warning">
              <Crown size={14} className="flex-shrink-0 mt-0.5 text-warning" />
              <span>
                This user is an <strong>admin</strong> and automatically sees every workspace on
                the team. Demote them to <em>member</em> first if you want to scope their access.
              </span>
            </div>
          ) : brands.length === 0 ? (
            <div className="text-[12px] text-foreground/50">
              No workspaces on this team yet. Create one first, then come back to assign access.
            </div>
          ) : (
            <div className="space-y-1.5">
              {brands.map((b) => (
                <label
                  key={b.id}
                  className="flex items-center gap-3 px-3 py-2.5 rounded border border-foreground/[0.06] bg-foreground/[0.02] hover:border-foreground/[0.12] hover:bg-foreground/[0.04] cursor-pointer transition-all"
                >
                  <input
                    type="checkbox"
                    checked={checked[b.id] ?? false}
                    onChange={(e) =>
                      setChecked((p) => ({ ...p, [b.id]: e.target.checked }))
                    }
                    className="accent-primary w-3.5 h-3.5"
                  />
                  {b.logoUrl ? (
                    <img
                      src={b.logoUrl}
                      alt=""
                      className="w-6 h-6 rounded object-cover bg-foreground/[0.04] border border-foreground/[0.06] flex-shrink-0"
                    />
                  ) : (
                    <div className="w-6 h-6 rounded bg-foreground/[0.04] border border-foreground/[0.06] flex items-center justify-center text-foreground/40 text-[10px] font-medium flex-shrink-0">
                      {b.name.slice(0, 1).toUpperCase()}
                    </div>
                  )}
                  <span className="text-sm text-foreground/85 flex-1 truncate">{b.name}</span>
                </label>
              ))}
            </div>
          )}
        </div>

        {!loading && !error && !isAdmin && brands.length > 0 && (
          <div className="px-5 py-3 border-t border-foreground/[0.06] flex items-center justify-between gap-3">
            <div className="text-[13px] text-foreground/40">
              {selectedCount} of {totalCount} selected
              {selectedCount === 0 && (
                <span className="ml-2 text-warning/80">— user will see no workspaces</span>
              )}
            </div>
            <div className="flex gap-2">
              <button
                onClick={onClose}
                className="px-3 py-1.5 rounded-full border border-foreground/[0.08] text-xs text-foreground/70 hover:border-foreground/[0.15] hover:text-foreground/90 transition-all"
              >
                Cancel
              </button>
              <button
                onClick={handleSave}
                disabled={saving}
                className="px-3 py-1.5 rounded-full bg-primary border border-primary text-xs text-primary-foreground hover:bg-primary/90 hover:border-primary/50 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5"
              >
                {saving ? <Loader2 size={11} className="animate-spin" /> : <Check size={11} />}
                Save
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function RoleBadge({ role }: { role: TeamRole | null }) {
  if (role === "admin") {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border font-mono uppercase tracking-wider text-[10px] bg-warning/15 text-warning border-warning/30">
        <Crown size={10} /> Admin
      </span>
    );
  }
  if (role === "manager") {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border font-mono uppercase tracking-wider text-[10px] bg-primary/15 text-primary border-primary/30">
        <ShieldCheck size={10} /> Manager
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border font-mono uppercase tracking-wider text-[10px] bg-foreground/[0.04] text-foreground/60 border-foreground/[0.08]">
      <Shield size={10} /> Member
    </span>
  );
}

function roleIcon(r: TeamRole) {
  if (r === "admin") return <Crown size={10} className="text-warning" />;
  if (r === "manager") return <ShieldCheck size={10} className="text-primary" />;
  return <Shield size={10} className="text-foreground/60" />;
}

function RoleSelect({ value, onChange }: { value: TeamRole; onChange: (next: TeamRole) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button
        onClick={() => setOpen((p) => !p)}
        className="flex items-center gap-1 px-2 py-1 rounded-full border border-foreground/[0.08] bg-foreground/[0.03] hover:border-foreground/[0.15] text-xs text-foreground/70"
      >
        {roleIcon(value)}
        {value}
        <ChevronDown size={10} />
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-1 z-10 bg-card border border-foreground/[0.08] rounded shadow-xl">
          {(["admin", "manager", "member"] as TeamRole[]).map((r) => (
            <button
              key={r}
              onClick={() => { setOpen(false); if (r !== value) onChange(r); }}
              className={`flex items-center gap-2 px-3 py-1.5 text-xs w-full text-left hover:bg-foreground/[0.04] ${value === r ? "text-primary" : "text-foreground/70"}`}
            >
              {roleIcon(r)}
              {r}
              {value === r && <Check size={10} className="ml-auto" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Clients tab ──────────────────────────────────────────────────────
//
// Admin-only. Lists every brand on the team with two switches:
//   - Client Console: flags the brand as a Done-For-You client, which unlocks
//     the Client Command Center (share links + feedback triage).
//   - Performance: unlocks the Performance dashboard (the menu item shows on
//     every brand, but the page, its API and the background sync stay locked
//     until this is on).
// Driven from BrandContext so toggling immediately reflects in the sidebar nav
// + BrandSwitcher after refreshBrands().
type ClientFlag = "dfy" | "performance";

function FlagSwitch({ on, busy, disabled, onClick, title }: { on: boolean; busy: boolean; disabled: boolean; onClick: () => void; title: string }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      role="switch"
      aria-checked={on}
      aria-label={title}
      title={title}
      className={`relative w-11 h-6 rounded-full transition-colors shrink-0 disabled:opacity-50 ${
        on ? "bg-primary/40 border border-primary/50" : "bg-foreground/[0.06] border border-foreground/[0.1]"
      }`}
    >
      <span
        className={`absolute top-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-foreground transition-all ${
          on ? "left-[22px]" : "left-[3px]"
        } ${busy ? "opacity-60" : ""}`}
      />
      {busy && (
        <Loader2 size={11} className="animate-spin text-foreground absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2" />
      )}
    </button>
  );
}

function ClientsTab() {
  const { brands, refreshBrands } = useBrand();
  const [busy, setBusy] = useState<{ id: string; flag: ClientFlag } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function toggle(brand: Brand, flag: ClientFlag) {
    if (busy) return;
    setBusy({ id: brand.id, flag });
    setError(null);
    try {
      if (flag === "dfy") await setBrandDfyClient(brand.id, !brand.isDfyClient);
      else await setBrandPerformance(brand.id, !brand.performanceEnabled);
      await refreshBrands();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  const dfyCount = brands.filter((b) => b.isDfyClient).length;
  const perfCount = brands.filter((b) => b.performanceEnabled).length;

  return (
    <div className="rounded-lg border border-foreground/[0.08] bg-foreground/[0.02] p-5">
      <div className="flex items-center justify-between mb-4 gap-4">
        <div>
          <div className="text-[10px] font-mono text-foreground/40 uppercase tracking-widest mb-1">
            Brands
          </div>
          <div className="text-sm text-foreground/85">
            {dfyCount} Done-For-You client{dfyCount === 1 ? "" : "s"} · Performance unlocked on {perfCount} of {brands.length}
          </div>
        </div>
        <div className="flex items-center gap-3 text-[10px] font-mono text-primary/70 uppercase tracking-wider shrink-0">
          <span className="w-11 text-center flex flex-col items-center gap-0.5"><Headset size={12} />Console</span>
          <span className="w-11 text-center flex flex-col items-center gap-0.5"><BarChart3 size={12} />Perf.</span>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-[12px] text-destructive flex items-start gap-2 mb-3">
          <AlertTriangle size={14} className="shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {brands.length === 0 ? (
        <div className="text-[12px] text-foreground/50 py-4">
          No brands on this team yet. Create one first, then come back to flag it as a client.
        </div>
      ) : (
        <div className="space-y-2">
          {brands.map((b) => {
            const dfy = Boolean(b.isDfyClient);
            const perf = Boolean(b.performanceEnabled);
            const status = [dfy ? "Done-For-You client" : null, perf ? "Performance unlocked" : null].filter(Boolean).join(" · ");
            return (
              <div
                key={b.id}
                className="flex items-center gap-3 p-3 rounded border border-foreground/[0.06] bg-foreground/[0.02]"
              >
                {b.logoUrl ? (
                  <img
                    src={b.logoUrl}
                    alt=""
                    className="w-8 h-8 rounded object-cover bg-foreground/[0.04] border border-foreground/[0.06] shrink-0"
                  />
                ) : (
                  <div className="w-8 h-8 rounded bg-foreground/[0.04] border border-foreground/[0.06] flex items-center justify-center text-foreground/40 text-[11px] font-medium shrink-0">
                    {b.name.slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <div className="text-sm text-foreground/85 truncate">{b.name}</div>
                  <div className="text-xs mt-0.5">
                    {status ? <span className="text-primary/80">{status}</span> : <span className="text-foreground/30">Standard brand</span>}
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <FlagSwitch
                    on={dfy}
                    busy={busy?.id === b.id && busy.flag === "dfy"}
                    disabled={busy !== null}
                    onClick={() => void toggle(b, "dfy")}
                    title={dfy ? `Disable Client Console for ${b.name}` : `Enable Client Console for ${b.name}`}
                  />
                  <FlagSwitch
                    on={perf}
                    busy={busy?.id === b.id && busy.flag === "performance"}
                    disabled={busy !== null}
                    onClick={() => void toggle(b, "performance")}
                    title={perf ? `Lock Performance for ${b.name}` : `Unlock Performance for ${b.name}`}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      <p className="text-xs text-foreground/30 leading-relaxed mt-4">
        <span className="text-primary/70">Console</span> flags a Done-For-You client and unlocks the Client Console (client share links and feedback triage) for managers and admins.{" "}
        <span className="text-primary/70">Perf.</span> unlocks the Performance dashboard for the brand. Locked brands still show the menu item, with a lock, and their data isn't synced.
      </p>
    </div>
  );
}

function InviteForm({
  brands,
  brandsLoading,
  onCreated,
  onError,
}: {
  brands: Brand[];
  brandsLoading: boolean;
  onCreated: () => void;
  onError: (msg: string) => void;
}) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<TeamRole>("member");
  const [selectedBrandIds, setSelectedBrandIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [createdLink, setCreatedLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim()) return;
    setSubmitting(true);
    try {
      const { invite } = await createTeamInvite({
        email: email.trim().toLowerCase(),
        role,
        brandIds: role === "admin" ? undefined : selectedBrandIds,
      });
      const link = buildInviteUrl(invite.token);
      setCreatedLink(link);
      setEmail("");
      setSelectedBrandIds([]);
      onCreated();
      // Auto-copy so the admin can paste straight into Slack/email/etc.
      try {
        await navigator.clipboard.writeText(link);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } catch {
        // Clipboard rejection is fine — the link is still on screen and
        // there's a Copy button next to it.
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div>
      <form onSubmit={onSubmit}>
        <div className="flex items-end gap-2">
          <div className="flex-1">
            <label className="block text-[10px] font-mono text-foreground/40 uppercase tracking-widest mb-1">Invite by email</label>
            <div className="flex items-center gap-2 rounded border border-foreground/[0.08] bg-foreground/[0.03] px-3 focus-within:border-primary/40 transition-colors">
              <Mail size={12} className="text-foreground/40" />
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="teammate@example.com"
                className="flex-1 bg-transparent py-2 text-sm text-foreground/85 placeholder:text-foreground/25 outline-none"
              />
            </div>
          </div>
          <div>
            <label className="block text-[10px] font-mono text-foreground/40 uppercase tracking-widest mb-1">Role</label>
            <select
              value={role}
              onChange={(e) => {
                setRole(e.target.value as TeamRole);
                if (e.target.value === "admin") setSelectedBrandIds([]);
              }}
              className="bg-foreground/[0.03] border border-foreground/[0.08] rounded-lg px-2 py-2 text-xs text-foreground/85 focus:border-primary/40 focus:outline-none"
            >
              <option value="member">member</option>
              <option value="manager">manager</option>
              <option value="admin">admin</option>
            </select>
          </div>
          <button
            type="submit"
            disabled={!email.trim() || submitting}
            className="px-4 py-2 rounded-full text-xs bg-primary text-primary-foreground border border-primary hover:bg-primary/90 transition-all disabled:opacity-30 disabled:cursor-not-allowed flex items-center gap-1.5"
          >
            {submitting ? <Loader2 size={11} className="animate-spin" /> : <UserPlus size={11} />}
            Send invite
          </button>
        </div>
        {role !== "admin" && (
          <div className="mt-3">
            <label className="block text-[10px] font-mono text-foreground/40 uppercase tracking-widest mb-1.5">
              Workspaces (granted on accept)
            </label>
            {/* Never hide the section silently: an admin who submits while
                brands are still loading (or after a failed load) would
                otherwise assume the feature doesn't exist and send an invite
                with no pre-assignment. */}
            {brandsLoading && brands.length === 0 ? (
              <div className="text-[13px] text-foreground/30">Loading workspaces…</div>
            ) : brands.length === 0 ? (
              <div className="text-[13px] text-foreground/30">No workspaces yet — create one first to pre-assign it.</div>
            ) : (
            <div className="flex flex-wrap gap-1.5">
              {brands.map((b) => {
                const checked = selectedBrandIds.includes(b.id);
                return (
                  <button
                    key={b.id}
                    type="button"
                    aria-pressed={checked}
                    onClick={() =>
                      setSelectedBrandIds((prev) =>
                        checked ? prev.filter((id) => id !== b.id) : [...prev, b.id],
                      )
                    }
                    className={`px-2.5 py-1.5 rounded-full border text-xs transition-all ${
                      checked
                        ? "border-primary/50 bg-primary/15 text-primary"
                        : "border-foreground/[0.08] bg-foreground/[0.03] text-foreground/50 hover:text-foreground/75"
                    }`}
                  >
                    {b.name}
                  </button>
                );
              })}
            </div>
            )}
          </div>
        )}
      </form>
      {createdLink && (
        <div className="mt-3 p-3 rounded border border-ok/30 bg-ok/[0.07]">
          <div className="text-[10px] font-mono text-ok uppercase tracking-widest mb-1.5 flex items-center gap-1.5">
            <Check size={11} /> Invite link generated
            {copied && <span className="text-ok/80 normal-case tracking-normal">(copied to clipboard)</span>}
          </div>
          <div className="flex items-center gap-2">
            <code className="flex-1 text-[13px] text-foreground/70 break-all">{createdLink}</code>
            <button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(createdLink);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                } catch {
                  // ignore
                }
              }}
              className="p-1.5 rounded-full text-foreground/50 hover:text-ok hover:bg-ok/10 transition-all"
            >
              <Copy size={12} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function CopyInviteButton({ token }: { token: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(buildInviteUrl(token));
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          // ignore
        }
      }}
      className="px-2.5 py-1.5 rounded-full text-xs bg-foreground/[0.04] text-foreground/60 border border-foreground/[0.08] hover:bg-foreground/[0.08] hover:text-foreground/80 transition-all flex items-center gap-1.5"
      title="Copy invite link"
    >
      <Copy size={11} /> {copied ? "Copied" : "Copy link"}
    </button>
  );
}
