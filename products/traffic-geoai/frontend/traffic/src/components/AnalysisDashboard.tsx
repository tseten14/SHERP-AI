import { forwardRef } from 'react';
import { Route } from 'lucide-react';
import { TrafficAnalysis, AnalysisMetadata, RouteData } from '@/lib/api/traffic';

interface AnalysisDashboardProps {
  analysis: TrafficAnalysis;
  metadata: AnalysisMetadata;
  routes?: RouteData[] | null;
}

export const AnalysisDashboard = forwardRef<HTMLDivElement, AnalysisDashboardProps>(
  ({ analysis, metadata, routes }, ref) => {

    return (
      <div ref={ref} className="space-y-4">
        {/* Header */}
        <div className="border-t border-border py-3">
          <div className="flex items-center justify-between flex-wrap gap-4">
            <div>
              <h2 className="text-xl font-medium text-foreground">Traffic Analysis</h2>
              <p className="text-sm text-muted-foreground mt-1 font-light">
                {metadata.elementsProcessed.toLocaleString()} OSM features matched (roads, transit, and related objects)
              </p>
              {metadata.routeAnalysisSkipped && metadata.routeAnalysisSkipReason && (
                <p className="text-sm text-warning mt-2 font-light border-l-2 border-warning pl-3">
                  {metadata.routeAnalysisSkipReason}
                </p>
              )}
              {metadata.routeCorridorLimitedScan && metadata.routeCorridorLimitedScanNote && (
                <p className="text-sm text-muted-foreground mt-2 font-light border-l-2 border-border pl-3">
                  {metadata.routeCorridorLimitedScanNote}
                </p>
              )}
            </div>
            {/* Route Duration Badge (If Route Mode) */}
            {metadata.isRouteMode && metadata.routeDurationEstimateStr && (
              <div className="flex flex-col items-end gap-2 text-right">
                <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/50 px-4 py-2">
                  <Route className="w-4 h-4 text-primary" />
                  <span className="text-sm font-medium">Fastest Drive: {metadata.routeDurationEstimateStr}</span>
                </div>
                {routes && routes.length > 1 && (
                  <div className="flex flex-col items-end gap-1">
                    {routes.slice(1).map((r, i) => (
                      <span key={i} className="text-xs text-muted-foreground mr-1">
                        Alt Route {i + 1}: {Math.round(r.durationSeconds / 60)} minutes
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        <section aria-labelledby="congestion-title" className="border-y border-border py-4">
          <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
            <div>
              <h3 id="congestion-title" className="text-sm font-medium">Infrastructure index</h3>
              <p className="mt-1 text-xl font-semibold">{metadata.routeCorridorLimitedScan || metadata.routeUnionFallbackApplied || !metadata.elementsProcessed ? "Insufficient network coverage" : analysis.congestionLevel}</p>
              <p className="mt-1 text-sm text-muted-foreground">Static index based on mapped road classes, junctions and signals. Live congestion, speed and flow are unavailable.</p>
            </div>
            <dl>
              <dt className="text-sm text-muted-foreground">Mapped traffic signals</dt>
              <dd className="mt-1 font-mono text-lg">{analysis.trafficSignals.toLocaleString()}</dd>
            </dl>
          </div>
          {!(metadata.routeCorridorLimitedScan || metadata.routeUnionFallbackApplied || !metadata.elementsProcessed) && <div className="mt-3 flex items-center gap-3">
            <meter min={0} max={100} value={analysis.congestionScore} aria-label="Infrastructure index index" className="h-3 w-full" />
            <span className="whitespace-nowrap font-mono text-sm">{analysis.congestionScore} / 100</span>
          </div>}
        </section>

        {/* Metadata Footer */}
        <div className="px-1 py-2 font-mono text-xs text-muted-foreground">
          <div className="flex flex-wrap gap-x-6 gap-y-1.5 font-light">
            <span>Center: {metadata.center.lat.toFixed(4)}, {metadata.center.lon.toFixed(4)}</span>
            {metadata.isRouteMode && metadata.destination ? (
              <span>Dest: {metadata.destination.lat.toFixed(4)}, {metadata.destination.lon.toFixed(4)}</span>
            ) : (
              <span>Radius: {metadata.radiusMiles} mi</span>
            )}
            <span>Distinct road names: {analysis.roads.total.toLocaleString()}</span>
            <span>Retrieved {new Date(metadata.timestamp).toLocaleString()}</span>
          </div>
        </div>
      </div>
    );
  }
);

AnalysisDashboard.displayName = 'AnalysisDashboard';
