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

const ndc = {
  id: "ndc-data-explorer",
  label: "NDC Data Explorer",
  url: process.env.NEXT_PUBLIC_NDC_EXPLORER_URL,
  local: "http://127.0.0.1:8086",
  launcher: "ndc",
  geolocation: true,
} as const;

export const companions = [...mapCompanions, ndc].map((app) => ({
  ...app,
  href: `/tools/${app.id}`,
}));

export const mapCompanionLinks = companions.slice(0, mapCompanions.length);
export const ndcHref = `/tools/${ndc.id}`;

export function companionUrl(app: (typeof companions)[number]) {
  try {
    const url = new URL(app.url?.trim() || app.local);
    if (/^https?:$/.test(url.protocol) && !url.username && !url.password) {
      return url;
    }
  } catch {
    // Invalid deployment configuration renders the unavailable panel.
  }
  return null;
}

export function localhostAlias(app: (typeof companions)[number], url: URL) {
  if (url.origin !== new URL(app.local).origin) return null;
  const alias = new URL(url);
  alias.hostname = "localhost";
  return alias;
}
