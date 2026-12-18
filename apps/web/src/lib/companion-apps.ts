import {
  companionMount,
  companionTarget,
  localMountAllowed,
} from "./companion-mount.mjs";

const samToolIds = new Set([
  "a2-footprints",
  "cv-scan-satellite",
  "geo-video",
]);

const mapCompanions = [
  {
    id: "a2-footprints",
    label: "CV Building Footprints",
    url: process.env.NEXT_PUBLIC_CV_A2_URL,
    local: "http://127.0.0.1:8181",
    launcher: "a2",
  },
  {
    id: "cv-scan-satellite",
    label: "CV Scan Satellite",
    url: process.env.NEXT_PUBLIC_CV_SCAN_SATELLITE_URL,
    local: "http://127.0.0.1:8182",
    launcher: "satellite",
  },
  {
    id: "geo-video",
    label: "Geo-Video",
    url: undefined,
    local: "http://127.0.0.1:8186",
    launcher: "geo-video",
  },
  {
    id: "thermalpredict-ai",
    label: "ThermalPredict AI",
    url: process.env.NEXT_PUBLIC_THERMALPREDICT_URL,
    published: "https://sherpai-thermalpredict.vercel.app/demo",
    local: "http://127.0.0.1:8183/demo",
    launcher: "thermal",
  },
  {
    id: "traffic-geoai",
    label: "Traffic GeoAI",
    url: process.env.NEXT_PUBLIC_TRAFFIC_GEOAI_URL,
    published: "https://sherpai-traffic-geoai.vercel.app/",
    local: "http://127.0.0.1:8184/traffic/",
    launcher: "traffic",
    geolocation: true,
  },
] as const;

const ndcMapPath = "/emissions-map";

const ndc = {
  id: "ndc-data-explorer",
  label: "3D Emission Map",
  url: process.env.NEXT_PUBLIC_NDC_EXPLORER_URL,
  // The hosted explorer. Vercel cannot reach the local dev server.
  published: "https://ndc-data-explorer.vercel.app/emissions-map",
  local: `http://127.0.0.1:8086${ndcMapPath}`,
  launcher: "ndc",
  geolocation: true,
} as const;

const roadmate = {
  id: "autonomy-roadmate",
  label: "Autonomy Roadmate",
  url: process.env.NEXT_PUBLIC_AUTONOMY_ROADMATE_URL,
  published: "https://sherpai-autonomy-roadmate.vercel.app/",
  local: "http://127.0.0.1:8185",
  launcher: "roadmate",
} as const;

const allCompanions = [...mapCompanions, ndc, roadmate].map((app) => ({
  ...app,
  href: `/tools/${app.id}`,
}));

export type Companion = (typeof allCompanions)[number];
export type WorkspaceCompanion = Pick<Companion, "id" | "label" | "href"> & {
  geolocation: boolean;
};

// This flag controls which tools appear in the workspace. Each iframe needs a
// target that companionTarget allows for the current deployment.
export const analysisToolsEnabled =
  process.env.SHERPAI_ENABLE_ANALYSIS === "1" ||
  process.env.NEXT_PUBLIC_ANALYSIS_TOOLS === "1" ||
  (process.env.NODE_ENV === "development" && process.env.VERCEL !== "1");

// Vercel shows the analysis tools that do not call SAM. Local development
// keeps every tool, including the three that need the local model worker.
export const companions: readonly Companion[] = allCompanions.filter((app) => {
  if (process.env.VERCEL !== "1") return analysisToolsEnabled;
  return !samToolIds.has(app.id) && Boolean(companionTarget(app));
});

export function companionUrl(app: Companion) {
  const url = companionTarget(app);
  if (
    url &&
    app.id === ndc.id &&
    ["/", "/map", "/map/"].includes(url.pathname)
  ) {
    url.pathname = ndcMapPath;
  }
  return url;
}

export function mountedCompanionPath(app: Companion) {
  // Private uploads stay on the dedicated loopback service.
  if (app.id === "geo-video") return null;
  if (!localMountAllowed(app.url)) return null;
  return companionMount(app.id) + new URL(app.local).pathname.slice(1);
}

export function localhostAlias(app: Companion, url: URL) {
  if (url.origin !== new URL(app.local).origin) return null;
  const alias = new URL(url);
  alias.hostname = "localhost";
  return alias;
}
