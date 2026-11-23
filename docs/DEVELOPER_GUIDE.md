# SHERP-AI developer guide

The working application is the Next.js marketing site in `apps/web`. The site includes interactive project demonstrations and a platform preview. `apps/app` is a placeholder for the future authenticated product. The reference projects are independent repositories and are optional reading for development on this site.

## Run locally

From the repository root, using Node.js 22 or newer and npm:

```sh
npm ci
npm run dev
```

Open the **Local** URL printed by Next.js. The site normally starts at `http://localhost:3000`. No credentials, external services, or environment variables are required for local startup. The npm lockfile drives CI. The pnpm workspace and Turborepo configuration are present, and there is currently no pnpm lockfile.

Optional public configuration goes in `apps/web/.env.local`. Restart the server after changes. Set these values at build time for production.

| Variable | Consumer | Behavior when unset |
|---|---|---|
| `NEXT_PUBLIC_SITE_URL` | `sitemap.ts`, `robots.ts` | The sitemap contains no entries and robots metadata omits the sitemap URL. |
| `NEXT_PUBLIC_CONTACT_EMAIL` | `contact/page.tsx` | The contact page omits the email link. Setting it enables a `mailto:` link. |

## Codebase map

| Path | Responsibility |
|---|---|
| `package.json`, `package-lock.json` | npm workspace configuration, dependencies, and commands. Root web commands delegate to `@sherpai/web`. |
| `pnpm-workspace.yaml`, `turbo.json` | Workspace discovery and task definitions for Turborepo. |
| `apps/web/next.config.ts`, `tsconfig.json`, `eslint.config.mjs` | Package transpilation and response headers, TypeScript and import aliases, and lint rules. |
| `apps/web/src/app/layout.tsx` | Root layout, metadata, Organization structured data, shared styles, skip link, header, and footer. |
| `apps/web/src/app/page.tsx` | Homepage, audience paths, project highlights, and map reveal entry point. |
| `apps/web/src/app/work/` | Work index, statically generated case pages, and per-project Open Graph images. |
| `apps/web/src/app/platform/` | Client-side module switcher and sample map and evidence panel. |
| `apps/web/src/app/capabilities/`, `audiences/[slug]/`, `approach/`, `about/` | Offer descriptions, audience framing, methodology, and studio overview. |
| `apps/web/src/app/insights/` | Draft notes index and statically generated entries. Entries are currently TSX content. |
| `apps/web/src/app/contact/` | Browser-only pilot request preview, HTML input validation, honeypot check, and optional email link. |
| `apps/web/src/app/{privacy,terms,accessibility}/` | Site notices and accessibility statement. |
| `apps/web/src/app/{robots,sitemap}.ts` | Search engine metadata routes. |
| `apps/web/src/components/` | Navigation and theme control, footer, homepage SVG slider, and project demonstrations. |
| `apps/web/src/app/{styles,foundation}.css` | Route and demonstration styles, shared site layout, responsive rules, and interaction styles. |
| `packages/tokens/` | Theme CSS imported by the web layout and JSON token values for future clients. Keep CSS and JSON aligned when changing tokens. |
| `packages/map/` | TypeScript footprint contract, review states, and a color helper. Demo geometry is currently defined in the web components. |
| `packages/content/` | Typed buyer and project registry. Site copy and route entries are currently maintained in route-specific structures. |
| `packages/ui/` | Package manifest reserving a place for shared UI. Current components live in the web app. |
| `apps/app/` | Placeholder and scope for the authenticated product. |
| `apps/web/tests/`, `playwright.config.ts`, `scripts/capture-matrix.mjs` | Browser checks, axe checks, Playwright configuration, and a separate prerender screenshot script. |
| `.github/workflows/ci.yml` | npm install, Chromium install, lint, type check, build, and browser checks. |
| `docs/`, `research/` | Product, design, and engineering decisions, source register, buyer research, and extract notes. |

## Current system design and request flow

```mermaid
flowchart LR
    Visitor --> Router["Next.js App Router"]
    Router --> Layout["Root layout and route content"]
    Layout --> HTML["Rendered page"]
    HTML --> UI["Browser controls"]
    UI --> Theme["Theme preference in localStorage"]
    UI --> Demo["Synthetic map and demo state in React"]
    UI --> Preview["Platform module selection in React"]
    UI --> Contact["Pilot request preview in React"]
    UI --> Prototype["External climate prototype via link"]
```

1. Next.js renders the route with the shared layout. The work, audience, and insight detail routes enumerate their slugs with `generateStaticParams`. Work pages also define title and description metadata. The image handler generates the Open Graph graphic.
2. Client components attach interaction handlers after hydration. `SiteHeader` reads `sherpai-theme` from local storage, falls back to the system color scheme, then applies `data-theme` to the HTML element.
3. `MapReveal` uses a native range input and an SVG clipping region. The low-bandwidth toggle switches the same local graphic to a static view. `ProjectDemo` uses local React state for review, thermal, scan, routing, and solar demonstrations. Reloading resets these controls. The platform preview changes module labels and the evidence panel with local state.
4. The contact form prevents normal submission. A populated honeypot shows an error. A valid preview only updates the page state. The codebase has no submission API, authentication, database, model workers, analytics integration, or mail delivery adapter. The external prototype opens only when the visitor follows its link.
5. `next.config.ts` applies the same-origin content security policy and headers for framing, referrers, content sniffing, transport, and browser permissions. Review this config when adding a new network destination or asset type.

## How to make changes

| Task | Workflow |
|---|---|
| Add or update a project | Edit the case record in `work/[slug]/page.tsx`, the work index, and the project registry. Check the sitemap and homepage if they link to the project. Review the slug with the Open Graph image handler. The current traffic URL uses `traffic-routing` while the registry uses `geotraffic-ai`. Check both when changing traffic content. |
| Add a draft insight | Update both the insight index and the detail-route entry list. Update the sitemap if the entry should be listed. |
| Change theme or layout | Update shared token values and the consuming CSS. Check focus, narrow layouts, both themes, and reduced motion through the affected routes. |
| Change a demo | Keep source, sample, modeled, and review states explicit. Use synthetic inputs until imagery and data rights are confirmed. Check the labeled keyboard controls after edits. |
| Enable real contact delivery | Implement a server submission endpoint, input validation, abuse controls, and a delivery adapter with server-only credentials. Update notices and verify delivery separately. The current client honeypot protects only the preview path. |

Run these site checks when product code changes:

```sh
npm run lint
npm run typecheck
npm run build
npm run test:e2e
```

Playwright serves the production build on port 3001. Free that port or stop any local dev server using it before running the browser suite, since the config can reuse an existing server. The suite covers map interaction and navigation, the form preview, theme switching, axe checks, and viewport screenshots. CI installs Chromium. Local runs use the installed Chrome channel. See [design verification status](DESIGN_PLAN.md#implementation--verification-status) for recorded limitations.

## Proposed product workflow

The first live product increment is a web workspace for one approved footprint review project. The following design is a proposal. See the [product roadmap](ROADMAP.md) and [integration map](PLAN.md#project-integration-map) for sequencing and source repository boundaries.

```mermaid
flowchart LR
    Clients["Web first, mobile and desktop later"] --> API["Workspace API and permission checks"]
    API --> Assets["Project and asset registry"]
    Assets --> Jobs["Versioned analysis job"]
    Jobs --> Worker["Model worker"]
    Worker --> Candidates["Candidate layer with provenance"]
    Candidates --> Review["Human review and audit events"]
    Review --> Export["Versioned GIS export and method manifest"]
```

1. A workspace member registers imagery and a reference layer for an approved area. An asset records its source, license, coordinate reference system, date, and sensitivity.
2. The API checks organization, project, and geography permissions before accepting an analysis job. A separate worker processes inputs under a recorded model and method version. Preserve the input layer and store candidates as a separate output.
3. A reviewer confirms, rejects, or edits candidates. Keep a record of the decision, reason, evidence, prior state, and reviewer role. Use an agreed holdout sample to check errors and coverage.
4. Export the reviewed layer in the agreed GIS format with source, method, version, and scope metadata. For later clients, mobile adds scoped offline review and sync, and desktop adds local batch and large-file GIS workflows.
5. Adapt source-project code behind these contracts after checking its dependencies, rights, and permitted inputs. Keep live credentials, household records, contact records, and model checkpoints outside this repository.

Before integrating another workflow, trace its inputs, outputs, and ownership through the same boundaries. The roadmap covers the planned interfaces for imagery, models, persistence, and offline sync.
