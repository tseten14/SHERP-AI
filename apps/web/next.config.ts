import type { NextConfig } from "next";
const nextConfig: NextConfig = {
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
