# Shared packages

Workspace packages imported by `apps/web` and companion frontends. Published names use the `@sherpai/*` scope.

## Packages

### `@sherpai/content` (`content/`)

Typed registry of projects: slug, title, status, summary, `published`, `featured`, buyer tags.

**Edit here when:** adding or renaming a work item, changing homepage gallery membership, or updating project metadata used by the sitemap.

Entry: `content/src/index.ts`.

### `@sherpai/tokens` (`tokens/`)

Design system for SherpAI and companion toolbars.

| Export | Use |
| --- | --- |
| `styles.css` | Light theme CSS variables (`--sherp-surface`, `--color-signal`, …) |
| `chrome.css` | `.sherp-bar`, `.sherp-brand`, `.sherp-mark`, `.sherp-nav-link` |
| `companion.css` | shadcn-style variable bridge for Vite companions |
| `tokens.json` | Raw token values |

Imported in `apps/web/src/app/layout.tsx` and several `products/*/frontend` apps.

### `@sherpai/map` (`map/`)

Shared map layer and interaction contracts for convergence with the future `apps/app` product. Thin today; see [docs/ROADMAP.md](../docs/ROADMAP.md).

### `@sherpai/ui` (`ui/`)

Reserved for cross-app accessible React primitives. Prefer local components in `apps/web` until shared patterns stabilize.

## Conventions

- Keep tokens and `apps/web` CSS in sync when changing brand colors.
- Content slugs must match routes or redirects in `apps/web/next.config.ts`.
- Packages are `"private": true`; they ship only as part of this monorepo.