/**
 * The application shell.
 *
 * Wires the whole front end together: the list of screens and the web address
 * each one answers to, and the shared providers every screen sits inside —
 * the selected country, the current role, the emissions data, and the error
 * boundary that catches crashes.
 *
 * Most screens are loaded only when first visited, which keeps the initial page
 * load small.
 */
import { Suspense, useEffect, useRef, type ReactNode } from "react";
import { lazyWithRetry as lazy } from "@/lib/lazy-with-retry";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { ThemeProvider } from "next-themes";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { TopNav } from "@/components/TopNav";
import { Footer } from "@/components/Footer";
import { cn } from "@/lib/utils";
import { ScrollToTopButton } from "@/components/ScrollToTopButton";
import { useAppState, AppStateContext } from "@/hooks/use-app-state";
import { CockpitProvider } from "@/hooks/use-cockpit";
import { CurrentRoleProvider } from "@/hooks/use-current-role";
import { AuthGate } from "@/components/AuthGate";
import { LOGIN_AUTH_ENABLED } from "@/lib/auth-config";
import { CountryGate } from "@/components/CountryGate";
import { CountryProvider } from "@/context/CountryContext";
import { OperatorSessionProvider } from "@/hooks/use-operator-session";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import NotFound from "./pages/NotFound.tsx";
import CountrySelect from "./pages/CountrySelect.tsx";

import Home from "./pages/Home.tsx";
import { routeNeedsEmissions } from "@/lib/route-data";

const ActivityForm = lazy(() => import("./pages/ActivityForm.tsx"));
const ActivityDetail = lazy(() => import("./pages/ActivityDetail.tsx"));
const EmissionsDataProvider = lazy(() => import("@/context/EmissionsDataContext").then((module) => ({ default: module.EmissionsDataProvider })));

// Dashboard pulls in recharts + chart components; lazy-load so the landing
// page bundle stays small and first paint is fast.
const NDCLayer = lazy(() => import("./pages/NDCLayer.tsx"));

// Heavy secondary pages (recharts / mermaid / large data) are code-split so
// they don't bloat the initial bundle and delay first paint + hydration.
const Ai2030Prediction = lazy(() => import("./pages/Ai2030Prediction.tsx"));
const ClimateFinance = lazy(() => import("./pages/ClimateFinance.tsx"));
const PolicyDocuments = lazy(() => import("./pages/PolicyDocuments.tsx"));
const MwpMarketplace = lazy(() => import("./pages/MwpMarketplace.tsx"));
const MwpMarketplaceDeal = lazy(() => import("./pages/MwpMarketplaceDeal.tsx"));
const Documentation = lazy(() => import("./pages/Documentation.tsx"));
const PolicyImpact = lazy(() => import("./pages/PolicyImpact.tsx"));
const PolicyDocumentView = lazy(() => import("./pages/PolicyDocumentView.tsx"));

const MapExplorer = lazy(() => import("./pages/MapExplorer.tsx"));
const DistrictTranslator = lazy(() => import("./pages/DistrictTranslator.tsx"));
const SectorClassification = lazy(() => import("./pages/SectorClassification.tsx"));
const ClassificationArchive = lazy(() => import("./pages/ClassificationArchive.tsx"));
const ScenarioAnalysis = lazy(() => import("./pages/ScenarioAnalysis.tsx"));
const DataIngestion = lazy(() => import("./pages/DataIngestion.tsx"));
const OurData = lazy(() => import("./pages/OurData.tsx"));
const Questions = lazy(() => import("./pages/Questions.tsx"));
const FieldReport = lazy(() => import("./pages/FieldReport.tsx"));
const CheckReports = lazy(() => import("./pages/CheckReports.tsx"));
const MyWork = lazy(() => import("./pages/MyWork.tsx"));
const Auth = lazy(() => import("./pages/Auth.tsx"));
const StrategyLibrary = lazy(() => import("./pages/StrategyLibrary.tsx"));
const ExecutiveOverview = lazy(() => import("./pages/ExecutiveOverview.tsx"));
const DeliveryAccountability = lazy(() => import("./pages/DeliveryAccountability.tsx"));
const EvidenceMRV = lazy(() => import("./pages/EvidenceMRV.tsx"));
const FinanceInvestment = lazy(() => import("./pages/FinanceInvestment.tsx"));
const RiskLayout = lazy(() => import("./pages/risk/RiskLayout.tsx"));
const RiskOverview = lazy(() => import("./pages/risk/RiskOverview.tsx"));
const RiskMap = lazy(() => import("./pages/risk/RiskMap.tsx"));
const RiskScreening = lazy(() => import("./pages/risk/RiskScreening.tsx"));
const RiskDrilldown = lazy(() => import("./pages/risk/RiskDrilldown.tsx"));
const Overview = lazy(() => import("./pages/Overview.tsx"));
const TenfoldLayer = lazy(() => import("./pages/TenfoldLayer.tsx"));
const NDPIVLayer = lazy(() => import("./pages/NDPIVLayer.tsx"));
const Vision2040 = lazy(() => import("./pages/Vision2040.tsx"));
const AFOLUmrv = lazy(() => import("./pages/AFOLUmrv.tsx"));
const KPIsProxies = lazy(() => import("./pages/KPIsProxies.tsx"));
const OwnershipFocals = lazy(() => import("./pages/OwnershipFocals.tsx"));
const Projections = lazy(() => import("./pages/Projections.tsx"));
const InvestmentTemplates = lazy(() => import("./pages/InvestmentTemplates.tsx"));
const ExportsAPI = lazy(() => import("./pages/ExportsAPI.tsx"));
const Admin = lazy(() => import("./pages/Admin.tsx"));
const Indicators = lazy(() => import("./pages/Indicators.tsx"));
const Interlinkages = lazy(() => import("./pages/Interlinkages.tsx"));
const CausalChains = lazy(() => import("./pages/CausalChains.tsx"));
const ProjectCheck = lazy(() => import("./pages/ProjectCheck.tsx"));
const FinancialFlow = lazy(() => import("./pages/FinancialFlow.tsx"));
const CostEffectiveness = lazy(() => import("./pages/CostEffectiveness.tsx"));
const InstitutionalMap = lazy(() => import("./pages/InstitutionalMap.tsx"));

/**
 * Data-fetching defaults for the whole app.
 *
 * Emissions figures are published annually and the API already caches them, so
 * re-requesting them constantly costs the visitor time and mobile data while
 * never changing what is on screen. These defaults apply wherever a query does
 * not set its own:
 *
 *  - staleTime 5 min: reuse what we already have rather than refetching on
 *    every navigation back to a screen.
 *  - no refetch on window focus: switching tabs and back should not reload the
 *    dashboard — the previous default made it flicker and re-fetch.
 *  - one retry: a genuine outage should surface quickly as an error the user can
 *    see, not after three silent attempts.
 */
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000,
      gcTime: 30 * 60 * 1000,
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      retry: 1,
    },
  },
});

function RouteFallback() {
  return (
    <div role="status" aria-live="polite" className="mx-auto flex min-h-[12rem] max-w-6xl items-center p-6 sm:p-10">
      <p className="border-l-4 border-primary pl-4 text-base text-foreground">Loading page…</p>
    </div>
  );
}

function LazyPage({ children }: { children: ReactNode }) {
  return <Suspense fallback={<RouteFallback />}>{children}</Suspense>;
}

function PageData({ pathname, children }: { pathname: string; children: ReactNode }) {
  return routeNeedsEmissions(pathname)
    ? <LazyPage><EmissionsDataProvider>{children}</EmissionsDataProvider></LazyPage>
    : children;
}

function ProtectedShell() {
  const state = useAppState();
  const location = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  const previousPath = useRef(location.pathname);
  useEffect(() => {
    if (previousPath.current !== location.pathname) {
      mainRef.current?.scrollTo({ top: 0 });
      mainRef.current?.focus({ preventScroll: true });
      previousPath.current = location.pathname;
    }
  }, [location.pathname]);
  return (
    <AppStateContext.Provider value={state}>
      <CockpitProvider>
          <div data-app-shell className="h-dvh flex flex-col w-full relative bg-background">
            <TopNav />
            <main ref={mainRef} id="main-content" tabIndex={-1} className="flex-1 min-h-0 min-w-0 overflow-auto relative z-10 outline-none">
                <ErrorBoundary key={location.pathname} label="Page">
                {/* Keyed wrapper remounts page content on route change.
                    No crossfade here: fading heavy pages (e.g. the GL map) on
                    every navigation caused a visible flash/flicker. */}
                <div key={location.pathname} className={cn("h-full", location.pathname !== "/map" && location.pathname !== "/district-translator" && "page-enter")}>
                <PageData pathname={location.pathname}>
                <Routes>
                  {/* Main */}
                  <Route path="/" element={<Home />} />
                  <Route path="/dashboard" element={<LazyPage><NDCLayer /></LazyPage>} />
                  <Route path="/library" element={<LazyPage><StrategyLibrary /></LazyPage>} />
                  <Route path="/my-work" element={<LazyPage><MyWork /></LazyPage>} />
                  <Route path="/activities/new" element={<LazyPage><ActivityForm /></LazyPage>} />
                  <Route path="/activities/:id/edit" element={<LazyPage><ActivityForm /></LazyPage>} />
                  <Route path="/activities/:id" element={<LazyPage><ActivityDetail /></LazyPage>} />

                  {/* Cockpit / Advanced */}
                  <Route path="/executive" element={<LazyPage><ExecutiveOverview /></LazyPage>} />
                  <Route path="/delivery" element={<LazyPage><DeliveryAccountability /></LazyPage>} />
                  <Route path="/evidence" element={<LazyPage><EvidenceMRV /></LazyPage>} />
                  <Route path="/finance" element={<LazyPage><FinanceInvestment /></LazyPage>} />
                  <Route path="/ingest" element={<LazyPage><DataIngestion /></LazyPage>} />
                  <Route path="/our-data" element={<LazyPage><OurData /></LazyPage>} />
                  <Route path="/questions" element={<LazyPage><Questions /></LazyPage>} />
                  <Route path="/report" element={<LazyPage><FieldReport /></LazyPage>} />
                  <Route path="/check" element={<LazyPage><CheckReports /></LazyPage>} />
                  <Route path="/ai-2030" element={<LazyPage><Ai2030Prediction /></LazyPage>} />
                  <Route path="/climate-finance" element={<LazyPage><ClimateFinance /></LazyPage>} />
                  <Route path="/documents" element={<LazyPage><PolicyDocuments /></LazyPage>} />
                  <Route path="/documents/view" element={<LazyPage><PolicyDocumentView /></LazyPage>} />
                  <Route path="/mwp-marketplace" element={<LazyPage><MwpMarketplace /></LazyPage>} />
                  <Route path="/mwp-marketplace/:id" element={<LazyPage><MwpMarketplaceDeal /></LazyPage>} />
                  <Route path="/policy-impact" element={<LazyPage><PolicyImpact /></LazyPage>} />
                  <Route path="/map" element={<LazyPage><MapExplorer /></LazyPage>} />
                  <Route path="/district-translator" element={<LazyPage><DistrictTranslator /></LazyPage>} />
                  <Route path="/sector-classification" element={<LazyPage><SectorClassification /></LazyPage>} />
                  <Route path="/sector-classification/archive" element={<LazyPage><ClassificationArchive /></LazyPage>} />
                  <Route path="/scenario-analysis" element={<LazyPage><ScenarioAnalysis /></LazyPage>} />
                  <Route path="/docs" element={<LazyPage><Documentation /></LazyPage>} />

                  {/* Climate Risk & Vulnerability */}
                  <Route path="/risk" element={<LazyPage><RiskLayout /></LazyPage>}>
                    <Route index element={<LazyPage><RiskOverview /></LazyPage>} />
                    <Route path="map" element={<LazyPage><RiskMap /></LazyPage>} />
                    <Route path="screening" element={<LazyPage><RiskScreening /></LazyPage>} />
                    <Route path="drilldown" element={<LazyPage><RiskDrilldown /></LazyPage>} />
                  </Route>

                  <Route path="/legacy-overview" element={<LazyPage><Overview /></LazyPage>} />
                  <Route path="/ndc" element={<LazyPage><NDCLayer /></LazyPage>} />
                  <Route path="/indicators" element={<LazyPage><Indicators /></LazyPage>} />
                  <Route path="/interlinkages" element={<LazyPage><Interlinkages /></LazyPage>} />
                  <Route path="/causal-chains" element={<LazyPage><CausalChains /></LazyPage>} />
                  <Route path="/project-check" element={<LazyPage><ProjectCheck /></LazyPage>} />
                  <Route path="/tenfold" element={<LazyPage><TenfoldLayer /></LazyPage>} />
                  <Route path="/ndp-iv" element={<LazyPage><NDPIVLayer /></LazyPage>} />
                  <Route path="/vision-2040" element={<LazyPage><Vision2040 /></LazyPage>} />
                  <Route path="/afolu-mrv" element={<LazyPage><AFOLUmrv /></LazyPage>} />
                  <Route path="/kpis" element={<LazyPage><KPIsProxies /></LazyPage>} />
                  <Route path="/ownership" element={<LazyPage><OwnershipFocals /></LazyPage>} />
                  <Route path="/projections" element={<LazyPage><Projections /></LazyPage>} />
                  <Route path="/investment" element={<LazyPage><InvestmentTemplates /></LazyPage>} />
                  <Route path="/exports" element={<LazyPage><ExportsAPI /></LazyPage>} />
                  <Route path="/admin" element={<LazyPage><Admin /></LazyPage>} />
                  <Route path="/financial-flow" element={<LazyPage><FinancialFlow /></LazyPage>} />
                  <Route path="/cost-effectiveness" element={<LazyPage><CostEffectiveness /></LazyPage>} />
                  <Route path="/institutional-map" element={<LazyPage><InstitutionalMap /></LazyPage>} />

                  <Route path="*" element={<NotFound />} />
                </Routes>
                </PageData>
                </div>
                </ErrorBoundary>
              </main>
            <div className="relative z-30 shrink-0">
              <ScrollToTopButton />
            </div>
            <Footer />
          </div>
      </CockpitProvider>
    </AppStateContext.Provider>
  );
}

const App = () => (
  <ErrorBoundary>
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false}>
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <CountryProvider>
          <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, "") || "/"}>
            {/* Tracks whether importing is unlocked on this device. Wrapped
                around the router so the state survives navigation between the
                import tabs. */}
            <OperatorSessionProvider>
            <CurrentRoleProvider>
              <Routes>
                <Route path="/auth" element={LOGIN_AUTH_ENABLED ? <LazyPage><Auth /></LazyPage> : <Navigate to="/select-country" replace />} />
                <Route
                  path="/select-country"
                  element={
                    <AuthGate>
                      <CountrySelect />
                    </AuthGate>
                  }
                />
                <Route
                  path="/emissions-map"
                  element={
                    <AuthGate>
                      <main className="h-dvh min-w-0 bg-background">
                        <ErrorBoundary label="Emissions map">
                          <LazyPage><MapExplorer mapOnly /></LazyPage>
                        </ErrorBoundary>
                      </main>
                    </AuthGate>
                  }
                />
                <Route
                  path="/*"
                  element={
                    <AuthGate>
                      <CountryGate>
                        <ProtectedShell />
                      </CountryGate>
                    </AuthGate>
                  }
                />
              </Routes>
            </CurrentRoleProvider>
            </OperatorSessionProvider>
          </BrowserRouter>
        </CountryProvider>
      </TooltipProvider>
    </QueryClientProvider>
    </ThemeProvider>
  </ErrorBoundary>
);

export default App;
