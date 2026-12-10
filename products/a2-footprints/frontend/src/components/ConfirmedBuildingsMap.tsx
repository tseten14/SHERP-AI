import { useCallback, useEffect, useRef, useState } from "react";
import type { FeatureCollection } from "geojson";
import type { AreaConfig } from "../areas";
import { fetchDetections } from "../lib/detectionsApi";
import { padViewport, viewportInside, type BBox } from "../lib/layerScope";
import FootprintMap from "./FootprintMap";
import { Wordmark } from "./sherp/Wordmark";

export default function ConfirmedBuildingsMap({ area }: { area: AreaConfig }) {
  const embedded = window.self !== window.top;
  const [layer, setLayer] = useState<{ data: FeatureCollection | null; version: number }>({
    data: null,
    version: 0,
  });
  const [failed, setFailed] = useState(false);
  const viewport = useRef<BBox | null>(null);
  const loaded = useRef<BBox | null>(null);
  const pending = useRef<{ bbox: BBox; controller: AbortController } | null>(null);

  const load = useCallback(async (visible: BBox, retry = false) => {
    viewport.current = visible;
    const current = pending.current;
    if (!retry && current && !current.controller.signal.aborted && viewportInside(current.bbox, visible)) return;

    current?.controller.abort();
    pending.current = null;
    setFailed(false);
    if (!retry && viewportInside(loaded.current, visible)) return;

    const bbox = padViewport(visible);
    const controller = new AbortController();
    pending.current = { bbox, controller };
    const data = await fetchDetections("confirmed", bbox, controller.signal);
    if (controller.signal.aborted) return;

    pending.current = null;
    if (!data) {
      setFailed(true);
      return;
    }
    loaded.current = bbox;
    setLayer(({ version }) => ({ data, version: version + 1 }));
  }, []);

  useEffect(() => () => pending.current?.controller.abort(), []);
  const onViewportChange = useCallback((bbox: BBox) => void load(bbox), [load]);

  return (
    <section className="sherp-workspace">
      <header className={embedded ? "sr-only" : "nav-bar sherp-bar"}>
        <div className="nav-bar-brand">
          {!embedded && <Wordmark to={`/${area.slug}`} />}
          <h1 className="nav-bar-subtitle">Ann Arbor confirmed buildings</h1>
        </div>
      </header>
      <div className="sherp-workspace-body">
        <main className="map-wrap" aria-label="Confirmed building footprints">
          {failed && (
            <div className="api-banner" role="alert">
              Could not load confirmed buildings.
              <button type="button" className="mini-btn" onClick={() => {
                if (viewport.current) void load(viewport.current, true);
              }}>Retry</button>
            </div>
          )}
          <FootprintMap
            center={area.mapCenter}
            zoom={area.mapZoom}
            showConfirmed
            confirmed={layer.data}
            confirmedVersion={layer.version}
            onViewportChange={onViewportChange}
          />
        </main>
      </div>
    </section>
  );
}
