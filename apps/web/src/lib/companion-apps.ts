import { companionMount } from "./companion-mount.mjs";

const mapCompanions = [
  {
    id: "a2-footprints",
    label: "A2 Building Footprints",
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
    id: "thermalpredict-ai",
    label: "ThermalPredict AI",
    url: process.env.NEXT_PUBLIC_THERMALPREDICT_URL,
    local: "http://127.0.0.1:8183/demo",
    launcher: "thermal",
  },
  {
    id: "traffic-geoai",
    label: "Traffic GeoAI",
    url: process.env.NEXT_PUBLIC_TRAFFIC_GEOAI_URL,
    local: "http://127.0.0.1:8184/traffic/",
    launcher: "traffic",
    geolocation: true,
  },
] as const;

const ndcMapPath = "/emissions-map";

const ndc = {
  id: "ndc-data-explorer",
  label: "3D Emissions Map",
  url: process.env.NEXT_PUBLIC_NDC_EXPLORER_URL,
  // The hosted explorer. Vercel cannot reach the local dev server.
  published: "https://ndc-data-explorer-e051f914.vercel.app/emissions-map",
  local: `http://127.0.0.1:8086${ndcMapPath}`,
  launcher: "ndc",
  geolocation: true,
} as const;

const roadmate = {
  id: "autonomy-roadmate",
  label: "Autonomy Roadmate",
  url: process.env.NEXT_PUBLIC_AUTONOMY_ROADMATE_URL,
  local: "http://127.0.0.1:8185",
  launcher: "roadmate",
} as const;

const allCompanions = [...mapCompanions, ndc, roadmate].map((app) => ({
  ...app,
  href: `/tools/${app.id}`,
}));

export type Companion = (typeof allCompanions)[number];

// Analysis companions need the laptop dev stack (SAM 3, PostGIS, local iframes).
// VERCEL is server-only; in client bundles it is undefined, so local dev still
// enables tools via NODE_ENV === "development". Production builds stay off.
export const analysisToolsEnabled =
  process.env.SHERPAI_ENABLE_ANALYSIS === "1" ||
  process.env.NEXT_PUBLIC_ANALYSIS_TOOLS === "1" ||
  (process.env.NODE_ENV === "development" && process.env.VERCEL !== "1");

export const companions: readonly Companion[] = analysisToolsEnabled
  ? allCompanions
  : [];

function loopback(url: URL) {
  return ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
}

export function companionUrl(app: Companion) {
  const published = "published" in app ? app.published : undefined;
  const configured = app.url?.trim();
  // A hosted build must not fall back to this machine's loopback address.
  const candidate =
    configured || (process.env.VERCEL ? published : undefined) || app.local;
  try {
    const url = new URL(candidate);
    if (process.env.VERCEL && loopback(url)) return null;
    if (/^https?:$/.test(url.protocol) && !url.username && !url.password) {
      if (app.id === ndc.id && ["/", "/map", "/map/"].includes(url.pathname)) {
        url.pathname = ndcMapPath;
      }
      return url;
    }
  } catch {
    // Invalid deployment configuration renders the unavailable panel.
  }
  return null;
}

export function mountedCompanionPath(app: Companion) {
  if (!process.env.SHERPAI_DEV_ORIGIN) return null;
  const configured = app.url?.trim();
  if (
    configured &&
    !["localhost", "127.0.0.1", "[::1]"].includes(
      URL.parse(configured)?.hostname ?? "",
    )
  ) {
    return null;
  }
  return companionMount(app.id) + new URL(app.local).pathname.slice(1);
}

export function localhostAlias(app: Companion, url: URL) {
  if (url.origin !== new URL(app.local).origin) return null;
  const alias = new URL(url);
  alias.hostname = "localhost";
  return alias;
}
