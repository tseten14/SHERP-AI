# Applications

SherpAI ships two application roots under this folder. Almost all day-to-day development happens in **`web`**.

## `web` — public site and map

Next.js 16 (App Router) package: `@sherpai/web`.

- Marketing pages, work case studies, contact/inquiries
- `/map` — Ann Arbor MapLibre driving map
- `/maps/realworld-simulation` — 3D RealWorld Simulation
- `/tools/*` — workspace shell that embeds companions from `products/`

**Contributor guide:** [web/README.md](./web/README.md)

```sh
# From repository root
npm run dev --workspace=@sherpai/web
```

## `app` — authenticated product (future)

Placeholder for the unified signed-in workspace. Integration boundaries are in [docs/ROADMAP.md](../docs/ROADMAP.md). Do not copy private data or credentials into this package.

**Status:** [app/README.md](./app/README.md)