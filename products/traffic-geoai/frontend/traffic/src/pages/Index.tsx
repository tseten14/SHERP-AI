import { lazy, Suspense, useMemo, useState, useCallback, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useToast } from '@/components/ui/use-toast';
import { listenForWorkspaceCenter } from "../../../../../../packages/map/src/workspace-center";
import { Header } from '@/components/Header';
import { CoordinateInput } from '@/components/CoordinateInput';
import { PipelineStatus } from '@/components/PipelineStatus';
import { AnalysisDashboard } from '@/components/AnalysisDashboard';
import { analyzeTraffic, TrafficAnalysis, AnalysisMetadata, POIMarker, RouteData, RoadSegment } from '@/lib/api/traffic';
import { Map as MapIcon, Route } from 'lucide-react';

import { useSearchParams } from 'react-router-dom';

const MapView = lazy(() => import("@/components/MapView").then(({ MapView }) => ({ default: MapView })));

type PipelineStage = 'idle' | 'extract' | 'transform' | 'load' | 'complete';

export default function Index() {
  const { toast } = useToast();
  const [searchParams] = useSearchParams();

  const urlLat = searchParams.get('lat');
  const urlLng = searchParams.get('lng');
  const urlRadius = searchParams.get('radius');

  const lat = urlLat?.trim() ? Number(urlLat) : NaN;
  const lon = urlLng?.trim() ? Number(urlLng) : NaN;
  const validCenter = Number.isFinite(lat) && Math.abs(lat) <= 90 && Number.isFinite(lon) && Math.abs(lon) <= 180;
  const initialLat = validCenter ? lat : 40.7128;
  const initialLng = validCenter ? lon : -74.006;
  const initialRadius = (() => {
    if (!urlRadius) return 0.1;
    const trimmed = urlRadius.trim();
    // Old links used radius=1 as the default; new default is 0.1 mi (use 1.01 in URL if you need exactly 1 mi)
    if (trimmed === '1' || trimmed === '1.0') return 0.1;
    const r = parseFloat(urlRadius);
    if (Number.isNaN(r)) return 0.1;
    return Math.min(1, Math.max(0.1, r));
  })();

  const [isLoading, setIsLoading] = useState(false);
  const [pipelineStage, setPipelineStage] = useState<PipelineStage>('idle');
  const [center, setCenter] = useState<[number, number]>([initialLat, initialLng]);
  const [radius, setRadius] = useState(initialRadius);
  const [analysis, setAnalysis] = useState<TrafficAnalysis | null>(null);
  const [metadata, setMetadata] = useState<AnalysisMetadata | null>(null);
  
  // New Visual Data State
  const [roads, setRoads] = useState<RoadSegment[]>([]);
  const [selectedRoadId, setSelectedRoadId] = useState("");
  const [roadQuery, setRoadQuery] = useState("");
  const [analysisError, setAnalysisError] = useState("");
  const selectedRoad = useMemo(
    () => roads.find(road => String(road.id) === selectedRoadId),
    [roads, selectedRoadId],
  );
  const matches = useMemo(() => {
    const search = roadQuery.trim().toLowerCase();
    if (!search) return roads;
    return roads.filter(road =>
      [road.name, road.highway, road.id].join(" ").toLowerCase().includes(search));
  }, [roadQuery, roads]);
  const [routes, setRoutes] = useState<RouteData[] | null>(null);
  const [poiMarkers, setPoiMarkers] = useState<POIMarker[]>([]);
  const [poiDisplayMode, setPoiDisplayMode] = useState<'heatmap' | 'points'>('heatmap');
  /** Set while a driving-route request is in flight so the map shows route markers instead of the radius circle before metadata exists */
  const [pendingRouteDest, setPendingRouteDest] = useState<[number, number] | null>(null);
  /** Form tab: keeps map in route UI even before a route response (avoids showing a stale radius analysis). */
  const [formMode, setFormMode] = useState<'radius' | 'route'>('radius');
  /** Parsed destination while Driving route tab is selected (map preview before analyze). */
  const [routeDestPreview, setRouteDestPreview] = useState<[number, number] | null>(null);

  /** Prevents overlapping analyses from clearing each other's loading / route UI. */
  const analysisRequestIdRef = useRef(0);

  const handleAnalyze = useCallback(async (lat: number, lon: number, destLat?: number, destLon?: number, radiusMiles?: number) => {
    const requestId = ++analysisRequestIdRef.current;

    setIsLoading(true);
    setAnalysis(null);
    setMetadata(null);
    setRoutes(null);
    setPoiMarkers([]);
    setRoads([]);
    setRoadQuery("");
    setAnalysisError("");
    setSelectedRoadId("");
    setCenter([lat, lon]);
    if (radiusMiles != null && Number.isFinite(radiusMiles)) setRadius(radiusMiles);

    const dLat = destLat != null ? Number(destLat) : NaN;
    const dLon = destLon != null ? Number(destLon) : NaN;
    const isRouteRequest = Number.isFinite(dLat) && Number.isFinite(dLon);
    setPendingRouteDest(isRouteRequest ? [dLat, dLon] : null);

    setPipelineStage('extract');

    if (requestId !== analysisRequestIdRef.current) return;


    try {
      const response = await analyzeTraffic(lat, lon, destLat, destLon, radiusMiles);

      if (requestId !== analysisRequestIdRef.current) return;

      if (!response) {
        throw new Error('No response from server');
      }
      if (response.success && response.data && response.metadata) {

        if (requestId !== analysisRequestIdRef.current) return;

        setAnalysis(response.data);
        setMetadata(response.metadata);
        
        if (response.visualData) {
          setRoads(response.visualData.roadSegments ?? []);
          if (response.visualData.routes) setRoutes(response.visualData.routes);
          if (response.visualData.poiMarkers) setPoiMarkers(response.visualData.poiMarkers);
        }
        
        setPipelineStage('complete');

        if (response.metadata.routeSignalScanDegraded) {
          toast({
            title: 'Route and signals (partial)',
            description:
              response.metadata.routeSignalScanNote ||
              'Some OSM requests failed; the line shows your route. Orange dots are traffic signals where data was retrieved.',
          });
        } else if (response.metadata.routeUnionFallbackApplied) {
          toast({
            title: 'Route analyzed (reduced OSM detail)',
            description:
              response.metadata.routeUnionFallbackNote ||
              'Signals were loaded in smaller chunks along the route; some road and POI detail may be missing.',
          });
        } else if (response.metadata.routeAnalysisSkipped) {
          toast({
            title: 'Driving route shown',
            description:
              response.metadata.routeAnalysisSkipReason ||
              'OSM infrastructure scan was skipped for this long route. The map shows the driving path only.',
          });
        } else {
          toast({
            title: 'Analysis Complete',
            description: `${response.metadata.elementsProcessed.toLocaleString()} elements processed`,
          });
        }
      } else {
        throw new Error(response.error || 'Failed to analyze traffic data');
      }
    } catch (error) {
      if (requestId !== analysisRequestIdRef.current) return;
      setAnalysisError(error instanceof Error ? error.message : 'Analysis unavailable');
      setPipelineStage('idle');
      toast({
        title: 'Analysis Failed',
        description: error instanceof Error ? error.message : 'An error occurred',
        variant: 'destructive',
      });
    } finally {
      if (requestId === analysisRequestIdRef.current) {
        setIsLoading(false);
        setPendingRouteDest(null);
      }
    }
  }, [toast]);

  const handleFormModeChange = useCallback((next: 'radius' | 'route') => {
    ++analysisRequestIdRef.current;
    setIsLoading(false);
    setPendingRouteDest(null);
    setFormMode(next);
    setAnalysis(null);
    setMetadata(null);
    setRoutes(null);
    setPoiMarkers([]);
    setRoads([]);
    setRoadQuery("");
    setAnalysisError("");
    setSelectedRoadId("");
    setPipelineStage('idle');
    if (next === 'radius') {
      setRouteDestPreview(null);
    } else {
      setPoiDisplayMode('points');
    }
  }, []);

  const handleMapClick = useCallback((lat: number, lon: number, previewRadius?: number) => {
    if (isLoading) return;
    setCenter([lat, lon]);
    if (previewRadius != null) setRadius(previewRadius);
    // Invalidate prior results so the radius circle cannot drift away from where POIs were computed.
    setAnalysis(null);
    setMetadata(null);
    setPoiMarkers([]);
    setRoads([]);
    setRoadQuery("");
    setAnalysisError("");
    setSelectedRoadId("");
    setRoutes(null);
    setPipelineStage('idle');
  }, [isLoading]);

  useEffect(() => listenForWorkspaceCenter((lat, lon) => {
    ++analysisRequestIdRef.current;
    setIsLoading(false);
    setPendingRouteDest(null);
    setCenter([lat, lon]);
    setAnalysis(null);
    setMetadata(null);
    setRoutes(null);
    setPoiMarkers([]);
    setRoads([]);
    setRoadQuery("");
    setAnalysisError("");
    setSelectedRoadId("");
    setPipelineStage('idle');
  }, import.meta.env.VITE_SHERPAI_PARENT_ORIGIN), []);

  const routeDest = useMemo(() => metadata?.destination != null
      ? ([metadata.destination.lat, metadata.destination.lon] as [number, number])
      : pendingRouteDest ?? routeDestPreview, [metadata, pendingRouteDest, routeDestPreview]);
  const mapRouteMode = Boolean(
    metadata?.isRouteMode || pendingRouteDest != null || formMode === 'route'
  );

  return (
    <div className="min-h-screen bg-transparent">
      <Header />

      <main className="geo-main-shell py-3">
        <header className="mb-4 border-b border-border pb-3">
          <h1 className="text-xl font-semibold tracking-tight">Traffic analysis</h1>
          <p className="mt-1 text-sm text-muted-foreground">OpenStreetMap infrastructure · Modeled drive estimates · No live traffic feed</p>
        </header>
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(250px,19rem)_minmax(0,1fr)]">
          {/* Left Sidebar - Input & Pipeline */}
          <motion.div 
            className="min-w-0 space-y-3"
          >
            <CoordinateInput
              onSubmit={handleAnalyze}
              isLoading={isLoading}
              initialLat={center[0]}
              initialLon={center[1]}
              initialRadius={radius}
              mode={formMode}
              onModeChange={handleFormModeChange}
              onOriginPreviewChange={handleMapClick}
              onDestinationPreviewChange={setRouteDestPreview}
            />

            {analysisError && <p role="alert" className="border-l-2 border-destructive pl-3 text-sm">
              {analysisError} Check the selected area and retry the analysis.
            </p>}
            {analysis && metadata && (
              <section className="space-y-2 border-t border-border pt-3">
                <label htmlFor="road-inspector" className="block text-sm font-semibold">Inspect mapped road</label>
                {!!roads.length && <input type="search" aria-label="Find a road" placeholder="Name, class or way ID"
                  value={roadQuery} onChange={event => { setRoadQuery(event.target.value); setSelectedRoadId(""); }}
                  className="w-full rounded border border-border bg-background p-2 text-sm" />}
                <select id="road-inspector" value={selectedRoadId} onChange={event => setSelectedRoadId(event.target.value)}
                  disabled={!matches.length} className="w-full rounded border border-border bg-background p-2 text-sm">
                  <option value="">{matches.length ? "Choose an OSM way" : roads.length ? "No matching ways" : "No mapped geometry available"}</option>
                  {matches.map(road => <option key={road.id} value={road.id}>{road.name ?? road.highway} · {road.id}</option>)}
                </select>
                {roadQuery && <p role="status" className="text-xs">{matches.length} matching ways</p>}
                {selectedRoad && <dl className="grid grid-cols-2 gap-1 text-sm" aria-live="polite">
                  <dt>Road class</dt><dd>{selectedRoad.highway}</dd>
                  <dt>Tagged speed limit</dt><dd>{selectedRoad.speedLimit || "Unspecified"}</dd>
                  <dt>One-way tag</dt><dd>{selectedRoad.oneway || "Unspecified"}</dd>
                  <dt>Full way length</dt><dd>{selectedRoad.lengthMeters.toLocaleString()} m</dd>
                </dl>}
                <p className="text-xs text-muted-foreground">{roads.length} inspectable of {metadata.roadWaysMatched ?? roads.length} matched OSM ways. Tagged limits describe road restrictions. Actual vehicle speeds are unavailable.</p>
              </section>
            )}
            <AnimatePresence>
              {pipelineStage !== 'idle' && (
                <PipelineStatus stage={pipelineStage} />
              )}
            </AnimatePresence>
          </motion.div>

          {/* Main Content - Map & Results */}
          <div className="min-w-0 space-y-3">
            {/* Map Section */}
            <motion.div
              className="card-elevated overflow-hidden"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2">
                <div className="flex items-center gap-3">
                  <div className="text-muted-foreground" aria-hidden="true">
                    {mapRouteMode ? (
                      <Route className="h-4 w-4 text-primary" />
                    ) : (
                      <MapIcon className="h-4 w-4 text-primary" />
                    )}
                  </div>
                  <div>
                    <h2 className="text-sm font-semibold text-foreground">
                      {mapRouteMode ? 'Route corridor' : 'Analysis area'}
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      {mapRouteMode
                        ? 'Driving path and nearby infrastructure'
                        : 'Click to select location'}
                    </p>
                  </div>
                </div>
                
                <span className="font-mono text-xs text-muted-foreground" aria-label="Selected coordinates">
                  {center[0].toFixed(4)}, {center[1].toFixed(4)}
                </span>
                {poiMarkers && poiMarkers.length > 0 && (
                  <div className="flex rounded-lg border border-border bg-muted/40 p-1">
                    <button
                      type="button"
                      onClick={() => setPoiDisplayMode('heatmap')}
                      aria-pressed={poiDisplayMode === 'heatmap'}
                      title="Density of mapped points, independent of current traffic flow"
                      className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                        poiDisplayMode === 'heatmap'
                          ? 'bg-card text-foreground shadow-sm'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      Heatmap
                    </button>
                    <button
                      type="button"
                      onClick={() => setPoiDisplayMode('points')}
                      aria-pressed={poiDisplayMode === 'points'}
                      className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                        poiDisplayMode === 'points'
                          ? 'bg-card text-foreground shadow-sm'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      Points
                    </button>
                  </div>
                )}
              </div>
              <div className="h-[clamp(300px,62vh,730px)] w-full">
                <Suspense fallback={<p className="p-4 text-sm text-muted-foreground" role="status">Opening traffic map…</p>}>
                <MapView
                  center={center}
                  radiusMiles={radius}
                  onMapClick={handleMapClick}
                  routes={routes}
                  selectedRoad={selectedRoad}
                  poiMarkers={poiMarkers}
                  isRouteMode={mapRouteMode}
                  destination={routeDest}
                  poiDisplayMode={poiDisplayMode}
                />
                </Suspense>
              </div>
            </motion.div>

            {/* Results Section */}
            <AnimatePresence mode="wait">
              {analysis && metadata ? (
                <AnalysisDashboard analysis={analysis} metadata={metadata} routes={routes} />
              ) : !isLoading && pipelineStage === 'idle' ? (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="border-t border-border py-3"
                >
                  <h2 className="mb-2 text-base font-semibold text-foreground">Ready to analyze</h2>
                  <p className="text-sm text-muted-foreground">
                    Enter coordinates or click on the map, then click "Analyze Traffic" to start.
                  </p>
                </motion.div>
              ) : null}
            </AnimatePresence>
          </div>
        </div>
      </main>
    </div>
  );
}
