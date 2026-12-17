import { lazy, Suspense, useMemo, useState, useCallback, useRef, useEffect } from "react";
import { analyzeCity, cityJourneys, inCity } from "@/lib/api/city";
import { RouteComparison } from "@/components/RouteComparison";
import { Database, PanelLeftClose, PanelLeftOpen, LocateFixed, Layers, LoaderCircle } from "lucide-react";
import { roadGroups, roadGroup } from "@/lib/road-groups";
import "./traffic.css";
import { listenForWorkspaceCenter } from "../../../../../../../packages/map/src/workspace-center";
import { CoordinateInput } from "@/components/CoordinateInput";
import { AnalysisDashboard } from "@/components/AnalysisDashboard";
import {
  analyzeTraffic,
  TrafficAnalysis,
  AnalysisMetadata,
  POIMarker,
  RouteData,
  RoadSegment,
} from "@/lib/api/traffic";

import { useSearchParams } from "react-router-dom";

const MapView = lazy(() => import("@/components/MapView").then(({ MapView }) => ({ default: MapView })));

export default function Index() {
  // The SherpAI workspace header already names this tool.
  const embedded = window.self !== window.top;
  const [searchParams] = useSearchParams();

  const urlLat = searchParams.get("lat");
  const urlLng = searchParams.get("lng");
  const urlRadius = searchParams.get("radius");

  const lat = urlLat?.trim() ? Number(urlLat) : NaN;
  const lon = urlLng?.trim() ? Number(urlLng) : NaN;
  const validCenter = Number.isFinite(lat) && Math.abs(lat) <= 90 && Number.isFinite(lon) && Math.abs(lon) <= 180;
  const cityEnabled = window.location.pathname.startsWith("/local-tools/traffic-geoai/");
  const initialLat = validCenter ? lat : cityEnabled ? 42.2796 : 40.7128;
  const initialLng = validCenter ? lon : cityEnabled ? -83.7438 : -74.006;
  const initialRadius = (() => {
    if (!urlRadius) return 0.1;
    const trimmed = urlRadius.trim();
    // Old links used radius=1 as the default; new default is 0.1 mi (use 1.01 in URL if you need exactly 1 mi)
    if (trimmed === "1" || trimmed === "1.0") return 0.1;
    const r = parseFloat(urlRadius);
    if (Number.isNaN(r)) return 0.1;
    return Math.min(1, Math.max(0.1, r));
  })();

  const [tab, setTab] = useState<"Setup" | "Results" | "Roads">("Setup");
  const [collapsed, setCollapsed] = useState(false);
  const [pick, setPick] = useState<"Origin" | "Destination">("Destination");
  const [mapDestination, setMapDestination] = useState<[number, number] | null>(null);
  const [routeIndex, setRouteIndex] = useState(0);
  const [showNetwork, setShowNetwork] = useState(true);
  const [group, setGroup] = useState("");
  const [fit, setFit] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!isLoading) {
      setSlow(false);
      return;
    }
    const timer = setTimeout(() => setSlow(true), 12000);
    return () => clearTimeout(timer);
  }, [isLoading]);
  const [center, setCenter] = useState<[number, number]>([initialLat, initialLng]);
  const [radius, setRadius] = useState(initialRadius);
  const [preferCity, setPreferCity] = useState(true);
  const [analysis, setAnalysis] = useState<TrafficAnalysis | null>(null);
  const [metadata, setMetadata] = useState<AnalysisMetadata | null>(null);

  const [roads, setRoads] = useState<RoadSegment[]>([]);
  const [selectedRoadId, setSelectedRoadId] = useState("");
  const [roadQuery, setRoadQuery] = useState("");
  const [analysisError, setAnalysisError] = useState("");
  const selectedRoad = useMemo(
    () => roads.find((road) => String(road.id) === selectedRoadId),
    [roads, selectedRoadId],
  );
  const matches = useMemo(() => {
    const search = roadQuery.trim().toLowerCase();
    return roads.filter(
      (road) =>
        (!group || group === roadGroup(road.highway)) &&
        [road.name, road.highway, road.id].join(" ").toLowerCase().includes(search),
    );
  }, [roadQuery, roads, group]);
  const [routes, setRoutes] = useState<RouteData[] | null>(null);
  const [primaryMarkers, setPoiMarkers] = useState<POIMarker[]>([]);
  const poiMarkers = routes?.[routeIndex]?.nearbySignals ?? primaryMarkers;
  const cityDrive = routes?.[0]?.engine === "Valhalla";
  const [poiDisplayMode, setPoiDisplayMode] = useState<"heatmap" | "points">("heatmap");
  /** Set while a driving-route request is in flight so the map shows route markers instead of the radius circle before metadata exists */
  const [pendingRouteDest, setPendingRouteDest] = useState<[number, number] | null>(null);
  /** Form tab: keeps map in route UI even before a route response (avoids showing a stale radius analysis). */
  const [formMode, setFormMode] = useState<"radius" | "route">("radius");
  /** Parsed destination while Driving route tab is selected (map preview before analyze). */
  const [routeDestPreview, setRouteDestPreview] = useState<[number, number] | null>(null);

  /** Prevents overlapping analyses from clearing each other's loading / route UI. */
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  // Geometry, inspection and dashboard data belong to a single input snapshot.
  const clearResults = useCallback(() => {
    setTab("Setup");
    setRouteIndex(0);
    setGroup("");
    setAnalysis(null);
    setMetadata(null);
    setRoutes(null);
    setPoiMarkers([]);
    setRoads([]);
    setRoadQuery("");
    setAnalysisError("");
    setSelectedRoadId("");
  }, []);

  const invalidateAnalysis = useCallback(() => {
    request.current?.abort();
    setIsLoading(false);
    setPendingRouteDest(null);
    clearResults();
  }, [clearResults]);

  const handleAnalyze = useCallback(
    async (lat: number, lon: number, destLat?: number, destLon?: number, radiusMiles?: number) => {
      request.current?.abort();
      const controller = new AbortController();
      request.current = controller;
      const { signal } = controller;

      setIsLoading(true);
      clearResults();
      setCenter([lat, lon]);
      if (radiusMiles != null && Number.isFinite(radiusMiles)) setRadius(radiusMiles);

      const dLat = destLat != null ? Number(destLat) : NaN;
      const dLon = destLon != null ? Number(destLon) : NaN;
      const isRouteRequest = Number.isFinite(dLat) && Number.isFinite(dLon);
      setPendingRouteDest(isRouteRequest ? [dLat, dLon] : null);

      try {
        if (cityEnabled && preferCity && isRouteRequest && inCity(lat, lon, 0) && inCity(dLat, dLon, 0)) {
          const journeys = await cityJourneys([lat, lon], [dLat, dLon], signal);
          if (signal.aborted) return;
          setRoutes(journeys);
          setPoiDisplayMode("points");
          setTab("Results");
          setCollapsed(false);
          return;
        }
        const local = !isRouteRequest && cityEnabled && preferCity && inCity(lat, lon, radiusMiles);
        const response = local
          ? await analyzeCity(lat, lon, radiusMiles, signal)
          : await analyzeTraffic(lat, lon, destLat, destLon, radiusMiles, signal);
        if (signal.aborted) return;
        if (response?.success && response.data && response.metadata) {
          setAnalysis(response.data);
          setMetadata(response.metadata);

          if (response.visualData) {
            setRoads(response.visualData.roadSegments ?? []);
            if (response.visualData.routes) setRoutes(response.visualData.routes);
            if (response.visualData.poiMarkers) setPoiMarkers(response.visualData.poiMarkers);
          }

          if (local) setPoiDisplayMode("points");
          setShowNetwork(!isRouteRequest);
          setTab("Results");
          setCollapsed(false);
        } else {
          throw new Error(response?.error || "Failed to analyze traffic data");
        }
      } catch (error) {
        if (signal.aborted) return;
        setAnalysisError(error instanceof Error ? error.message : "Analysis unavailable");
        setCollapsed(false);
      } finally {
        if (!signal.aborted) {
          setIsLoading(false);
          setPendingRouteDest(null);
        }
      }
    },
    [clearResults, cityEnabled, preferCity],
  );

  const handleFormModeChange = useCallback(
    (next: "radius" | "route") => {
      if (next === formMode) return;
      invalidateAnalysis();
      setFormMode(next);
      if (next === "radius") setRouteDestPreview(null);
      else {
        setPick("Destination");
        setPoiDisplayMode("points");
      }
    },
    [formMode, invalidateAnalysis],
  );

  const handleDestinationChange = useCallback(
    (next: [number, number] | null) => {
      invalidateAnalysis();
      setRouteDestPreview(next);
    },
    [invalidateAnalysis],
  );

  const handleMapClick = useCallback(
    (lat: number, lon: number, previewRadius?: number) => {
      if (isLoading) return;
      invalidateAnalysis();
      setCenter([lat, lon]);
      if (previewRadius != null) setRadius(previewRadius);
    },
    [isLoading, invalidateAnalysis],
  );

  useEffect(
    () =>
      listenForWorkspaceCenter(
        (lat, lon) => {
          invalidateAnalysis();
          setCenter([lat, lon]);
          setCollapsed(false);
        },
        import.meta.env.VITE_SHERPAI_PARENT_ORIGIN,
      ),
    [invalidateAnalysis],
  );

  const routeDest = useMemo(
    () =>
      metadata?.destination != null
        ? ([metadata.destination.lat, metadata.destination.lon] as [number, number])
        : (pendingRouteDest ?? routeDestPreview),
    [metadata, pendingRouteDest, routeDestPreview],
  );
  const mapRouteMode = Boolean(metadata?.isRouteMode || pendingRouteDest != null || formMode === "route");

  function place(lat: number, lng: number) {
    if (isLoading || tab !== "Setup") return;
    const point: [number, number] = [Number(lat.toFixed(6)), Number(lng.toFixed(6))];
    if (mapRouteMode && pick === "Destination") {
      setMapDestination(point);
    } else {
      handleMapClick(...point);
      if (mapRouteMode) setPick("Destination");
    }
  }

  function chooseRoute(index: number) {
    setSelectedRoadId("");
    setRouteIndex(index);
    setTab("Results");
    setCollapsed(false);
  }

  const inspecting = tab !== "Setup";
  const hasResults = cityDrive || (!!analysis && !!metadata);
  const panelBody = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (panelBody.current) panelBody.current.scrollTop = 0;
  }, [tab]);

  return (
    <main className="traffic-desk" data-collapsed={collapsed}>
      <div className="traffic-stage">
        <Suspense
          fallback={
            <p className="p-4" role="status">
              Opening traffic map…
            </p>
          }
        >
          <MapView
            center={center}
            radiusMiles={radius}
            onMapClick={place}
            routes={inspecting ? routes : null}
            selectedIndex={routeIndex}
            onRouteClick={chooseRoute}
            selectedRoad={inspecting ? selectedRoad : undefined}
            roads={inspecting && showNetwork ? matches : undefined}
            onRoadClick={(id) => {
              setSelectedRoadId(id);
              setTab("Roads");
              setCollapsed(false);
            }}
            poiMarkers={inspecting ? poiMarkers : undefined}
            isRouteMode={mapRouteMode}
            destination={routeDest}
            poiDisplayMode={poiDisplayMode}
            fit={fit}
            collapsed={collapsed}
          />
        </Suspense>
        <div className="traffic-toolbar traffic-surface">
          {mapRouteMode &&
            tab === "Setup" &&
            (["Origin", "Destination"] as const).map((target) => (
              <button
                key={target}
                disabled={isLoading}
                aria-pressed={pick === target}
                onClick={() => setPick(target)}
              >
                <b>{target === "Origin" ? "A" : "B"}</b>
                {target}
              </button>
            ))}
          {inspecting && roads.length > 0 && (
            <button
              aria-pressed={showNetwork}
              onClick={() => {
                if (showNetwork) setSelectedRoadId("");
                setShowNetwork(!showNetwork);
              }}
            >
              <Layers size={16} />
              Network
            </button>
          )}
          {inspecting &&
            poiMarkers.length > 0 &&
            (["heatmap", "points"] as const).map((mode) => (
              <button key={mode} onClick={() => setPoiDisplayMode(mode)} aria-pressed={mode === poiDisplayMode}>
                {mode === "heatmap" ? "Heatmap" : "Points"}
              </button>
            ))}
          <button
            title="Fit analysis area"
            aria-label="Fit analysis area"
            onClick={() => {
              setSelectedRoadId("");
              setFit((i) => i + 1);
            }}
          >
            <LocateFixed size={19} />
          </button>
        </div>
        <div className="traffic-caption traffic-surface">
          {isLoading
            ? "Scanning mapped infrastructure…"
            : tab === "Setup"
              ? mapRouteMode
                ? "Select the " + pick.toLowerCase() + " on the map"
                : "Select a center on the map"
              : poiDisplayMode === "heatmap" && poiMarkers.length
                ? "Heatmap · Mapped point density"
                : mapRouteMode
                  ? routeIndex
                    ? "Alternative " + routeIndex
                    : "Primary route"
                  : "Mapped infrastructure"}
          {tab === "Setup" && (
            <span aria-label="Selected coordinates">
              {center[0].toFixed(4)}, {center[1].toFixed(4)}
            </span>
          )}
          {tab !== "Setup" && showNetwork && matches.length > 0 && (
            <div className="traffic-key traffic-road-key">
              {Object.entries(roadGroups)
                .filter(([key]) => matches.some((road) => roadGroup(road.highway) === key))
                .map(([key, color]) => (
                  <span key={key}>
                    <i style={{ background: color }} />
                    {key}
                  </span>
                ))}
            </div>
          )}
          {tab !== "Setup" && poiDisplayMode === "points" && poiMarkers.length > 0 && (
            <div className="traffic-key">
              {poiMarkers.some((p) => p.type === "signal") && (
                <span>
                  <i style={{ background: "#d75f03" }} />
                  Signals
                </span>
              )}
              {poiMarkers.some((p) => p.type === "bus_stop") && (
                <span>
                  <i style={{ background: "#146cda" }} />
                  Bus stops
                </span>
              )}
              {poiMarkers.some((p) => p.type === "station") && (
                <span>
                  <i style={{ background: "#7643ca" }} />
                  Rail
                </span>
              )}
            </div>
          )}
        </div>
      </div>
      <aside className="traffic-panel traffic-surface">
        <header>
          {!embedded && <h1>Traffic GeoAI</h1>}
          <a
            href={new URL("../contacts", window.location.origin + import.meta.env.BASE_URL).pathname}
            title="Geocoded Database"
            aria-label="Geocoded Database"
          >
            <Database size={18} />
          </a>
          <button
            aria-expanded={!collapsed}
            aria-label={collapsed ? "Show analysis panel" : "Hide analysis panel"}
            onClick={() => setCollapsed(!collapsed)}
          >
            {collapsed ? <PanelLeftOpen size={20} /> : <PanelLeftClose size={20} />}
          </button>
        </header>
        <div hidden={collapsed} className="traffic-body" ref={panelBody}>
          {hasResults && (
            <div className="traffic-tabs">
              {(["Setup", "Results", "Roads"] as const)
                .filter((t) => !cityDrive || t !== "Roads")
                .map((t) => (
                  <button
                    key={t}
                    aria-pressed={tab === t}
                    onClick={() => {
                      setTab(t);
                      if (t === "Roads") setShowNetwork(true);
                    }}
                  >
                    {t}
                  </button>
                ))}
            </div>
          )}
          <div hidden={tab !== "Setup"}>
            <p className="traffic-intro">
              Inspect streets and transit or compare drive times. Estimates exclude live traffic.
            </p>
            {cityEnabled &&
              (mapRouteMode
                ? inCity(...center, 0) && (!routeDest || inCity(...routeDest, 0))
                : inCity(...center, radius)) && (
                <label className="city-choice">
                  Data source
                  <select
                    disabled={isLoading}
                    value={preferCity ? "city" : "public"}
                    onChange={(e) => {
                      invalidateAnalysis();
                      setPreferCity(e.target.value === "city");
                    }}
                  >
                    <option value="city">
                      {mapRouteMode ? "Ann Arbor · Valhalla & signals" : "Ann Arbor · Streets & signals"}
                    </option>
                    <option value="public">
                      {mapRouteMode ? "Public network · OSRM & transit" : "Public network · Transit & roads"}
                    </option>
                  </select>
                </label>
              )}
            <CoordinateInput
              onSubmit={handleAnalyze}
              isLoading={isLoading}
              initialLat={center[0]}
              initialLon={center[1]}
              initialRadius={radius}
              mapDestination={mapDestination}
              mode={formMode}
              onModeChange={handleFormModeChange}
              onOriginPreviewChange={handleMapClick}
              onDestinationPreviewChange={handleDestinationChange}
            />

            {isLoading && (
              <div className="traffic-progress">
                <span role="status">
                  <LoaderCircle size={16} className="animate-spin" />
                  Requesting map data
                </span>
                <button onClick={invalidateAnalysis}>Cancel</button>
              </div>
            )}
            {isLoading && slow && (
              <p className="mt-2 text-sm text-muted-foreground">
                Still waiting for map data. You can cancel and try a smaller area or a shorter route.
              </p>
            )}
            {analysisError && <p role="alert">{analysisError}</p>}
          </div>
          {hasResults && tab === "Roads" && (
            <section className="space-y-3">
              <div className="road-groups">
                {Object.entries(roadGroups).map(([key, color]) => (
                  <button
                    key={key}
                    aria-pressed={group === key}
                    onClick={() => {
                      setGroup(group === key ? "" : key);
                      setSelectedRoadId("");
                      setShowNetwork(true);
                    }}
                  >
                    <i style={{ background: color }} />
                    {key}
                  </button>
                ))}
              </div>
              <label htmlFor="road-inspector" className="block text-sm font-semibold">
                Inspect mapped road
              </label>
              {!!roads.length && (
                <input
                  type="search"
                  aria-label="Find a road"
                  placeholder="Name, class or way ID"
                  value={roadQuery}
                  onChange={(event) => {
                    setRoadQuery(event.target.value);
                    setSelectedRoadId("");
                  }}
                  className="w-full rounded border border-border bg-background p-2 text-sm"
                />
              )}
              <select
                id="road-inspector"
                value={selectedRoadId}
                onChange={(event) => setSelectedRoadId(event.target.value)}
                disabled={!matches.length}
                className="w-full rounded border border-border bg-background p-2 text-sm"
              >
                <option value="">
                  {matches.length
                    ? "Choose an OSM way"
                    : roads.length
                      ? "No matching ways"
                      : "No mapped geometry available"}
                </option>
                {matches.map((road) => (
                  <option key={road.id} value={road.id}>
                    {road.name ?? road.highway} · {road.id}
                  </option>
                ))}
              </select>
              {roadQuery && (
                <p role="status" className="text-xs">
                  {matches.length} matching ways
                </p>
              )}
              {selectedRoad && (
                <dl className="grid grid-cols-2 gap-1 text-sm" aria-live="polite">
                  <dt>Road class</dt>
                  <dd>{selectedRoad.highway}</dd>
                  <dt>Tagged speed limit</dt>
                  <dd>{selectedRoad.speedLimit || "Unspecified"}</dd>
                  <dt>One-way tag</dt>
                  <dd>{selectedRoad.oneway || "Unspecified"}</dd>
                  <dt>Full way length</dt>
                  <dd>{selectedRoad.lengthMeters.toLocaleString()} m</dd>
                </dl>
              )}
              <p className="text-xs text-muted-foreground">
                {roads.length} inspectable of {metadata.roadWaysMatched ?? roads.length} matched OSM ways. Tagged
                limits describe road restrictions. Actual vehicle speeds are unavailable.
              </p>
            </section>
          )}
          {hasResults && tab === "Results" && (
            <>
              {routes?.length > 0 && (
                <RouteComparison routes={routes} selectedIndex={routeIndex} onSelect={chooseRoute} />
              )}
              {!cityDrive && <AnalysisDashboard analysis={analysis} metadata={metadata} routes={routes} />}
            </>
          )}
        </div>
      </aside>
    </main>
  );
}
