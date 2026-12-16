import type { NextConfig } from "next";
import {
  companions,
  companionUrl,
  localhostAlias,
  mountedCompanionPath,
} from "./src/lib/companion-apps";
import { mappingTools } from "./src/lib/mapping-tools";
import { estatePath } from "./src/features/real-estate/model";
const nextConfig: NextConfig = {
  devIndicators: false,
  env: {
    NEXT_PUBLIC_SHERPAI_LOCAL_GAME:
      process.env.VERCEL ||
      process.env.SHERPAI_DISABLE_GAME === "1" ||
      (process.env.SHERPAI_PUBLIC_ORIGIN &&
        !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/.test(
          process.env.SHERPAI_PUBLIC_ORIGIN,
        ))
        ? "0"
        : "1",
  },
  outputFileTracingIncludes: {
    // Keep this aligned with site-guides.mjs. Only chat needs Markdown after
    // the build. Both Settings articles have already been rendered by then.
    "/api/chat": ["../../docs/USER_GUIDE.md"],
    "/api/map/city/**/*": ["./map-data/ann-arbor.mbtiles"],
    "/api/map/city": ["./map-data/ann-arbor.mbtiles"],
    "/api/realworld/world": ["./map-data/ann-arbor.mbtiles"],
  },
  transpilePackages: ["@sherpai/content", "@sherpai/tokens"],
  async redirects() {
    return [
      {
        source: "/work/geotraffic-ai",
        destination: "/work/traffic-routing",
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
    // A document can visit every instrument without navigating away. Grant
    // just the origins required by configured tools and the map renderers.
    const frameSources = new Set<string>(["'self'"]);
    const geolocationSources = new Set<string>(["self"]);
    for (const app of companions) {
      const url = companionUrl(app);
      if (!url) continue;
      if (mountedCompanionPath(app)) {
        frameSources.add("'self'");
        continue;
      }
      const alias = localhostAlias(app, url);
      for (const origin of [url.origin, ...(alias ? [alias.origin] : [])]) {
        frameSources.add(origin);
        if ("geolocation" in app) geolocationSources.add('"' + origin + '"');
      }
    }
    const basePolicy = common[0].headers.find(
      (header) => header.key === "Content-Security-Policy",
    )!.value;
    const workspacePolicy =
      basePolicy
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
        ) +
      "; frame-src " +
      ([...frameSources].join(" ") || "'none'");
    const gamingPolicy = [
      "default-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'self'",
      `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://unpkg.com${devScriptSource}`,
      "style-src 'self' 'unsafe-inline' https://unpkg.com",
      "img-src 'self' data: blob: https:",
      "font-src 'self' data: https://unpkg.com",
      "media-src 'self' blob:",
      "worker-src 'self' blob: https://unpkg.com",
      "connect-src 'self' https: wss:",
    ].join("; ");
    return [
      ...common,
      // Only the existing embedded World Simulation needs its WASM policy.
      {
        source: "/gaming-simulation/:path+",
        headers: [
          { key: "Content-Security-Policy", value: gamingPolicy },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(self)",
          },
        ],
      },
      ...[
        "/map",
        "/maps/realworld-simulation",
        "/maps/gaming-simulation",
        estatePath,
        ...mappingTools.map(({ href }) => href),
        ...companions.map((app) => app.href),
        "/map-runtime/:file*",
      ].map((source) => ({
        source,
        headers: [
          { key: "Content-Security-Policy", value: workspacePolicy },
          {
            key: "Permissions-Policy",
            value:
              "camera=(), microphone=(), geolocation=(" +
              [...geolocationSources].join(" ") +
              ")",
          },
        ],
      })),
    ];
  },
};
export default nextConfig;
