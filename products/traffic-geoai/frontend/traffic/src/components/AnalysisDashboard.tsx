import { forwardRef } from "react";
import { TrafficAnalysis, AnalysisMetadata, RouteData } from "@/lib/api/traffic";

function RoadComposition({ counts }: { counts: Record<string, number> }) {
  const entries = Object.entries(counts)
    .filter(([, count]) => Number.isFinite(count) && count > 0)
    .sort(([a, first], [b, second]) => second - first || a.localeCompare(b));
  if (!entries.length) return null;
  const max = entries[0][1];
  const rows = entries.slice(0, 6);
  return (
    <section aria-labelledby="road-composition-title" className="road-composition border-b border-border pb-4">
      <h3 id="road-composition-title" className="text-sm font-semibold">
        Mapped road classes
      </h3>
      <p className="mt-1 text-xs text-muted-foreground">
        OpenStreetMap ways by highway tag · axis 0 to {max.toLocaleString()} ways
      </p>
      <dl className="mt-3 grid gap-2">
        {rows.map(([roadClass, count]) => (
          <div key={roadClass} className="road-composition-row">
            <dt>{roadClass.replace(/_/g, " ")}</dt>
            <dd>
              <span aria-hidden="true" className="road-composition-track">
                <i style={{ width: `${(count / max) * 100}%` }} />
              </span>
              <span>{count.toLocaleString()}</span>
            </dd>
          </div>
        ))}
      </dl>
      {entries.length > rows.length && (
        <details className="mt-3 text-xs text-muted-foreground">
          <summary>All {entries.length} road classes</summary>
          <dl className="mt-2 grid gap-1">
            {entries.map(([label, count]) => (
              <div className="flex justify-between" key={label}>
                <dt>{label.replace(/_/g, " ")}</dt>
                <dd>{count.toLocaleString()}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
    </section>
  );
}

interface AnalysisDashboardProps {
  analysis: TrafficAnalysis;
  metadata: AnalysisMetadata;
  routes?: RouteData[] | null;
}

export const AnalysisDashboard = forwardRef<HTMLDivElement, AnalysisDashboardProps>(
  ({ analysis, metadata, routes }, ref) => {
    const local = metadata.citySnapshot;
    const limited =
      local ||
      metadata.routeAnalysisSkipped ||
      metadata.routeSignalScanDegraded ||
      metadata.routeCorridorLimitedScan ||
      metadata.routeUnionFallbackApplied ||
      !metadata.elementsProcessed;

    return (
      <div ref={ref} className="traffic-results space-y-4" aria-label="Traffic analysis results">
        {/* Header */}
        <div className="border-t border-border py-3">
          <div className="flex items-center justify-between flex-wrap gap-4">
            <div>
              <h2 className="text-xl font-medium text-foreground">
                {metadata.isRouteMode ? "Primary corridor" : "Area summary"}
              </h2>
              <p className="text-sm text-muted-foreground mt-1 font-light">
                {local
                  ? "Ann Arbor street archive · OpenStreetMap · " + local
                  : metadata.elementsProcessed.toLocaleString() +
                    " OSM features matched (roads, transit, and related objects)"}
              </p>
              {metadata.routeUnionFallbackApplied && (
                <p className="mt-2 text-sm">
                  {metadata.routeUnionFallbackNote || "Only partial signal data is available."}
                </p>
              )}
              {metadata.routeSignalScanDegraded && (
                <p className="mt-2 text-sm">{metadata.routeSignalScanNote || "Some signal data is missing."}</p>
              )}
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
            {metadata.isRouteMode && !routes?.length && metadata.routeDurationEstimateStr && (
              <span className="text-sm">Modeled drive · {metadata.routeDurationEstimateStr}</span>
            )}
          </div>
        </div>

        <section aria-labelledby="congestion-title" className="border-y border-border py-4">
          <div className="grid gap-4">
            {local ? (
              <div>
                <h3 id="congestion-title" className="text-sm font-medium">
                  Street length inside the radius
                </h3>
                <p className="text-xl font-semibold">{(analysis.roads.totalLength / 1.609344).toFixed(2)} mi</p>
                <p className="mt-2 text-sm text-muted-foreground">
                  Select a street to inspect its full mapped extent. Use the public network for transit and the
                  infrastructure index.
                </p>
              </div>
            ) : (
              <div>
                <h3 id="congestion-title" className="text-sm font-medium">
                  Infrastructure index
                </h3>
                <p className="mt-1 text-xl font-semibold">
                  {limited ? "Insufficient network coverage" : analysis.congestionLevel}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Static index based on mapped road classes, junctions and signals. Live congestion, speed and
                  flow are unavailable.
                </p>
              </div>
            )}
            <dl className="network-facts">
              {[
                [
                  "Traffic signals",
                  metadata.routeAnalysisSkipped || (!local && !metadata.elementsProcessed)
                    ? "—"
                    : analysis.trafficSignals.toLocaleString(),
                ],
                local
                  ? ["Street segments", metadata.roadWaysMatched.toLocaleString()]
                  : ["Bus stops", limited ? "—" : analysis.busStops?.toLocaleString()],
                local
                  ? [
                      "With speed tags",
                      Object.values(analysis.speedLimits)
                        .reduce((a, b) => a + b, 0)
                        .toLocaleString(),
                    ]
                  : ["Intersections", limited ? "—" : analysis.intersections?.toLocaleString()],
                ["One-way segments", !local && limited ? "—" : analysis.oneWayRoads.toLocaleString()],
              ].map(([key, value]) => (
                <div key={key}>
                  <dt>{key}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </div>
          {!limited && (
            <div className="mt-3 flex items-center gap-3">
              <meter
                min={0}
                max={100}
                value={analysis.congestionScore}
                aria-label="Infrastructure index out of 100"
                className="h-3 w-full"
              />
              <span className="whitespace-nowrap font-mono text-sm">{analysis.congestionScore} / 100</span>
            </div>
          )}
        </section>

        <RoadComposition counts={analysis.roads.byType} />

        {/* Metadata Footer */}
        <div className="px-1 py-2 font-mono text-xs text-muted-foreground">
          <div className="flex flex-wrap gap-x-6 gap-y-1.5 font-light">
            <span>
              Center: {metadata.center.lat.toFixed(4)}, {metadata.center.lon.toFixed(4)}
            </span>
            {metadata.isRouteMode && metadata.destination ? (
              <span>
                Dest: {metadata.destination.lat.toFixed(4)}, {metadata.destination.lon.toFixed(4)}
              </span>
            ) : (
              <span>Radius: {metadata.radiusMiles} mi</span>
            )}
            {(!limited || local) && <span>{analysis.roads.total.toLocaleString()} distinct road names</span>}
            <span>
              Retrieved <time dateTime={metadata.timestamp}>{new Date(metadata.timestamp).toLocaleString()}</time>
            </span>
          </div>
        </div>
      </div>
    );
  },
);

AnalysisDashboard.displayName = "AnalysisDashboard";
