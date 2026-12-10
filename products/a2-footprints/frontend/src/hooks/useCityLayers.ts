import { useCallback, useEffect, useState } from "react";
import type { FeatureCollection, MultiLineString, Position } from "geojson";
import { apiFetch } from "../lib/apiClient";

export interface CityProgress {
  size_m: number;
  revision: string | null;
  total: number;
  scanned: number;
  running: number;
  failed: number;
  percent: number;
}

interface CityGridResponse extends FeatureCollection {
  progress: CityProgress;
}

export interface CityGrid extends CityGridResponse {
  lines: MultiLineString;
}

async function readLayer<T>(path: string, signal: AbortSignal): Promise<T | null> {
  try {
    const response = await apiFetch(path, { signal });
    return response.ok ? await response.json() as T : null;
  } catch {
    return null;
  }
}

export function sharedGridLines(grid: FeatureCollection): MultiLineString {
  const seen = new Set<string>();
  const coordinates: Position[][] = [];
  // Neighboring clipped cells share the same edge; city limits and holes have only one side.
  for (const { geometry } of grid.features) {
    const polygons = geometry.type === "Polygon" ? [geometry.coordinates]
      : geometry.type === "MultiPolygon" ? geometry.coordinates : [];
    for (const [exterior] of polygons) {
      for (let i = 1; i < exterior.length; i++) {
        const edge = [exterior[i - 1], exterior[i]];
        const key = edge.map((point) => point.join(",")).sort().join("/");
        if (seen.has(key)) coordinates.push(edge);
        else seen.add(key);
      }
    }
  }
  return { type: "MultiLineString", coordinates };
}

export function useCityLayers() {
  const [grid, setGrid] = useState<CityGrid | null>(null);
  const [progress, setProgress] = useState<CityProgress | null>(null);
  const [showGrid, setShowGrid] = useState(true);
  const [refreshToken, setRefreshToken] = useState(0);
  const refresh = useCallback(() => setRefreshToken((value) => value + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    let rendered: CityProgress | null = null;
    let loading = false;
    const update = async () => {
      if (loading) return;
      loading = true;
      try {
        const value = await readLayer<CityProgress>("/api/city-grid/progress", controller.signal);
        if (!value || controller.signal.aborted) return;
        setProgress(value);
        if (showGrid && (rendered?.revision !== value.revision || rendered?.size_m !== value.size_m || rendered?.total !== value.total)) {
          const cells = await readLayer<CityGridResponse>("/api/city-grid", controller.signal);
          if (!cells?.progress || controller.signal.aborted) return;
          rendered = cells.progress;
          setGrid({ ...cells, lines: sharedGridLines(cells) });
          setProgress(rendered);
        }
      } finally {
        loading = false;
      }
    };
    void update();
    const timer = window.setInterval(() => void update(), 5000);
    return () => { window.clearInterval(timer); controller.abort(); };
  }, [showGrid, refreshToken]);

  return { grid, progress, refresh, showGrid, setShowGrid };
}
