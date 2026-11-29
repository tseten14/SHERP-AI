# Ann Arbor Footprints web UI

The Vite + React map editor aligns with [SHERP-AI](https://github.com/tseten14/SHERP-AI) chrome: design tokens and map shell styles live under `src/styles/` (copied until a shared `@sherpai/tokens` package is wired in a monorepo merge).

- **Map workspace:** SHERP `nav-bar` + flex row (`tools-sidebar` | map | agent) in `MapWorkspaceShell.tsx`.
- **Docs / Database / ArcGIS:** marketing layout (`MarketingLayout.tsx`) with site header and footer.