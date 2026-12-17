# Ann Arbor Footprints web UI

The Vite + React map editor aligns with SherpAI chrome: design tokens and map shell styles live under `src/styles/` (shared with the site via `packages/tokens` where possible).

- **Map workspace:** SHERP `nav-bar` + flex row (`tools-sidebar` | map | agent) in `MapWorkspaceShell.tsx`.
- **Docs / Database / ArcGIS:** marketing layout (`MarketingLayout.tsx`) with site header and footer.