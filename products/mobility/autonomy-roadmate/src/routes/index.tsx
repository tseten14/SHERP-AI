import { ClientOnly, createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  AlertTriangle,
  ArrowDownUp,
  ArrowRight,
  BarChart3,
  Bookmark,
  Check,
  ChevronRight,
  Clock3,
  FlaskConical,
  Gauge,
  Layers3,
  Loader2,
  LocateFixed,
  MapPin,
  Navigation,
  PanelLeftClose,
  Pin,
  Plus,
  Route as RouteIcon,
  Save,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import type { User } from "@supabase/supabase-js";
import {
  CITIES,
  DEFAULT_SCENARIO,
  PROFILE_WEIGHTS,
  scoreCandidates,
  type AvRoute,
  type LatLng,
  type ProfileId,
  type RouteWeights,
  type Scenario,
  type WeightKey,
} from "@/lib/av";
import {
  computeExperimentationStatistics,
  summarizeExperimentation,
  type ExperimentationStatistics,
  type ExperimentOptions,
} from "@/lib/experimentation-statistics";
import { annArborRoutes, exampleTrip } from "@/lib/ann-arbor";
import type { Basemap, Layer } from "@/components/AvMap";
import { Link } from "@tanstack/react-router";
import { Download, Keyboard, BookOpen, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Slider } from "@/components/ui/slider";
import { Skeleton } from "@/components/ui/skeleton";
import { PlaceSearch, type Place } from "@/components/PlaceSearch";
import { onWorkspaceCenter } from "@/lib/workspace-center";
import { accountsConfigured, supabase } from "@/integrations/supabase/client";
import {
  assessRoute,
  deleteWorkspaceItem,
  explainRoute,
  listWorkspace,
  saveAssessment,
  saveRoutingProfile,
  submitReport,
} from "@/lib/platform.functions";

const ExperimentCharts = lazy(() => import("@/components/LabExperimentCharts"));
const ScenarioSensitivityPanel = lazy(() =>
  import("@/components/LabExperimentCharts").then((module) => ({
    default: module.ScenarioSensitivityPanel,
  })),
);
const AvMap = lazy(() => import("@/components/AvMap"));
export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Autonomy-Roadmate | Route choice experiments" },
      {
        name: "description",
        content:
          "Compare routes and test how travel time and data quality influence simulated route choices.",
      },
      { property: "og:title", content: "Autonomy-Roadmate | Route choice experiments" },
      {
        property: "og:description",
        content:
          "A map-first route and roadway data-quality workspace for autonomous-vehicle teams.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

const city = CITIES["NYC"];
const start: Place = {
  label: city?.fromLabel ?? "Lower Manhattan",
  point: city?.from ?? [40.7128, -74.006],
};
const end: Place = {
  label: city?.toLabel ?? "Times Square",
  point: city?.to ?? [40.758, -73.9855],
};
const WEIGHT_LABELS: Record<WeightKey, string> = {
  time: "Travel time",
  distance: "Distance",
  geometry: "Simple geometry",
  confidence: "Data confidence",
  freshness: "Freshness",
  conditions: "Conditions",
  predictability: "Predictability",
};
const PROFILES: { id: ProfileId; name: string; description: string; icon: typeof ShieldCheck }[] = [
  { id: "balanced", name: "Balanced", description: "Time, data, and shape", icon: Gauge },
  {
    id: "conservative",
    name: "Conservative",
    description: "Prefer known roads",
    icon: ShieldCheck,
  },
  { id: "data-rich", name: "Data-rich", description: "Prioritize sample quality", icon: Activity },
  {
    id: "low-complexity",
    name: "Low-complexity",
    description: "Fewer turns, simpler shape",
    icon: RouteIcon,
  },
  { id: "custom", name: "Custom", description: "Your weighted model", icon: SlidersHorizontal },
];
type WorkspaceTab = "plan" | "lab" | "scenario" | "saved" | "reports";
type Snapshot = {
  version?: number;
  from: Place;
  to: Place;
  routes: AvRoute[];
  selectedId: string | null;
  profile?: ProfileId;
  weights?: RouteWeights;
  scenario?: Scenario;
  pinnedIds?: string[];
  departHour?: number | null;
  experiment?: ExperimentOptions;
  isExample?: boolean;
};

function Index() {
  const [from, setFrom] = useState(start),
    [to, setTo] = useState(end),
    [mapped, setMapped] = useState({ from: start, to: end });
  const [rawRoutes, setRawRoutes] = useState<AvRoute[]>([]),
    [selectedId, setSelectedId] = useState<string | null>(null),
    [segmentId, setSegmentId] = useState<string | null>(null);
  const [tab, setTab] = useState<WorkspaceTab>("plan"),
    [profile, setProfile] = useState<ProfileId>("balanced");
  const [weights, setWeights] = useState<RouteWeights>(PROFILE_WEIGHTS.balanced),
    [scenario, setScenario] = useState<Scenario>(DEFAULT_SCENARIO);
  const [experiment, setExperiment] = useState<ExperimentOptions>({});
  const [isExample, setIsExample] = useState(false);
  const assessmentRequest = useRef(0);
  const [departHour, setDepartHour] = useState<number | null>(null);
  const [printedAt, setPrintedAt] = useState("");
  useEffect(() => setPrintedAt(new Date().toLocaleString()), []);
  const [pinnedIds, setPinnedIds] = useState<string[]>([]),
    [compareOpen, setCompareOpen] = useState(false),
    [profileOpen, setProfileOpen] = useState(false);
  const [layer, setLayer] = useState<Layer>("confidence"),
    [hazards, setHazards] = useState(true),
    [sidebarOpen, setSidebarOpen] = useState(true),
    [basemap, setBasemap] = useState<Basemap>("streets"),
    [keysOpen, setKeysOpen] = useState(false);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [user, setUser] = useState<User | null>(null);
  const [reportPoint, setReportPoint] = useState<LatLng | null>(null),
    [picking, setPicking] = useState(false),
    [focusPoint, setFocusPoint] = useState<LatLng | null>(null),
    [recenter, setRecenter] = useState(0);
  useEffect(() => onWorkspaceCenter((lat, lon) => setFocusPoint([lat, lon])), []);
  const [kind, setKind] = useState<
      "Missing road data" | "Construction" | "Road closure" | "Lane markings" | "Other hazard"
    >("Missing road data"),
    [detail, setDetail] = useState(""),
    [writing, setWriting] = useState(false);
  const assess = useServerFn(assessRoute),
    workspaceFn = useServerFn(listWorkspace),
    save = useServerFn(saveAssessment),
    saveProfile = useServerFn(saveRoutingProfile),
    report = useServerFn(submitReport),
    remove = useServerFn(deleteWorkspaceItem);
  const queryClient = useQueryClient();
  const workspace = useQuery({
    queryKey: ["workspace", user?.id],
    queryFn: () => workspaceFn(),
    enabled: Boolean(user),
  });
  useEffect(() => {
    if (!accountsConfigured) return;
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (["INITIAL_SESSION", "SIGNED_IN", "SIGNED_OUT", "USER_UPDATED"].includes(event))
        setUser(session?.user ?? null);
    });
    return () => data.subscription.unsubscribe();
  }, []);
  const routes = useMemo(
    () => scoreCandidates(rawRoutes, profile, weights, scenario, departHour ?? undefined),
    [rawRoutes, profile, weights, scenario, departHour],
  );
  const pinned = routes.filter((route) => pinnedIds.includes(route.id));
  useEffect(() => {
    if (routes.length && (!selectedId || routes.find((route) => route.id === selectedId)?.excluded))
      setSelectedId(routes.find((route) => !route.excluded)?.id ?? null);
  }, [routes, selectedId]);
  // Run the trial matrix only for panels that consume its results.
  const inLab = tab === "lab";
  const needsStats = inLab || tab === "scenario";
  const experimentationStats = useMemo(
    () =>
      needsStats && rawRoutes.length
        ? computeExperimentationStatistics(
            rawRoutes,
            profile,
            weights,
            scenario,
            departHour ?? undefined,
            experiment,
          )
        : null,
    [needsStats, rawRoutes, profile, weights, scenario, departHour, experiment],
  );
  const mapPair = inLab ? experimentationStats?.pair : undefined;
  const displayId =
    mapPair && selectedId !== mapPair.left && selectedId !== mapPair.right
      ? mapPair.left
      : selectedId;
  const selected =
    routes.find((route) => route.id === displayId && !route.excluded) ??
    routes.find((route) => !route.excluded);
  const segment = !mapPair ? selected?.segments.find((item) => item.id === segmentId) : undefined;
  function inspectRoute(id: string) {
    if (mapPair && id !== mapPair.left && id !== mapPair.right) {
      setExperiment({ ...experiment, pair: [mapPair.left, id] });
    }
    setSelectedId(id);
    setSegmentId(null);
  }
  const experimentationSummary = useMemo(
    () => summarizeExperimentation(experimentationStats),
    [experimentationStats],
  );
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (
        event.defaultPrevented ||
        event.isComposing ||
        target?.closest('input, textarea, select, [role="dialog"]') ||
        target?.isContentEditable
      )
        return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === "/") {
        event.preventDefault();
        setTab("plan");
        setSidebarOpen(true);
        window.setTimeout(
          () => document.querySelector<HTMLInputElement>(".place-input")?.focus(),
          30,
        );
      } else if (key === "l") openPanel("lab");
      else if (key === "s") openPanel("scenario");
      else if (key === "p") openPanel("plan");
      else if (key === "c") {
        if (pinnedIds.length) setCompareOpen(true);
      } else if (key === "f") {
        setFocusPoint(null);
        setRecenter((value) => value + 1);
      } else if (key === "?") setKeysOpen(true);
      else if (/^[1-6]$/.test(key)) {
        const route = routes.filter((item) => !item.excluded)[Number(key) - 1];
        if (route) {
          if (mapPair && route.id !== mapPair.left && route.id !== mapPair.right) {
            setExperiment((current) => ({ ...current, pair: [mapPair.left, route.id] }));
          }
          setSelectedId(route.id);
          setSegmentId(null);
        }
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [routes, pinnedIds.length, mapPair]);
  function loadExampleTrip() {
    assessmentRequest.current++;
    setBusy(false);
    setError("");
    setFrom(exampleTrip.from);
    setTo(exampleTrip.to);
    setMapped(exampleTrip);
    setRawRoutes(annArborRoutes());
    setIsExample(true);
    setSelectedId("A");
    setPinnedIds([]);
    setSegmentId(null);
    setFocusPoint(null);
    setDepartHour(null);
    setScenario(DEFAULT_SCENARIO);
    setExperiment({ pair: ["A", "F"] });
    chooseProfile("balanced");
    openPanel("lab");
  }
  async function analyze(origin = from, destination = to) {
    const request = ++assessmentRequest.current;
    setBusy(true);
    setError("");
    setSegmentId(null);
    setPinnedIds([]);
    try {
      const result = await assess({
        data: {
          from: origin.point,
          to: destination.point,
          profile,
          weights,
          scenario: DEFAULT_SCENARIO,
        },
      });
      if (request !== assessmentRequest.current) return;
      if (!result.length)
        throw new Error("No road-following routes found. Try different locations.");
      setRawRoutes(result);
      setIsExample(false);
      setExperiment({});
      // Segment IDs are local to a trip. A closure on A1 must not transfer to a new trip.
      setScenario((prev) => ({ ...prev, closedSegmentIds: [] }));

      setSelectedId(result.find((route) => !route.excluded)?.id ?? null);
      setMapped({ from: origin, to: destination });
      setFocusPoint(null);
      setTab((current) => (current === "lab" ? "lab" : "plan"));
    } catch (cause) {
      if (request !== assessmentRequest.current) return;
      setError(cause instanceof Error ? cause.message : "Assessment failed. Please try again.");
    } finally {
      if (request === assessmentRequest.current) setBusy(false);
    }
  }
  // Load only the initial trip, including when Strict Mode replays effects.
  // Editing controls must not issue another assessment until explicitly requested.
  const initialAssessment = useRef<typeof analyze | null>(analyze);
  useEffect(() => {
    void initialAssessment.current?.(start, end);
    initialAssessment.current = null;
  }, []);
  function openPanel(view: WorkspaceTab) {
    setTab(view);
    document.getElementById("assessment-panel")?.scrollTo({ top: 0 });
    setSidebarOpen(true);
    if (window.matchMedia("(max-width:760px)").matches) {
      requestAnimationFrame(() =>
        document.getElementById("assessment-panel")?.scrollIntoView({ block: "start" }),
      );
    }
  }
  function chooseProfile(id: ProfileId) {
    setProfile(id);
    if (id !== "custom") setWeights(PROFILE_WEIGHTS[id]);
  }
  function togglePin(id: string) {
    setPinnedIds((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : current.length < 4
          ? [...current, id]
          : current,
    );
  }
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["workspace"] });
  async function saveCurrent() {
    if (!user) {
      toast.message("Cloud save is not available without a connected account.");
      return;
    }
    setWriting(true);
    try {
      await save({
        data: {
          title: `${mapped.from.label.split(",")[0]} → ${mapped.to.label.split(",")[0]}`,
          snapshot: JSON.stringify({
            version: 3,
            experiment,
            departHour,
            isExample,
            mapped,
            from: mapped.from,
            to: mapped.to,
            routes: rawRoutes,
            selectedId,
            profile,
            weights,
            scenario,
            pinnedIds,
          }),
        },
      });
      await refresh();
      toast.success("Reproducible assessment saved");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Save failed");
    } finally {
      setWriting(false);
    }
  }
  function openSaved(raw: unknown) {
    const snapshot = raw as Snapshot;
    if (!snapshot.from?.point || !snapshot.to?.point || !Array.isArray(snapshot.routes)) {
      toast.error("This assessment cannot be opened");
      return;
    }
    assessmentRequest.current++;
    setBusy(false);
    setError("");
    setExperiment(snapshot.experiment ?? {});
    setDepartHour(snapshot.departHour ?? null);
    setIsExample(snapshot.isExample === true);
    setFocusPoint(null);
    setSegmentId(null);
    setFrom(snapshot.from);
    setTo(snapshot.to);
    setMapped({ from: snapshot.from, to: snapshot.to });
    setRawRoutes(snapshot.routes);
    setSelectedId(snapshot.selectedId);
    setProfile(snapshot.profile ?? "balanced");
    setWeights(snapshot.weights ?? PROFILE_WEIGHTS.balanced);
    setScenario(snapshot.scenario ?? DEFAULT_SCENARIO);
    setPinnedIds(snapshot.pinnedIds ?? []);
    setTab("plan");
  }
  async function deleteItem(
    table: "assessments" | "road_reports" | "routing_profiles",
    id: string,
  ) {
    try {
      await remove({ data: { table, id } });
      await refresh();
      toast.success("Deleted");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Delete failed");
    }
  }
  function beginReport() {
    if (!user) {
      toast.message("Private road reports require a connected account.");
      return;
    }
    setPicking(true);
    toast("Select the location on the map");
  }

  return (
    <div className="command-shell">
      <header className="command-header">
        {/* Standalone only. The workspace header already names this tool. */}
        {import.meta.env.BASE_URL === "/" && window.self === window.top && (
          <div className="brand-lockup">
            <img
              className="brand-symbol"
              src={import.meta.env.BASE_URL + "favicon.svg"}
              alt=""
              width={28}
              height={28}
            />
            <div>
              <strong>Autonomy-Roadmate</strong>
              <span>Route experiments</span>
            </div>
          </div>
        )}
        <div className="source-status">
          <span className="live-dot" />
          <span>{isExample ? "Ann Arbor · OSRM snapshot" : "OpenStreetMap roads"}</span>
          <span className="status-divider" />
          <span className="sample-status">Sample quality model</span>
        </div>
        <div className="header-actions">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Keyboard shortcuts"
            title="Keyboard shortcuts (?)"
            onClick={() => setKeysOpen(true)}
          >
            <Keyboard />
          </Button>
          <Button
            asChild
            variant="ghost"
            className="header-link"
            aria-label="Methodology"
            title="Methodology"
          >
            <Link to="/methodology">
              <BookOpen />
              Methodology
            </Link>
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Toggle analysis panel"
            aria-expanded={sidebarOpen}
            aria-controls="assessment-panel"
            onClick={() => setSidebarOpen((value) => !value)}
          >
            <PanelLeftClose />
          </Button>
        </div>
      </header>
      <main
        className={`command-workspace ${inLab ? "experiment-open" : ""} ${sidebarOpen ? "" : "panel-collapsed"}`}
      >
        <nav className="command-rail" aria-label="Workspace views">
          <Rail
            icon={<RouteIcon />}
            label="Plan"
            active={tab === "plan"}
            onClick={() => openPanel("plan")}
          />
          <Rail
            icon={<FlaskConical />}
            label="Lab"
            active={tab === "lab"}
            onClick={() => openPanel("lab")}
          />
          <Rail
            icon={<Zap />}
            label="Scenario"
            active={tab === "scenario"}
            onClick={() => openPanel("scenario")}
          />
          <Rail
            icon={<Bookmark />}
            label="Saved"
            active={tab === "saved"}
            onClick={() => openPanel("saved")}
          />
          <Rail
            icon={<MapPin />}
            label="Reports"
            active={tab === "reports"}
            onClick={() => openPanel("reports")}
          />
        </nav>
        <aside
          id="assessment-panel"
          className="analysis-panel"
          inert={!sidebarOpen}
          aria-label="Route analysis"
        >
          {tab === "plan" && (
            <PlanPanel
              from={from}
              to={to}
              setFrom={setFrom}
              setTo={setTo}
              profile={profile}
              chooseProfile={chooseProfile}
              routes={routes}
              selectedId={selected?.id ?? null}
              onSelect={(id) => {
                setSelectedId(id);
                setSegmentId(null);
              }}
              pinnedIds={pinnedIds}
              togglePin={togglePin}
              busy={busy}
              error={error}
              analyze={analyze}
              saveCurrent={saveCurrent}
              writing={writing}
              openCustom={() => setProfileOpen(true)}
              openLab={() => openPanel("lab")}
              example={loadExampleTrip}
            />
          )}
          {inLab && (
            <LabPanel
              routes={routes}
              profile={profile}
              chooseProfile={chooseProfile}
              options={experiment}
              setOptions={setExperiment}
              onSelect={(id) => {
                setSelectedId(id);
                setSegmentId(null);
              }}
              onInspect={(id) => {
                inspectRoute(id);
                if (window.matchMedia("(max-width:760px)").matches)
                  document.querySelector(".map-stage")?.scrollIntoView({ block: "center" });
              }}
              experimentationStats={experimentationStats}
              experimentationSummary={experimentationSummary}
              trip={mapped}
              busy={busy}
              error={error}
              isExample={isExample}
              example={loadExampleTrip}
              onPlan={() => openPanel("plan")}
              onScenario={() => openPanel("scenario")}
            />
          )}
          {tab === "scenario" && (
            <ScenarioPanel
              scenario={scenario}
              setScenario={setScenario}
              routes={routes}
              onClear={() => {
                setScenario(DEFAULT_SCENARIO);
                setDepartHour(null);
              }}
              departHour={departHour}
              setDepartHour={setDepartHour}
              experimentationStats={experimentationStats}
            />
          )}
          {(tab === "saved" || tab === "reports") && (
            <WorkspacePanel
              tab={tab}
              user={user}
              loading={workspace.isPending}
              assessments={workspace.data?.assessments ?? []}
              reports={workspace.data?.reports ?? []}
              onOpen={openSaved}
              onDelete={deleteItem}
              onFocus={setFocusPoint}
              onReport={beginReport}
            />
          )}
          <div className="model-disclaimer">
            <ShieldCheck />
            <span>Quality and hazards are simulated. Verify road conditions independently.</span>
          </div>
        </aside>
        <section className="map-stage" aria-label="Autonomous route assessment map">
          <ClientOnly fallback={<MapSkeleton />}>
            <Suspense fallback={<MapSkeleton />}>
              <AvMap
                routes={routes}
                selectedId={selected?.id ?? null}
                layer={layer}
                showHazards={hazards}
                from={mapped.from.point}
                to={mapped.to.point}
                onSelectRoute={inspectRoute}
                pair={mapPair ?? null}
                onSelectSegment={setSegmentId}
                reports={workspace.data?.reports ?? []}
                picking={picking}
                onPick={(point) => {
                  setPicking(false);
                  setReportPoint(point);
                }}
                focusPoint={focusPoint}
                recenter={recenter}
                basemap={basemap}
              />
            </Suspense>
          </ClientOnly>
          <div className="map-topbar">
            {mapPair ? (
              <div className="choice-map-key">
                {[mapPair.left, mapPair.right].map((id) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={selected?.id === id}
                    onClick={() => inspectRoute(id)}
                  >
                    Route {id}
                  </button>
                ))}
              </div>
            ) : (
              <>
                <div className="map-mode">
                  <Layers3 />
                  {(["confidence", "freshness"] as Layer[]).map((item) => (
                    <Button
                      key={item}
                      variant="ghost"
                      className={layer === item ? "active" : ""}
                      aria-pressed={layer === item}
                      onClick={() => setLayer(item)}
                    >
                      {item}
                    </Button>
                  ))}
                </div>
                <Button
                  variant="outline"
                  className={hazards ? "tool-active" : ""}
                  aria-pressed={hazards}
                  onClick={() => setHazards((value) => !value)}
                >
                  <AlertTriangle />
                  Hazards
                </Button>
              </>
            )}
            <div className="map-styles" role="group" aria-label="Map style">
              {(["streets", "night", "satellite"] as Basemap[]).map((item) => (
                <Button
                  key={item}
                  variant="ghost"
                  className={basemap === item ? "active" : ""}
                  aria-pressed={basemap === item}
                  onClick={() => setBasemap(item)}
                >
                  {item}
                </Button>
              ))}
            </div>
          </div>
          <div className="map-side-actions">
            <Button
              variant="outline"
              size="icon"
              aria-label="Fit all routes"
              title="Fit all routes"
              onClick={() => {
                setFocusPoint(null);
                setRecenter((value) => value + 1);
              }}
            >
              <LocateFixed />
            </Button>
            <Button
              variant="outline"
              size="icon"
              aria-label="Report road issue"
              title="Report road issue"
              onClick={beginReport}
            >
              <Plus />
            </Button>
          </div>
          {busy && (
            <div className="map-notice" role="status">
              <Loader2 className="animate-spin" />
              Scoring route candidates
            </div>
          )}
          {picking && (
            <div className="map-notice pick-notice">
              <MapPin />
              Choose the report location
              <Button
                variant="ghost"
                size="icon"
                aria-label="Cancel"
                onClick={() => setPicking(false)}
              >
                <X />
              </Button>
            </div>
          )}
          {segment && (
            <SegmentInspector
              segment={segment}
              onClose={() => setSegmentId(null)}
              onCloseRoad={() =>
                setScenario((current) => ({
                  ...current,
                  closedSegmentIds: current.closedSegmentIds.includes(segment.id)
                    ? current.closedSegmentIds
                    : [...current.closedSegmentIds, segment.id],
                }))
              }
            />
          )}
          {!mapPair && (
            <div className="map-legend">
              <span>
                <i className="legend-high" />
                High
              </span>
              <span>
                <i className="legend-mid" />
                Watch
              </span>
              <span>
                <i className="legend-low" />
                Low
              </span>
              <em>{layer} · sample</em>
            </div>
          )}
          {selected && (
            <div className="route-strip">
              <div>
                <span className="candidate-id">{selected.id}</span>
                <strong>{selected.label}</strong>
                <span>
                  {selected.distanceKm.toFixed(1)} km ·{" "}
                  {Math.round(selected.modeledEtaMin ?? selected.etaMin)} min
                </span>
              </div>
              <div className="strip-score">
                <small>{profile.replace("-", " ")} score</small>
                <strong>{Math.round(selected.suitability * 100)}</strong>
              </div>
            </div>
          )}
          {pinnedIds.length > 0 && (
            <Button className="compare-trigger" onClick={() => setCompareOpen(true)}>
              <BarChart3 />
              Compare {pinnedIds.length} route{pinnedIds.length > 1 ? "s" : ""}
              <ArrowRight />
            </Button>
          )}
        </section>
      </main>
      <Dialog open={keysOpen} onOpenChange={setKeysOpen}>
        <DialogContent>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>Work faster without leaving the map.</DialogDescription>
          <div className="shortcut-list">
            {[
              ["/", "Search places"],
              ["1–6", "Select ranked route"],
              ["P", "Plan"],
              ["L", "Route choice lab"],
              ["S", "Scenarios"],
              ["C", "Compare pinned routes"],
              ["F", "Fit routes on map"],
              ["?", "Show shortcuts"],
            ].map(([key, label]) => (
              <div key={key}>
                <span>{label}</span>
                <kbd>{key}</kbd>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
      <ComparisonBoard
        open={compareOpen}
        onOpenChange={setCompareOpen}
        routes={pinned}
        profile={profile}
        onSelect={(id) => {
          setSelectedId(id);
          setCompareOpen(false);
        }}
      />
      {profileOpen && (
        <CustomProfileDialog
          onOpenChange={setProfileOpen}
          initialWeights={weights}
          onUse={(draft) => {
            setWeights(draft);
            setProfile("custom");
            setProfileOpen(false);
          }}
          onSave={async (name, draft) => {
            if (!user) {
              toast.message("Saving routing profiles requires a connected account.");
              return;
            }
            await saveProfile({ data: { name, weights: draft } });
            await refresh();
            toast.success("Routing profile saved");
          }}
        />
      )}
      <ReportDialog
        point={reportPoint}
        setPoint={setReportPoint}
        kind={kind}
        setKind={setKind}
        detail={detail}
        setDetail={setDetail}
        writing={writing}
        submit={async () => {
          if (!reportPoint) return;
          setWriting(true);
          try {
            await report({ data: { point: reportPoint, kind, detail } });
            await refresh();
            setReportPoint(null);
            setDetail("");
            setTab("reports");
            toast.success("Private report saved");
          } catch (cause) {
            toast.error(cause instanceof Error ? cause.message : "Report failed");
          } finally {
            setWriting(false);
          }
        }}
      />
      <div className="sr-only" role="status" aria-live="polite">
        {selected
          ? `Selected route ${selected.id}, score ${Math.round(selected.suitability * 100)} of 100, ${Math.round(selected.modeledEtaMin ?? selected.etaMin)} minutes, ${selected.distanceKm.toFixed(1)} kilometres.`
          : "No route assessed yet."}
      </div>
      <div className="print-report">
        <h1>Autonomy-Roadmate route assessment</h1>
        <p>
          {mapped.from.label} → {mapped.to.label} · {printedAt} · profile:{" "}
          {profile.replace("-", " ")}
          {departHour != null
            ? ` · modeled departure ${String(departHour).padStart(2, "0")}:00`
            : ""}
        </p>
        {selected && (
          <>
            <h2>
              Selected route {selected.id} — {Math.round(selected.suitability * 100)}/100
            </h2>
            <p>
              {selected.distanceKm.toFixed(1)} km · {Math.round(selected.etaMin)} min OSRM estimate
              {selected.modeledEtaMin != null
                ? ` · ${Math.round(selected.modeledEtaMin)} min modeled`
                : ""}{" "}
              · {selected.turns} significant turns ·{" "}
              {selected.segments.filter((segment) => segment.flags.length).length} flagged segments
              · {selected.hazards.length} simulated hazards
            </p>
            <ul>
              {selected.rationale.map((item) => (
                <li key={item}>{item}</li>
              ))}
              {selected.tradeoffs.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
            <h2>All candidates</h2>
            <ul>
              {routes.map((route) => (
                <li key={route.id}>
                  Route {route.id}: {Math.round(route.suitability * 100)}/100 ·{" "}
                  {route.distanceKm.toFixed(1)} km ·{" "}
                  {Math.round(route.modeledEtaMin ?? route.etaMin)} min
                  {route.excluded ? ` · excluded (${route.exclusionReason})` : ""}
                </li>
              ))}
            </ul>
          </>
        )}
        {inLab && experimentationStats && <PrintedExperiment stats={experimentationStats} />}
        <p className="print-note">
          OSRM estimates on © OpenStreetMap data {isExample && "(December 2026 snapshot)"}. Quality
          metrics, hazards and scenarios are simulated. Roadmate cannot establish route safety.
        </p>
      </div>
    </div>
  );
}

function PrintedExperiment({ stats }: { stats: ExperimentationStatistics }) {
  const {
    experimentation: e,
    pair,
    confidenceIntervals: { suitabilityGap: gap },
  } = stats;
  const points = (x: number) => (x * 100).toFixed(2);
  return (
    <>
      <h2>
        Route choice experiment · {pair.left} vs {pair.right}
      </h2>
      <p>
        {e.trials} simulated trials · ±{Math.round(100 * e.spread)}% weight variation · seed{" "}
        {e.seed}
      </p>
      {(
        [
          ["primary", e.profile],
          ["comparison", e.comparison],
        ] as const
      ).map(([key, id]) => (
        <p key={key}>
          {id.replace("-", " ")} · {pair.left} won {pair[key].left} · {pair.right} won{" "}
          {pair[key].right} · {pair[key].ties} ties
        </p>
      ))}
      <p>
        Mean score difference under {e.profile.replace("-", " ")} ({pair.left} minus {pair.right})
        was {points(gap.point)} points
        {gap.lower !== null &&
          gap.upper !== null &&
          ` (95% bootstrap interval from ${points(gap.lower)} to ${points(gap.upper)})`}
        . {pair.toLeft + pair.toRight} of {pair.matched} decisive trials switched choices between
        profiles. Intervals quantify Monte Carlo error only.
      </p>
    </>
  );
}

function PlanPanel(props: {
  from: Place;
  to: Place;
  setFrom: (place: Place) => void;
  setTo: (place: Place) => void;
  profile: ProfileId;
  chooseProfile: (id: ProfileId) => void;
  routes: AvRoute[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  pinnedIds: string[];
  togglePin: (id: string) => void;
  busy: boolean;
  error: string;
  analyze: (from?: Place, to?: Place) => Promise<void>;
  saveCurrent: () => Promise<void>;
  writing: boolean;
  openCustom: () => void;
  openLab: () => void;
  example: () => void;
}) {
  return (
    <>
      <PanelHeading eyebrow="Plan" title="Compare this trip" />
      <div className="experiment-entry">
        <FlaskConical size={18} />
        <div>
          <strong>Route choice lab</strong>
          <p>Test how travel time and road data change the route you would pick.</p>
          <ClientOnly
            fallback={
              <button type="button" disabled>
                Preparing the Ann Arbor experiment…
              </button>
            }
          >
            <button type="button" onClick={props.example}>
              Try the Ann Arbor experiment
            </button>
          </ClientOnly>
        </div>
      </div>
      <div className="route-search-box">
        <PlaceSearch label="Origin" value={props.from} onChange={props.setFrom} />
        <Button
          variant="ghost"
          size="icon"
          className="swap-button"
          aria-label="Swap endpoints"
          onClick={() => {
            props.setFrom(props.to);
            props.setTo(props.from);
          }}
        >
          <ArrowDownUp />
        </Button>
        <PlaceSearch label="Destination" value={props.to} onChange={props.setTo} />
      </div>
      <div className="city-presets">
        {Object.entries(CITIES).map(([name, preset]) => (
          <Button
            key={name}
            variant="ghost"
            size="sm"
            disabled={props.busy}
            onClick={() => {
              const origin = { label: preset.fromLabel, point: preset.from },
                destination = { label: preset.toLabel, point: preset.to };
              props.setFrom(origin);
              props.setTo(destination);
              void props.analyze(origin, destination);
            }}
          >
            {name}
          </Button>
        ))}
      </div>
      <div className="section-label">
        <span>Profile</span>
        <Button variant="ghost" size="sm" onClick={props.openCustom}>
          <Settings2 />
          Tune weights
        </Button>
      </div>
      <div className="profile-grid">
        {PROFILES.slice(0, 4).map((item) => {
          const Icon = item.icon;
          return (
            <Button
              key={item.id}
              variant="ghost"
              className={`profile-tile ${props.profile === item.id ? "selected" : ""}`}
              aria-pressed={props.profile === item.id}
              onClick={() => props.chooseProfile(item.id)}
            >
              <Icon />
              <span>
                <strong>{item.name}</strong>
                <small>{item.description}</small>
              </span>
              {props.profile === item.id && <Check />}
            </Button>
          );
        })}
      </div>
      <Button className="assess-button" onClick={() => void props.analyze()} disabled={props.busy}>
        {props.busy ? <Loader2 className="animate-spin" /> : <RouteIcon />}
        {props.busy ? "Scoring routes…" : "Assess routes"}
        <ArrowRight />
      </Button>
      {props.error && (
        <p className="panel-error" role="alert">
          {props.error}
        </p>
      )}
      {props.routes.filter((r) => !r.excluded).length >= 2 && (
        <Button className="w-full mt-2" variant="outline" onClick={props.openLab}>
          <FlaskConical />
          Experiment with these routes
        </Button>
      )}
      <div className="section-label results-label">
        <span>Candidates</span>
        <small>{props.routes.length ? `${props.routes.length} found` : ""}</small>
      </div>
      {props.routes.length > 1 && (
        <select
          className="candidate-jump"
          aria-label="Select route candidate"
          value={props.selectedId ?? ""}
          onChange={(event) => props.onSelect(event.target.value)}
          disabled={props.busy || !props.selectedId}
        >
          {!props.selectedId && <option value="">No viable routes</option>}
          {props.routes.map((route) => (
            <option key={route.id} value={route.id} disabled={route.excluded}>
              {route.id} ·{" "}
              {route.excluded
                ? "Excluded"
                : `${Math.round(route.suitability * 100)}/100 · ${Math.round(route.modeledEtaMin ?? route.etaMin)} min · ${route.distanceKm.toFixed(1)} km`}
            </option>
          ))}
        </select>
      )}
      <div className="candidate-list">
        {props.busy && !props.routes.length ? (
          <RouteSkeletons />
        ) : (
          props.routes.map((route, index) => (
            <RouteCard
              key={route.id}
              route={route}
              rank={index + 1}
              selected={route.id === props.selectedId}
              pinned={props.pinnedIds.includes(route.id)}
              onSelect={() => props.onSelect(route.id)}
              onPin={() => props.togglePin(route.id)}
            />
          ))
        )}
      </div>
      {props.routes.length > 0 && (
        <Button
          variant="outline"
          className="save-assessment"
          disabled={props.writing}
          onClick={() => void props.saveCurrent()}
        >
          <Save />
          {props.writing ? "Saving…" : "Save this assessment"}
        </Button>
      )}
    </>
  );
}

function RouteCard({
  route,
  rank,
  selected,
  pinned,
  onSelect,
  onPin,
}: {
  route: AvRoute;
  rank: number;
  selected: boolean;
  pinned: boolean;
  onSelect: () => void;
  onPin: () => void;
}) {
  return (
    <div
      className={`candidate-card ${selected ? "selected" : ""} ${route.excluded ? "excluded" : ""}`}
    >
      <Button
        variant="ghost"
        className="candidate-main"
        aria-pressed={selected}
        onClick={onSelect}
        disabled={route.excluded}
      >
        <div className="candidate-title">
          <span className="candidate-id">{route.id}</span>
          <div>
            <strong>{route.label}</strong>
            <small>
              Rank {rank}
              {route.rankDelta
                ? ` · ${route.rankDelta > 0 ? "↑" : "↓"}${Math.abs(route.rankDelta)}`
                : ""}
            </small>
          </div>
        </div>
        <div className="candidate-score">
          <strong>{Math.round(route.suitability * 100)}</strong>
          <small>/100</small>
        </div>
        <div className="candidate-metrics">
          <span>
            <Clock3 />
            {Math.round(route.modeledEtaMin ?? route.etaMin)} min
            {route.congestion != null && route.congestion > 1.02 ? " · modeled" : ""}
          </span>
          <span>
            <Navigation />
            {route.distanceKm.toFixed(1)} km
          </span>
          <span>
            <RouteIcon />
            {route.turns} turns
          </span>
        </div>
        <div className="candidate-tags">
          {route.fastest && <span>Fastest</span>}
          {route.shortest && <span>Shortest</span>}
          {route.pareto && <span>Pareto</span>}
          {route.excluded && <span>{route.exclusionReason}</span>}
        </div>
        <div className="score-bar">
          <i style={{ width: `${route.suitability * 100}%` }} />
        </div>
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className={`pin-button ${pinned ? "pinned" : ""}`}
        aria-pressed={pinned}
        aria-label={`Compare route ${route.id}`}
        title={pinned ? "Unpin from comparison" : "Pin for comparison"}
        onClick={onPin}
      >
        <Pin />
      </Button>
    </div>
  );
}

function exportGaps(route: AvRoute, format: "csv" | "geojson") {
  const gaps = route.segments.filter((segment) => segment.flags.length || segment.confidence < 0.7);
  const body =
    format === "csv"
      ? [
          "segment,source,confidence,data_age_hours,speed_limit,flags,note,label",
          ...gaps
            .map((s) => [
              s.id,
              s.source,
              s.confidence.toFixed(2),
              Math.round(s.freshnessHrs),
              s.speedLimit ?? "",
              s.flags.join("|"),
              JSON.stringify(s.note ?? ""),
              "sample",
            ])
            .map((row) => row.join(",")),
        ].join("\n")
      : JSON.stringify(
          {
            type: "FeatureCollection",
            features: gaps.map((s) => ({
              type: "Feature",
              properties: {
                segment: s.id,
                source: s.source,
                confidence: s.confidence,
                dataAgeHours: s.freshnessHrs,
                speedLimit: s.speedLimit,
                flags: s.flags,
                note: s.note ?? null,
                label: "sample data",
              },
              geometry: {
                type: "LineString",
                coordinates: s.coords.map(([lat, lng]) => [lng, lat]),
              },
            })),
          },
          null,
          2,
        );
  const url = URL.createObjectURL(
    new Blob([body], { type: format === "csv" ? "text/csv" : "application/geo+json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = `data-gaps-route-${route.id}.${format === "csv" ? "csv" : "geojson"}`;
  link.click();
  URL.revokeObjectURL(url);
  toast.success(`${gaps.length} data gap${gaps.length === 1 ? "" : "s"} exported`);
}

function LabPanel({
  routes,
  profile,
  onSelect,
  onInspect,
  chooseProfile,
  options,
  setOptions,
  experimentationStats,
  experimentationSummary,
  trip,
  example,
  isExample,
  busy,
  error,
  onPlan,
  onScenario,
}: {
  routes: AvRoute[];
  profile: ProfileId;
  onSelect: (id: string) => void;
  onInspect: (id: string) => void;
  options: ExperimentOptions;
  setOptions: (options: ExperimentOptions) => void;
  chooseProfile: (profile: ProfileId) => void;
  experimentationStats: ExperimentationStatistics | null;
  experimentationSummary: ReturnType<typeof summarizeExperimentation>;
  trip: { from: Place; to: Place };
  example: () => void;
  isExample: boolean;
  busy: boolean;
  error: string;
  onPlan: () => void;
  onScenario: () => void;
}) {
  const fastest = routes.find((r) => r.fastest),
    shortest = routes.find((r) => r.shortest),
    recommended = routes.find((r) => !r.excluded);
  const [explanation, setExplanation] = useState<{
    stats: ExperimentationStatistics;
    text: string;
  } | null>(null);
  const [explaining, setExplaining] = useState(false);
  const explain = useServerFn(explainRoute);
  async function runExplain() {
    if (!recommended || !experimentationStats) return;
    setExplaining(true);
    setExplanation(null);
    try {
      const result = await explain({
        data: {
          profile,
          route: {
            id: recommended.id,
            label: recommended.label,
            distanceKm: recommended.distanceKm,
            etaMin: recommended.etaMin,
            ...(recommended.modeledEtaMin != null
              ? { modeledEtaMin: recommended.modeledEtaMin }
              : {}),
            turns: recommended.turns,
            suitability: recommended.suitability,
            breakdown: { ...recommended.breakdown },
            rationale: recommended.rationale,
            tradeoffs: recommended.tradeoffs,
            flaggedSegments: recommended.segments.filter((segment) => segment.flags.length).length,
            hazards: recommended.hazards.length,
          },
          stability: {
            stable: experimentationSummary?.wins ?? 0,
            trials: experimentationSummary?.trials ?? 0,
          },
          ...(experimentationSummary ? { experimentation: experimentationSummary } : {}),
        },
      });
      setExplanation({ stats: experimentationStats, text: result.text });
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Route explanation failed");
    } finally {
      setExplaining(false);
    }
  }
  return (
    <>
      <PanelHeading
        eyebrow="Lab"
        title="Route choice experiment"
        description={
          isExample ? "Kerrytown → Michigan Stadium" : `${trip.from.label} → ${trip.to.label}`
        }
      />
      {isExample ? (
        <p className="choice-source">Six OSRM routes · Ann Arbor snapshot · Dec 2026</p>
      ) : (
        <button type="button" className="choice-source" onClick={example}>
          Try the Ann Arbor experiment
        </button>
      )}
      {busy && <p role="status">Loading road alternatives…</p>}
      {error && (
        <p role="alert">
          {error} {routes.length > 0 && "The previous trip is still shown."}
        </p>
      )}
      {experimentationStats ? (
        <Suspense fallback={<p role="status">Preparing paired trials…</p>}>
          <ExperimentCharts
            stats={experimentationStats}
            routes={routes}
            options={options}
            setOptions={setOptions}
            chooseProfile={chooseProfile}
            onSelect={onSelect}
            onInspect={onInspect}
          />
        </Suspense>
      ) : (
        !busy && (
          <div className="empty-panel stat-empty">
            <FlaskConical />
            <strong>Choose at least two eligible routes</strong>
            <p>Try another trip or relax the scenario limits.</p>
            <Button variant="outline" onClick={onPlan}>
              Plan a trip
            </Button>
            {routes.length > 0 && (
              <Button variant="outline" onClick={onScenario}>
                Adjust scenario
              </Button>
            )}
          </div>
        )
      )}
      {experimentationStats && (
        <>
          <details className="choice-more">
            <summary>Route benchmarks and Pareto chart</summary>
            <div className="lab-winners">
              {[
                { label: "Profile winner", route: recommended, icon: Gauge },
                { label: "Fastest baseline", route: fastest, icon: Clock3 },
                { label: "Shortest baseline", route: shortest, icon: Navigation },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <Button
                    key={item.label}
                    variant="ghost"
                    className="lab-winner"
                    disabled={!item.route}
                    onClick={() => item.route && onInspect(item.route.id)}
                  >
                    <Icon />
                    <span>
                      <small>{item.label}</small>
                      <strong>
                        {item.route?.id ?? "—"} · {item.route?.label ?? "No route"}
                      </strong>
                    </span>
                    <ChevronRight />
                  </Button>
                );
              })}
            </div>
            <div className="section-label">
              <span>Pareto</span>
              <small>time vs confidence</small>
            </div>
            <div className="pareto-chart">
              {routes
                .filter((r) => !r.excluded)
                .map((route) => (
                  <Button
                    key={route.id}
                    variant="ghost"
                    className={`pareto-point ${route.pareto ? "frontier" : ""}`}
                    style={{
                      left: `${10 + route.breakdown.time * 75}%`,
                      bottom: `${10 + route.breakdown.confidence * 72}%`,
                    }}
                    onClick={() => onInspect(route.id)}
                    aria-label={`Route ${route.id}, score ${Math.round(route.suitability * 100)}`}
                  >
                    {route.id}
                  </Button>
                ))}
              <span className="axis-y">confidence</span>
              <span className="axis-x">faster →</span>
            </div>
          </details>
          <div className="section-label">
            <span>Route explanation</span>
            <small>computed from scores</small>
          </div>
          <Button
            variant="outline"
            className="w-full"
            disabled={!recommended || explaining}
            onClick={() => void runExplain()}
          >
            {explaining && <Loader2 className="animate-spin" />}
            {explaining ? "Preparing explanation…" : "Explain the recommendation"}
          </Button>
          {explanation?.stats === experimentationStats && (
            <p className="ai-explain">
              {explanation.text}
              <small>
                Derived from computed scores only. Quality metrics are simulated sample data.
              </small>
            </p>
          )}
          <div className="section-label">
            <span>{profile.replace("-", " ")} breakdown</span>
          </div>
          {recommended && <Breakdown route={recommended} />}
          {recommended && (
            <div className="export-row">
              <Button variant="outline" size="sm" onClick={() => exportGaps(recommended, "csv")}>
                <Download />
                Data gaps CSV
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => exportGaps(recommended, "geojson")}
              >
                <Download />
                GeoJSON
              </Button>
              <Button variant="outline" size="sm" onClick={() => window.print()}>
                <Printer />
                Report PDF
              </Button>
            </div>
          )}
        </>
      )}
    </>
  );
}

function Breakdown({ route }: { route: AvRoute }) {
  return (
    <div className="breakdown-list">
      {(Object.entries(route.breakdown) as [WeightKey, number][]).map(([key, value]) => (
        <div key={key}>
          <span>{WEIGHT_LABELS[key]}</span>
          <div>
            <i style={{ width: `${value * 100}%` }} />
          </div>
          <strong>{Math.round(value * 100)}</strong>
        </div>
      ))}
    </div>
  );
}

function ScenarioPanel({
  scenario,
  setScenario,
  routes,
  onClear,
  departHour,
  setDepartHour,
  experimentationStats,
}: {
  scenario: Scenario;
  setScenario: (value: Scenario) => void;
  routes: AvRoute[];
  onClear: () => void;
  departHour: number | null;
  setDepartHour: (value: number | null) => void;
  experimentationStats: ExperimentationStatistics | null;
}) {
  const affected = routes.filter((route) => route.excluded || route.rankDelta).length;
  return (
    <>
      <PanelHeading
        eyebrow="Scenario"
        title="Test the recommendation"
        description="A what-if. Road geometry stays as it was assessed."
      />
      <div className="scenario-summary">
        <div>
          <Zap />
          <span>
            <strong>{affected}</strong>
            <small>routes affected</small>
          </span>
        </div>
        <div>
          <ShieldCheck />
          <span>
            <strong>{routes.filter((route) => !route.excluded).length}</strong>
            <small>still viable</small>
          </span>
        </div>
      </div>
      <ScenarioSlider
        label="Minimum confidence"
        value={Math.round(scenario.minConfidence * 100)}
        suffix="%"
        max={90}
        step={5}
        onChange={(value) => setScenario({ ...scenario, minConfidence: value / 100 })}
      />
      <ScenarioSlider
        label="Age all sample data"
        value={scenario.freshnessPenaltyHrs}
        suffix=" hrs"
        max={240}
        step={24}
        onChange={(value) => setScenario({ ...scenario, freshnessPenaltyHrs: value })}
      />
      <ScenarioSlider
        label="Hazard severity"
        value={scenario.hazardSeverity}
        suffix="×"
        min={0}
        max={3}
        step={0.25}
        onChange={(value) => setScenario({ ...scenario, hazardSeverity: value })}
      />
      <div className="scenario-control">
        <div>
          <span>Departure time · modeled, not live traffic</span>
          <strong>
            {departHour == null ? "Off" : `${String(departHour).padStart(2, "0")}:00`}
          </strong>
        </div>
        <Slider
          aria-label="Modeled departure hour"
          value={[departHour ?? 8]}
          min={0}
          max={23}
          step={1}
          onValueChange={(values) => setDepartHour(values[0] ?? 8)}
        />
        {departHour != null && (
          <Button variant="ghost" size="sm" onClick={() => setDepartHour(null)}>
            Use OSRM estimate
          </Button>
        )}
      </div>
      <div className="section-label">
        <span>Quick tests</span>
      </div>
      <div className="quick-tests">
        <Button variant="outline" onClick={() => setScenario({ ...scenario, minConfidence: 0.7 })}>
          Avoid below 70%
        </Button>
        <Button
          variant="outline"
          onClick={() => setScenario({ ...scenario, freshnessPenaltyHrs: 72 })}
        >
          Age data 72h
        </Button>
        <Button variant="outline" onClick={() => setScenario({ ...scenario, hazardSeverity: 2 })}>
          Double hazards
        </Button>
      </div>
      {scenario.closedSegmentIds.length > 0 && (
        <div className="closed-list">
          <span>Simulated closures</span>
          {scenario.closedSegmentIds.map((id) => (
            <Button
              key={id}
              variant="ghost"
              onClick={() =>
                setScenario({
                  ...scenario,
                  closedSegmentIds: scenario.closedSegmentIds.filter((item) => item !== id),
                })
              }
            >
              {id}
              <X />
            </Button>
          ))}
        </div>
      )}
      {experimentationStats ? (
        <Suspense fallback={<p role="status">Loading sensitivity charts…</p>}>
          <ScenarioSensitivityPanel stats={experimentationStats} />
        </Suspense>
      ) : (
        <p className="stat-empty-inline">
          Sensitivity charts appear when at least two routes remain viable.
        </p>
      )}
      <Button variant="ghost" className="reset-scenario" onClick={onClear}>
        Reset simulation
      </Button>
    </>
  );
}

function ScenarioSlider({
  label,
  value,
  suffix,
  onChange,
  min = 0,
  max,
  step,
}: {
  label: string;
  value: number;
  suffix: string;
  onChange: (value: number) => void;
  min?: number;
  max: number;
  step: number;
}) {
  return (
    <div className="scenario-control">
      <div>
        <span>{label}</span>
        <strong>
          {value}
          {suffix}
        </strong>
      </div>
      <Slider
        aria-label={label}
        value={[value]}
        min={min}
        max={max}
        step={step}
        onValueChange={(values) => onChange(values[0] ?? value)}
      />
    </div>
  );
}

function WorkspacePanel({
  tab,
  user,
  loading,
  assessments,
  reports,
  onOpen,
  onDelete,
  onFocus,
  onReport,
}: {
  tab: "saved" | "reports";
  user: User | null;
  loading: boolean;
  assessments: { id: string; title: string; created_at: string; snapshot: unknown }[];
  reports: {
    id: string;
    kind: string;
    detail: string;
    created_at: string;
    latitude: number;
    longitude: number;
  }[];
  onOpen: (snapshot: unknown) => void;
  onDelete: (table: "assessments" | "road_reports", id: string) => void;
  onFocus: (point: LatLng) => void;
  onReport: () => void;
}) {
  return (
    <>
      <PanelHeading
        eyebrow={tab === "saved" ? "Library" : "Reports"}
        title={tab === "saved" ? "Saved work" : "Road reports"}
      />
      {!user ? (
        <div className="empty-panel">
          <ShieldCheck />
          <strong>Private workspace unavailable</strong>
          <small className="text-muted-foreground">
            Saved assessments and reports need a connected account. Use export in Lab or print
            reports to keep results locally.
          </small>
        </div>
      ) : loading ? (
        <RouteSkeletons />
      ) : tab === "saved" ? (
        <div className="workspace-items">
          {assessments.map((item) => (
            <div className="workspace-item" key={item.id}>
              <Button variant="ghost" onClick={() => onOpen(item.snapshot)}>
                <Bookmark />
                <span>
                  <strong>{item.title}</strong>
                  <small>
                    {new Date(item.created_at).toLocaleDateString()} · reproducible snapshot
                  </small>
                </span>
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Delete assessment"
                onClick={() => onDelete("assessments", item.id)}
              >
                <Trash2 />
              </Button>
            </div>
          ))}
          {!assessments.length && <Empty icon={<Bookmark />} text="No assessments saved yet." />}
        </div>
      ) : (
        <>
          <Button className="new-report" onClick={onReport}>
            <Plus />
            Add private report
          </Button>
          <div className="workspace-items">
            {reports.map((item) => (
              <div className="report-row" key={item.id}>
                <Button variant="ghost" onClick={() => onFocus([item.latitude, item.longitude])}>
                  <MapPin />
                  <span>
                    <strong>{item.kind}</strong>
                    <small>{item.detail}</small>
                  </span>
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Delete report"
                  onClick={() => onDelete("road_reports", item.id)}
                >
                  <Trash2 />
                </Button>
              </div>
            ))}
            {!reports.length && <Empty icon={<MapPin />} text="No private reports yet." />}
          </div>
        </>
      )}
    </>
  );
}

function ComparisonBoard({
  open,
  onOpenChange,
  routes,
  profile,
  onSelect,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  routes: AvRoute[];
  profile: ProfileId;
  onSelect: (id: string) => void;
}) {
  const metrics: { label: string; value: (route: AvRoute) => string }[] = [
    { label: "Profile score", value: (route) => `${Math.round(route.suitability * 100)}/100` },
    {
      label: "Travel time",
      value: (route) => `${Math.round(route.modeledEtaMin ?? route.etaMin)} min`,
    },
    { label: "Distance", value: (route) => `${route.distanceKm.toFixed(1)} km` },
    { label: "Significant turns", value: (route) => String(route.turns) },
    {
      label: "Sample confidence",
      value: (route) => `${Math.round(route.breakdown.confidence * 100)}%`,
    },
    {
      label: "Sample freshness",
      value: (route) => `${Math.round(route.breakdown.freshness * 100)}%`,
    },
    {
      label: "Predictability",
      value: (route) => `${Math.round(route.breakdown.predictability * 100)}%`,
    },
    {
      label: "Flagged segments",
      value: (route) => String(route.segments.filter((segment) => segment.flags.length).length),
    },
    { label: "Simulated hazards", value: (route) => String(route.hazards.length) },
  ];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="comparison-dialog">
        <DialogTitle>Route comparison board</DialogTitle>
        <DialogDescription>
          Side-by-side evidence under the {profile.replace("-", " ")} mission profile. Quality
          metrics are sample data.
        </DialogDescription>
        {routes.length < 2 ? (
          <div className="empty-panel">
            <Pin />
            <strong>Pin at least two routes to compare them.</strong>
          </div>
        ) : (
          <div
            className="comparison-table"
            style={{ "--compare-count": routes.length } as React.CSSProperties}
          >
            <div className="comparison-corner">Metric</div>
            {routes.map((route) => (
              <Button
                key={route.id}
                variant="ghost"
                className="comparison-head"
                onClick={() => onSelect(route.id)}
              >
                <span className="candidate-id">{route.id}</span>
                <strong>{route.label}</strong>
                <small>{route.pareto ? "Pareto frontier" : "Candidate"}</small>
              </Button>
            ))}
            {metrics.flatMap((metric) => [
              <div className="comparison-label" key={`${metric.label}-label`}>
                {metric.label}
              </div>,
              ...routes.map((route) => (
                <div className="comparison-value" key={`${metric.label}-${route.id}`}>
                  {metric.value(route)}
                </div>
              )),
            ])}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function CustomProfileDialog({
  onOpenChange,
  initialWeights,
  onUse,
  onSave,
}: {
  onOpenChange: (value: boolean) => void;
  initialWeights: RouteWeights;
  onUse: (weights: RouteWeights) => void;
  onSave: (name: string, weights: RouteWeights) => Promise<void>;
}) {
  const [weights, setWeights] = useState(initialWeights);
  const [name, setName] = useState("My AV profile");
  const hasWeight = Object.values(weights).some((value) => value > 0);
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle>Custom routing profile</DialogTitle>
        <DialogDescription>
          Set the relative importance of each factor. Scores remain simulated and explainable.
        </DialogDescription>
        <div className="weight-controls">
          {(Object.keys(weights) as WeightKey[]).map((key) => (
            <div key={key}>
              <span>{WEIGHT_LABELS[key]}</span>
              <Slider
                aria-label={WEIGHT_LABELS[key]}
                value={[weights[key]]}
                max={100}
                step={1}
                onValueChange={(values) =>
                  setWeights({ ...weights, [key]: values[0] ?? weights[key] })
                }
              />
              <strong>{weights[key]}</strong>
            </div>
          ))}
        </div>
        <input
          className="field"
          value={name}
          onChange={(event) => setName(event.target.value)}
          aria-label="Profile name"
          maxLength={80}
        />
        {!hasWeight && <p role="alert">Give at least one priority a positive weight.</p>}
        <div className="dialog-actions">
          <Button
            variant="outline"
            disabled={!hasWeight}
            onClick={() => void onSave(name, weights)}
          >
            <Bookmark />
            Save for later
          </Button>
          <Button disabled={!hasWeight} onClick={() => onUse(weights)}>
            <Check />
            Use custom profile
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function SegmentInspector({
  segment,
  onClose,
  onCloseRoad,
}: {
  segment: AvRoute["segments"][number];
  onClose: () => void;
  onCloseRoad: () => void;
}) {
  return (
    <div className="segment-inspector">
      <div className="inspector-head">
        <span>
          <small>SAMPLE SEGMENT</small>
          <strong>{segment.name}</strong>
        </span>
        <Button variant="ghost" size="icon" aria-label="Close segment details" onClick={onClose}>
          <X />
        </Button>
      </div>
      <div className="inspector-grid">
        <div>
          <span>Confidence</span>
          <strong>{Math.round(segment.confidence * 100)}%</strong>
        </div>
        <div>
          <span>Data age</span>
          <strong>{Math.round(segment.freshnessHrs)}h</strong>
        </div>
        <div>
          <span>Source</span>
          <strong>{segment.source}</strong>
        </div>
        <div>
          <span>Speed limit</span>
          <strong>{segment.speedLimit ? `${segment.speedLimit} mph` : "Missing"}</strong>
        </div>
      </div>
      {segment.note && <p>{segment.note}</p>}
      <Button variant="outline" className="w-full" onClick={onCloseRoad}>
        <AlertTriangle />
        Simulate closure here
      </Button>
    </div>
  );
}
function ReportDialog({
  point,
  setPoint,
  kind,
  setKind,
  detail,
  setDetail,
  writing,
  submit,
}: {
  point: LatLng | null;
  setPoint: (point: LatLng | null) => void;
  kind: "Missing road data" | "Construction" | "Road closure" | "Lane markings" | "Other hazard";
  setKind: (
    kind: "Missing road data" | "Construction" | "Road closure" | "Lane markings" | "Other hazard",
  ) => void;
  detail: string;
  setDetail: (detail: string) => void;
  writing: boolean;
  submit: () => Promise<void>;
}) {
  return (
    <Dialog
      open={Boolean(point)}
      onOpenChange={(open) => {
        if (!open) setPoint(null);
      }}
    >
      <DialogContent>
        <DialogTitle>Report a road issue</DialogTitle>
        <DialogDescription>
          Private, unverified observation. It will not change route scores unless used in a future
          labeled simulation.
        </DialogDescription>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <label className="field-label">
            Issue type
            <select
              className="field"
              value={kind}
              onChange={(event) => setKind(event.target.value as typeof kind)}
            >
              {[
                "Missing road data",
                "Construction",
                "Road closure",
                "Lane markings",
                "Other hazard",
              ].map((option) => (
                <option key={option}>{option}</option>
              ))}
            </select>
          </label>
          <label className="field-label">
            Observation
            <textarea
              className="field min-h-24"
              minLength={5}
              maxLength={1000}
              required
              value={detail}
              onChange={(event) => setDetail(event.target.value)}
            />
          </label>
          <Button className="w-full" disabled={writing}>
            {writing ? "Saving…" : "Save private report"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
function PanelHeading({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string;
  title: string;
  description?: string;
}) {
  return (
    <div className="panel-heading">
      <span>{eyebrow}</span>
      <h1>{title}</h1>
      {description && <p>{description}</p>}
    </div>
  );
}
function Rail({
  icon,
  label,
  active,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      variant="ghost"
      className={`rail-button ${active ? "active" : ""}`}
      onClick={onClick}
      aria-pressed={active}
    >
      {icon}
      <span>{label}</span>
    </Button>
  );
}
function RouteSkeletons() {
  return (
    <div className="skeleton-list">
      {[1, 2, 3].map((item) => (
        <div className="route-skeleton" key={item}>
          <Skeleton className="size-9" />
          <div>
            <Skeleton className="h-4 w-32" />
            <Skeleton className="mt-3 h-3 w-48" />
            <Skeleton className="mt-3 h-1 w-full" />
          </div>
        </div>
      ))}
    </div>
  );
}
function MapSkeleton() {
  return (
    <div className="map-skeleton">
      <div className="skeleton-road road-one" />
      <div className="skeleton-road road-two" />
      <div className="skeleton-road road-three" />
      <span>
        <Loader2 className="animate-spin" />
        Loading map
      </span>
    </div>
  );
}
function Empty({ icon, text }: { icon: React.ReactNode; text: string }) {
  return (
    <div className="empty-inline">
      {icon}
      <span>{text}</span>
    </div>
  );
}
