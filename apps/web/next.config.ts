import type { NextConfig } from "next";
const nextConfig: NextConfig = {
  transpilePackages: ["@sherpai/content", "@sherpai/map", "@sherpai/tokens"],
  async headers() { const devScriptSource = process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""; return [{ source: "/(.*)", headers: [
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Strict-Transport-Security", value: "max-age=31536000" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    { key: "Content-Security-Policy", value: `default-src 'self'; object-src 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'${devScriptSource}; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self' mailto:` }
  ] }]; }
};
export default nextConfig;
