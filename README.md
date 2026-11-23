# SHERP-AI

SHERP-AI is a founder-led geospatial AI and climate-data studio. This repository is the home for the public website and the shared foundation for bringing the founder’s mapping, routing, climate, energy, thermal-imagery, and policy-data projects into one platform.

The current milestone establishes a Next.js website, design tokens, shared UI/map/content packages, and a documented path toward an integrated web, mobile, and desktop product. Existing project code is being reviewed for reusable modules; project data, credentials, private records, and model weights do not belong in this repository.

## Documentation

- [Customer overview](docs/CUSTOMER_OVERVIEW.md) explains what SHERP-AI does, what customers can explore today, and how a pilot could work.
- [Developer guide](docs/DEVELOPER_GUIDE.md) covers local setup, the codebase, system diagrams, development workflows, and the planned product architecture.

## Start the website

Requirements: Node.js 22 or newer and npm. This checkout uses npm workspaces for its verified build; the repository also retains the requested pnpm workspace and Turborepo configuration, but a `pnpm-lock.yaml` could not be generated because package-registry access was unavailable during setup.

```sh
npm ci
npm run dev
```

Run these commands from the repository root. Run `npm ci` after a fresh checkout or when dependencies change. For everyday use, run `npm run dev` and open the **Local** URL printed by Next.js. It normally uses `http://localhost:3000` and picks another available port if 3000 is busy. The site can start without environment variables. Build with `npm run build`.

## Repository map

- `apps/web` — public website (Next.js App Router).
- `apps/app` — future authenticated product shell and integration plan.
- `packages/ui` — shared accessible components.
- `packages/tokens` — cross-platform design tokens.
- `packages/map` — map layer and interaction contracts.
- `packages/content` — typed project, capability, and audience content.
- `docs` — decisions, assumptions, proof matrix, and project/market plans.
- `research` — public-source captures and evidence notes; no private buyer data.

## Project references

The existing repositories under the parent `Projects` directory are source references, not runtime dependencies. See [the integration map](docs/PLAN.md) before copying a module. Never copy `.env` files, household/contact records, database snapshots, model checkpoints, or third-party data without a separate license and privacy review.

## Status

This is an in-progress foundation. Domain, public contact email, approved founder biography, project publication approvals, and several demo asset licenses still need confirmation. See [CONTENT_TODO.md](docs/CONTENT_TODO.md). No production deployment is configured.
