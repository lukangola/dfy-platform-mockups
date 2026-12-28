import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/NotFound";
import DocsIndexPage from "@/pages/docs/DocsIndexPage";
import CharacterBrollDocsPage from "@/pages/docs/CharacterBrollDocsPage";
import { Route, Switch, Redirect, useLocation } from "wouter";
import { useEffect } from "react";
import { Loader2 } from "lucide-react";
import ErrorBoundary from "./components/ErrorBoundary";
import { AuthProvider, useAuth } from "./contexts/AuthContext";
import { BrandProvider } from "./contexts/BrandContext";
import { ThemeProvider } from "./contexts/ThemeContext";
import WorkspaceLayout from "./components/WorkspaceLayout";
import DashboardPage from "./pages/workspace/DashboardPage";
import ProductsPage from "./pages/workspace/ProductsPage";
import ProductDetailPage from "./pages/workspace/ProductDetailPage";
import BrandInfoPage from "./pages/workspace/BrandInfoPage";
import AppsPage from "./pages/workspace/AppsPage";
import BrollAppPage from "./pages/workspace/BrollAppPage";
import CharacterBrollAppPage from "./pages/workspace/CharacterBrollAppPage";
import SingleSceneAppPage from "./pages/workspace/SingleSceneAppPage";
import StaticAdsAppPage from "./pages/workspace/StaticAdsAppPage";
import StaticAdsIterationsAppPage from "./pages/workspace/StaticAdsIterationsAppPage";
import AssetsPage from "./pages/workspace/AssetsPage";
import MessageTestingAppPage from "./pages/workspace/MessageTestingAppPage";
import CopyEngineAppPage from "./pages/workspace/CopyEngineAppPage";
import ListicleBuilderAppPage from "./pages/workspace/ListicleBuilderAppPage";
import WorkflowsPage from "./pages/workspace/WorkflowsPage";
import DFYWorkflowPage from "./pages/workspace/DFYWorkflowPage";
import ClientConsolePage from "./pages/workspace/ClientConsolePage";
import AdConsolePage from "./pages/workspace/AdConsolePage";
import AdPipelineKanbanAppPage from "./pages/workspace/AdPipelineKanbanAppPage";
import SettingsPage from "./pages/workspace/SettingsPage";
import PerformancePage from "./pages/workspace/PerformancePage";
import RetentionPage from "./pages/workspace/RetentionPage";
import CreativesPage from "./pages/workspace/CreativesPage";
import { AcceptInvitePage, LoginPage, RegisterPage, ResetPasswordPage } from "./pages/AuthPages";
import ClientSharePage from "./pages/ClientSharePage";

/**
 * Gates the workspace behind authentication. While loading the initial /me
 * request we render a small spinner; if the user isn't signed in we
 * redirect to /login. Mounting BrandProvider inside this gate guarantees
 * the brand-fetch only fires for authenticated users — saves spurious 401s
 * in the network tab and prevents the BrandSwitcher flashing empty state
 * during the auth check.
 */
function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const [, navigate] = useLocation();

  useEffect(() => {
    if (!loading && !user) navigate("/login", { replace: true });
  }, [loading, user, navigate]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: "var(--background)", color: "var(--foreground)" }}>
        <div className="flex items-center gap-2 text-foreground/40 text-sm">
          <Loader2 size={14} className="animate-spin" /> Loading workspace...
        </div>
      </div>
    );
  }
  if (!user) return null; // navigate effect will fire — render nothing in the meantime
  return <BrandProvider>{children}</BrandProvider>;
}

function Router() {
  return (
    <Switch>
      {/* Public auth routes — outside the auth gate */}
      <Route path="/login" component={LoginPage} />
      <Route path="/register" component={RegisterPage} />
      <Route path="/accept-invite" component={AcceptInvitePage} />
      <Route path="/reset-password" component={ResetPasswordPage} />

      {/* Public docs — no auth, shareable to anyone. Hand-authored
          per-app walkthroughs live under /docs/<app-slug>. */}
      <Route path="/docs" component={DocsIndexPage} />
      <Route path="/docs/character-broll" component={CharacterBrollDocsPage} />

      {/* Public read-only client share document — token-gated, no auth.
          The operator mints the token from the product page; the client
          opens this URL to review angles/messages/ad copy and (Phase 3)
          leave section-anchored feedback. */}
      <Route path="/share/:token">
        {(params) => <ClientSharePage token={params.token} />}
      </Route>

      {/* Redirect root to workspace products */}
      <Route path="/">
        <Redirect to="/workspace/products" />
      </Route>

      {/* Workspace routes — gated. RequireAuth also mounts BrandProvider. */}
      <Route path="/workspace/dashboard">
        <RequireAuth><WorkspaceLayout><DashboardPage /></WorkspaceLayout></RequireAuth>
      </Route>

      <Route path="/workspace/products">
        <RequireAuth><WorkspaceLayout><ProductsPage /></WorkspaceLayout></RequireAuth>
      </Route>

      {/* Client Console — share links + feedback triage for the active
          DFY brand. The page itself re-checks the manager/admin role and the
          brand's DFY flag, so a hand-typed URL can't bypass the hidden nav. */}
      <Route path="/workspace/console">
        <RequireAuth><WorkspaceLayout><ClientConsolePage /></WorkspaceLayout></RequireAuth>
      </Route>

      {/* Performance — ecom KPI dashboard for the active brand (feature-flagged,
          managers + admins). The page re-checks both the flag and the role. */}
      <Route path="/workspace/performance">
        <RequireAuth><WorkspaceLayout><PerformancePage /></WorkspaceLayout></RequireAuth>
      </Route>

      {/* Retention — repeat purchases, subscriptions and offer economics for the active
          brand. Same gate as Performance (managers + admins, brand unlocked). */}
      <Route path="/workspace/retention">
        <RequireAuth><WorkspaceLayout><RetentionPage /></WorkspaceLayout></RequireAuth>
      </Route>

      {/* Creatives — creative reporting from Meta's ad-level numbers for the active brand.
          Same gate as Performance (managers + admins, brand unlocked). */}
      <Route path="/workspace/creatives">
        <RequireAuth><WorkspaceLayout><CreativesPage /></WorkspaceLayout></RequireAuth>
      </Route>

      {/* Ad Creative Console — competitor/trend research command center for the
          active brand. Managers + admins, ANY brand (no DFY gate). The page
          re-checks the role so a hand-typed URL can't bypass the hidden nav. */}
      <Route path="/workspace/ad-console">
        <RequireAuth><WorkspaceLayout><AdConsolePage /></WorkspaceLayout></RequireAuth>
      </Route>

      <Route path="/workspace/apps/ad-pipeline">
        <RequireAuth><WorkspaceLayout><AdPipelineKanbanAppPage /></WorkspaceLayout></RequireAuth>
      </Route>

      <Route path="/workspace/products/:id">
        {(params) => (
          <RequireAuth><WorkspaceLayout><ProductDetailPage productId={params.id} /></WorkspaceLayout></RequireAuth>
        )}
      </Route>

      <Route path="/workspace/brand">
        <RequireAuth><WorkspaceLayout><BrandInfoPage /></WorkspaceLayout></RequireAuth>
      </Route>

      <Route path="/workspace/apps">
        <RequireAuth><WorkspaceLayout><AppsPage /></WorkspaceLayout></RequireAuth>
      </Route>

      <Route path="/workspace/apps/broll">
        <RequireAuth><WorkspaceLayout><BrollAppPage /></WorkspaceLayout></RequireAuth>
      </Route>

      <Route path="/workspace/apps/character-broll">
        <RequireAuth><WorkspaceLayout><CharacterBrollAppPage /></WorkspaceLayout></RequireAuth>
      </Route>

      <Route path="/workspace/apps/single-scene">
        <RequireAuth><WorkspaceLayout><SingleSceneAppPage /></WorkspaceLayout></RequireAuth>
      </Route>

      <Route path="/workspace/apps/static-ads">
        <RequireAuth><WorkspaceLayout><StaticAdsAppPage /></WorkspaceLayout></RequireAuth>
      </Route>

      <Route path="/workspace/apps/static-ads-iterations">
        <RequireAuth><WorkspaceLayout><StaticAdsIterationsAppPage /></WorkspaceLayout></RequireAuth>
      </Route>

      <Route path="/workspace/apps/message-testing">
        <RequireAuth><WorkspaceLayout><MessageTestingAppPage /></WorkspaceLayout></RequireAuth>
      </Route>

      <Route path="/workspace/apps/copy-engine">
        <RequireAuth><WorkspaceLayout><CopyEngineAppPage /></WorkspaceLayout></RequireAuth>
      </Route>

      <Route path="/workspace/apps/listicle-builder">
        <RequireAuth><WorkspaceLayout><ListicleBuilderAppPage /></WorkspaceLayout></RequireAuth>
      </Route>

      <Route path="/workspace/assets">
        <RequireAuth><WorkspaceLayout><AssetsPage /></WorkspaceLayout></RequireAuth>
      </Route>

      <Route path="/workspace/workflows">
        <RequireAuth><WorkspaceLayout><WorkflowsPage /></WorkspaceLayout></RequireAuth>
      </Route>

      <Route path="/workspace/workflows/dfy">
        <RequireAuth><WorkspaceLayout><DFYWorkflowPage /></WorkspaceLayout></RequireAuth>
      </Route>

      <Route path="/workspace/settings">
        <RequireAuth><WorkspaceLayout><SettingsPage /></WorkspaceLayout></RequireAuth>
      </Route>

      <Route path={"/404"} component={NotFound} />
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider defaultTheme="dark">
        <AuthProvider>
          <TooltipProvider>
            <Toaster />
            <Router />
          </TooltipProvider>
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
