/**
 * Shared constants for the Ann Arbor review map (mirrors backend pipeline/config.py).
 *
 * What: Map viewport, tile URLs, static layer paths, API base path, color palette,
 * scan model list, and default scan radius bounds.
 *
 * Why: One source of truth so FootprintMap, API clients, and App sidebar agree on
 * colors, zoom limits, and where to fetch reference GeoJSON.
 *
 * Fits: Imported everywhere in `src/` — no runtime logic, only configuration.
 *
 * Interacts: `LAYERS` paths match files under `public/data/`; `API_BASE` is
 * proxied to the review API in dev (vite.config.ts).
 *
 * Non-technical: The app's settings sheet — where the map starts, what colors
 * mean "confirmed" vs "needs review", and which satellite tiles to show.
 */

/** Initial map center `[latitude, longitude]` on Ann Arbor. */
export const MAP_CENTER: [number, number] = [42.2808, -83.743]; // Ann Arbor

/** Default zoom level when the map first loads. */
export const APP_TITLE = "CV Building Footprints";
export const STUDY_AREA = "ann_arbor";
export const MAP_ZOOM = 13;

/** Maximum zoom the map allows (Esri tiles are overzoomed beyond native resolution). */
export const MAP_MAX_ZOOM = 25;

/** Highest zoom level with native Esri World Imagery tiles (~19). */
export const MAP_MAX_NATIVE_ZOOM = 19;

/** Esri World Imagery tile URL template (`{z}/{y}/{x}`). */
export const SATELLITE_TILES =
  "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";

/**
 * Basemap attribution — must match Esri World Imagery MapServer `copyrightText`
 * (see service metadata at SATELLITE_TILES without `/tile/...`).
 */
export const SATELLITE_ATTRIBUTION =
  'Source: <a href="https://www.esri.com/" target="_blank" rel="noopener noreferrer">Esri</a>, Vantor, Earthstar Geographics, and the GIS User Community';

/**
 * Static GeoJSON layer paths (served from `public/data/`).
 * - reference: Microsoft building footprints ("known" buildings)
 * - strata: optional reference strata
 * - candidates: fallback when `/api/candidates` is offline
 */
export const LAYERS = {
  reference: "/api/baseline", // Microsoft footprints ("known")
  strata: "/api/reference", // optional reference strata
  candidates: import.meta.env.BASE_URL + "data/candidates.geojson", // static fallback when the API is offline
  /** MS footprints with no overlapping confirmed detection (recall holes). */
  msMiss: import.meta.env.BASE_URL + "data/ms_miss.geojson",
  /** Point layer for the MS-miss paint queue sidebar. */
  msMissPoints: import.meta.env.BASE_URL + "data/ms_miss_points.geojson",
  /** Gap sites where SAM found nothing — paint queue. */
  hardFn: import.meta.env.BASE_URL + "data/hard_fn_paint_todo.geojson",
  /** Completed 500 m batch-grid land cells (map overlay). */
  gridDone: import.meta.env.BASE_URL + "data/grid_scan_done.geojson",
  /** Batch-grid progress summary (done / total / ok counts). */
  gridProgress: import.meta.env.BASE_URL + "data/grid_scan_progress.json",
  /** Live feed while scripts/scan/scan_confirmed_grid_cells.py is running. */
  confirmedCellsScanLive: import.meta.env.BASE_URL + "data/confirmed_cells_scan_live.json",
  /** Completed cells from the confirmed-buildings batch scan. */
  confirmedCellsScanDone: import.meta.env.BASE_URL + "data/confirmed_cells_scan_done.geojson",
} as const;

/** Prefix for all review API routes (proxied to backend in development). */
export const API_BASE = "/api";

/** Candidate polygon fill colors keyed by human review status. */
export const STATUS_COLORS: Record<string, string> = {
  pending: "#ff6b4a", // coral — unconfirmed / needs review
  confirmed: "#3dd68c", // seafoam green — keep as a household
  rejected: "#6b7280", // gray — not a real structure
  edited: "#38bdf8", // sky — geometry redrawn
};

/** Household frame polygon colors keyed by sampling stratum id. */
export const STRATUM_COLORS: Record<string, string> = {
  reference: "#d946ef", // magenta — reference strata
  outside_reference: "#06b6d4", // cyan — outside reference
};

/**
 * Footprint models available for live "Scan area" (backend/pipeline/models/).
 * SAM 3 via CV-Scan-Satellite; supports entrance detection; rounded corners.
 */
export const SCAN_MODELS = [
  { id: "sam3", label: "SAM 3" },
  { id: "sam3.1", label: "SAM 3.1" },
] as const;

/**
 * Per-model colors keyed by the `model` property on scanned footprints.
 * Unconfirmed footprints always render coral on the map (see FootprintMap scanStyle).
 */
export const MODEL_COLORS: Record<string, string> = {
  sam3: "#ff6b4a",
  "sam3.1": "#8b7cff",
  paint: "#ff6b4a",
};

/** Fill color for Paint-mode preview polygons before save. */
export const PAINT_COLOR = "#ff6b4a";

/** Stroke/fill for live and unconfirmed scan detections on the map. */
export const SCAN_COLOR = "#ff6b4a";

/** Color for confirmed building footprints (accumulating final layer). */
export const CONFIRMED_COLOR = "#3dd68c";

/** Outline color for the detection currently under keyboard review. */
export const FOCUS_COLOR = "#ffffff";

/** Default scan square half-width in meters (center ± radius). */
export const SCAN_RADIUS_DEFAULT = 200; // meters

/** Minimum allowed scan radius (meters). */
export const SCAN_RADIUS_MIN = 0;

/** Maximum allowed scan radius (meters). */
export const SCAN_RADIUS_MAX = 1000;
