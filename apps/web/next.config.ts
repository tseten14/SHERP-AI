import type { NextConfig } from "next";
import {
  companions,
  companionUrl,
  localhostAlias,
  mountedCompanionPath,
} from "./src/lib/companion-apps";
const nextConfig: NextConfig = {
  devIndicators: false,
  outputFileTracingIncludes: {
    "/api/map/city/**/*": ["./map-data/ann-arbor.mbtiles"],
    "/api/map/city": ["./map-data/ann-arbor.mbtiles"],
    "/api/realworld/world": ["./map-data/ann-arbor.mbtiles"],
  },
  transpilePackages: ["@sherpai/content", "@sherpai/map", "@sherpai/tokens"],
  async redirects() {
    return [
      {
        source: "/work/geotraffic-ai",
        destination: "/work/traffic-routing",
        permanent: true,
      },
      {
        source: "/insights/making-climate-plans-searchable",
        destination: "/insights/reading-energy-policy-targets",
        permanent: true,
      },
    ];
  },
  async headers() {
    const devScriptSource =
      process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : "";
    const common = [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
          {
            key: "Content-Security-Policy",
            value: `default-src 'self'; object-src 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'${devScriptSource}; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`,
          },
        ],
      },
    ];
    return [
      ...common,
      ...companions.map((app) => {
        const mounted = mountedCompanionPath(app);
        const url = companionUrl(app);
        const alias = url && localhostAlias(app, url);
        const origins =
          url && !mounted ? [url.origin, ...(alias ? [alias.origin] : [])] : [];
        const frameSources = mounted ? "'self'" : origins.join(" ") || "'none'";
        const policy = common[0].headers.find(
          ({ key }) => key === "Content-Security-Policy",
        )!;
        return {
          source: app.href,
          headers: [
            {
              ...policy,
              value: `${policy.value}; frame-src ${frameSources}`,
            },
            ...((mounted || origins.length) && "geolocation" in app
              ? [
                  {
                    key: "Permissions-Policy",
                    value: `camera=(), microphone=(), geolocation=(self${origins.map((origin) => ` "${origin}"`).join("")})`,
                  },
                ]
              : []),
          ],
        };
      }),
      {
        source: "/maps/realworld-simulation",
        headers: common[0].headers
          .filter((h) => h.key === "Content-Security-Policy")
          .map((h) => ({
            ...h,
            value: h.value.replace(
              "connect-src 'self'",
              "worker-src 'self' blob:; connect-src 'self' https://photon.komoot.io",
            ),
          })),
      },
      ...["/map", "/map-runtime/:file*"].map((source) => ({
        source,
        headers: common[0].headers
          .filter((h) => h.key === "Content-Security-Policy")
          .map((h) => ({
            ...h,
            value: h.value
              .replace(
                "connect-src 'self'",
                "worker-src 'self' blob:; connect-src 'self' blob: https://tiles.openfreemap.org https://photon.komoot.io https://api.mapbox.com https://gibs.earthdata.nasa.gov",
              )
              .replace(
                "img-src 'self' data:",
                "img-src 'self' data: blob:" +
                  (process.env.MAP_ENABLE_CV === "1"
                    ? " https://*.fbcdn.net https://*.fbsbx.com"
                    : ""),
              ),
          })),
      })),
    ];
  },
};
export default nextConfig;
