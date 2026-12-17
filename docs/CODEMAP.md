# Where to change SherpAI

Start with the URL. Next.js resolves pages under [apps/web/src/app](../apps/web/src/app). Paths in the last column are relative to [apps/web/src](../apps/web/src). The `(workspace)` route group shares a layout without adding a URL segment. Each row lists a filesystem route, so dynamic parameters appear in square brackets.

## Website and accounts

| URL | Purpose | Start here |
| --- | --- | --- |
| `/` | Home, film, projects and workspace directory | `app/page.tsx`, `components/site/launch-film.tsx`, `components/workspace/workspace-index.tsx` |
| `/login` | Account entry and return path | `app/login/page.tsx`, `components/account/` |
| `/signup` | Registration and password feedback | `app/signup/page.tsx`, `components/account/signup-passwords.tsx` |
| `/settings` | Account, logout and guides | `app/settings/page.tsx` |
| `/settings/[guide]` | [User guide](USER_GUIDE.md) and [Developer guide](SYSTEM_DESIGN.md) | `app/settings/[guide]/page.tsx`, `app/settings/guide-contents.tsx`, `lib/site-guides.mjs`, `lib/read-repo-doc.ts`, `lib/render-doc.tsx` |
| `/gaming-simulation` | Local Mac launcher, gallery and in-page Free Roam player | `app/gaming-simulation/page.tsx`, `app/gaming-simulation/showcase.tsx`, `app/gaming-simulation/actions.tsx`, `app/gaming-simulation/player.tsx` |
| `/work` | Project directory | `app/work/page.tsx`, `components/site/project-plates.tsx` |
| `/work/[slug]` | Case studies | `app/work/[slug]/page.tsx`, `lib/case-studies.ts` |
| `/platform` | Footprint review example | `app/platform/page.tsx`, `components/site/footprint-review.tsx` |
| `/capabilities` | Capability directory | `app/capabilities/page.tsx` |
| `/audiences/[slug]` | Audience pages | `app/audiences/[slug]/page.tsx` |
| `/approach` | Methods | `app/approach/page.tsx` |
| `/accessibility` | Accessibility information | `app/accessibility/page.tsx` |
| `/privacy` | Privacy information | `app/privacy/page.tsx` |
| `/terms` | Terms of use | `app/terms/page.tsx` |

## Workspaces

| URL | Purpose | Start here |
| --- | --- | --- |
| `/map` | Explore, search, compare routes and inspect features | `app/(workspace)/map/`, `components/navigation/app.tsx`, `components/navigation/directions/` |
| `/maps/realworld-simulation` | Driving Simulation | `app/(workspace)/maps/realworld-simulation/`, `features/realworld/simulator.tsx`, `features/realworld/world.worker.ts` |
| `/maps/gaming-simulation` | World Simulation | `app/(workspace)/maps/gaming-simulation/client.tsx` and the [embedded runtime](../apps/web/public/gaming-simulation/) |
| `/maps/real-estate` | Properties, parcel layers and tours | `features/real-estate/workspace.tsx`, `lib/real-estate/` |
| `/tools/geodata-engine` | Data Ingestion Pipeline | `app/(workspace)/tools/geodata-engine/`, `features/mapping/`, [GeoData](../products/mapping/geodata-engine/) |
| `/tools/mapdiff-ai` | Model lab and map comparison | `app/(workspace)/tools/mapdiff-ai/`, `features/mapping/`, [MapDiff](../products/mapping/mapdiff-ai/) |
| `/tools/[tool]` | Seven Analysis registrations, including local-only Geo-Video | `lib/companion-apps.ts`, `lib/companion-mount.mjs`, `app/api/workspace/[tool]/route.ts`, `components/workspace/companion-pane.tsx`, [product directory](../products/README.md) |

Several workspace pages return `null`. Their metadata lives in `page.tsx`, while `components/workspace/shell.tsx` mounts and retains the actual map or companion. The two Mapping pages supply their own children. Start with `lib/workspace-directory.ts` for ordering and `lib/mapping-tools.ts` for Mapping labels. When adding a tool, check the shell, directory, frame policy and readiness probe together.

## Cross-cutting changes

| Change | Files and checks |
| --- | --- |
| Sign-in or session lifetime | `proxy.ts`, `app/api/login/`, `app/api/signup/`, `app/api/logout/`, `lib/site-gate.mjs`. `lib/accounts.mjs` selects SQLite or the `lib/account-postgres.mjs` adapter. Run the Node tests and the site suite. |
| Login and homepage film | `components/site/launch-film.tsx`, [media and captions](../apps/web/public/film/), `proxy.ts` guest allowance and [production notes](../marketing/physical-world/RENDER.md). Test signed-out playback and the Home dialog. |
| Ask SherpAI | `components/site/site-assistant.tsx`, `app/api/chat/route.ts`, `lib/site-chat.ts`, [user guide](USER_GUIDE.md) and [assistant specs](../apps/web/tests/site/assistant.spec.ts). |
| Game transport or package | `app/gaming-simulation/launcher.ts`, `app/gaming-simulation/player-transport.ts`, `app/api/gaming-simulation/`, [integrated gateway](../scripts/dev-server.mjs), [native launcher](../products/simulation/gaming-simulation/scripts/launcher.mjs) and [player protocol](../products/simulation/gaming-simulation/scripts/web-player.mjs). |
| Geo-Video | [Standalone loopback service](../products/vision/geo-video/api.py), [player](../products/vision/geo-video/ui/), [local setup](../products/vision/geo-video/README.md) and [workspace specs](../apps/web/tests/site/geo-video.spec.ts). |
| Map request or layer | `app/api/map/`, `lib/map/`, `lib/map-route-costing.ts`. Follow the [Explore guide](MAP.md) and verify the explore suite. |
| Service contract | `app/api/` and [API reference](API_REFERENCE.md). The [mapping contracts](../packages/mapping-contracts/python/) are shared by the Python services. |
| Project copy or visual style | [Project registry](../packages/content/src/index.ts), [tokens](../packages/tokens/src/), `app/layout.tsx` and feature CSS. |
| Assets, databases and local launch | [Map inventory](../apps/web/map-data/README.md), [preparation](../data-pipeline/README.md), [optional services](../services/README.md) and [launchers](../scripts/README.md). |
| Test or release | [Web test suites](../apps/web/tests/README.md), [CI](../.github/workflows/ci.yml), [deployment](DEPLOYMENT_GUIDE.md). |

Update this table when a page moves. `npm run docs:check` compares it with the App Router and checks the source paths in these tables.
