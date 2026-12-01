/** Copy for the in-app Settings documentation and system-design panels. */

export const settingsDocumentation = [
  {
    title: "Developer guide",
    summary: "Install, environment variables, and how to run the site and companion tools.",
    path: "docs/DEVELOPER_GUIDE.md",
  },
  {
    title: "Code map",
    summary: "Routes, folders, and where to open code for each feature.",
    path: "docs/CODEMAP.md",
  },
  {
    title: "Explore Map",
    summary: "Ann Arbor map, navigation, layers, and PostGIS inventory.",
    path: "docs/MAP.md",
  },
  {
    title: "RealWorld simulation",
    summary: "Three.js driving simulation, terrain, and assets.",
    path: "docs/REALWORLD_SIMULATION.md",
  },
  {
    title: "Companion tools",
    summary: "iframes under /tools and /local-tools in local development.",
    path: "products/README.md",
  },
  {
    title: "Data pipeline",
    summary: "PostGIS staging, heights, and offline jobs for map inventory.",
    path: "data-pipeline/README.md",
  },
] as const;

export const systemDesignSections = [
  {
    heading: "What SherpAI is",
    body: "apps/web is a Next.js studio: marketing pages, Explore Map (/map), RealWorld Simulation, and workspace iframes for analysis tools in products/. npm run dev from the repository root starts the unified dev server (scripts/dev-server.mjs) that mounts companions at /local-tools/…",
  },
  {
    heading: "Browser ↔ server",
    body: "The public site serves App Router pages and APIs under /api/map, /api/realworld, and workspace helpers. Companion UIs call their own backends on unix sockets in development; the shell probes readiness at /api/workspace/[tool].",
  },
  {
    heading: "Geographic truth",
    body: "OSM, city archive, 3DEP, and tagged heights are the map. Offline Python in data-pipeline/ does not run in the browser or animation loop. Model output is labeled and off by default until a reviewer accepts it.",
  },
  {
    heading: "Analysis companions",
    body: "A2 Footprints, CV Scan Satellite, ThermalPredict, Traffic GeoAI, NDC Emissions Map, and Autonomy Roadmate load as iframes. RealWorld rendering stays Three.js WebGL2 — no second globe engine.",
  },
  {
    heading: "Auth on this deployment",
    body: "Local accounts use a signed httpOnly session cookie (sherpai_gate). Mutating API routes and workspace tools require sign-in; create accounts at /signup when registration is enabled.",
  },
] as const;