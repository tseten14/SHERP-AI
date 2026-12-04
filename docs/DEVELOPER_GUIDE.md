# SherpAI developer guide

The website lives in `apps/web` and builds with npm workspaces and the Next.js App Router. It serves the account screens, signed-in workspaces, project gallery, and browser simulations.

Start with the [in-app system guide](SYSTEM_DESIGN.md) for service and data ownership, the [code map](CODEMAP.md) for entry points, and the [product guides](../products/README.md) for optional runtimes.

## Run and verify

Use Node.js 22.13 or newer. From the repository root:

```sh
npm ci
npm run dev
npm run lint
npm run typecheck
npm run build
npm run test:e2e
```

Run the check commands independently of the dev server. Playwright starts the production build on loopback port 3001 and runs headless Chromium. Install it with `npx playwright install chromium`. For local checks, set `INQUIRY_MODE=test`, `SHERPAI_GATE_USER`, `SHERPAI_GATE_PASSWORD`, `SHERPAI_GATE_SECRET`, and a scratch `SHERPAI_ACCOUNTS_DB` before building and running the tests. Build with `NEXT_PUBLIC_ANALYSIS_TOOLS=1` to include the companion directory checks. CI generates temporary gate credentials and uses a scratch account database.

Follow the [Mapping setup](DEPLOYMENT_GUIDE.md) to start PySpark, PostGIS, and the trained MapDiff model. Set the two mapping fixture directories described in [System design](SYSTEM_DESIGN.md#verification-and-maintenance) to exercise publication and the Driving Simulation handoff. Run the mounted CV capture test separately against the integrated launcher. The Next.js production test server does not mount local Vite companion tools.

Run each companion's own suite from its product directory. Follow the [A2 instructions](../products/a2-footprints/README.md#tests-and-documentation-maintenance) for its disposable database, the [GeoData runner](GEODATA_ENGINE.md#storage-and-verification) for PySpark and the restricted runtime role, and the [Real Estate checklist](real-estate/TEST_REPORT.md) for synthetic provider fixtures and enquiry storage.

To start the production build on loopback and make screenshots:

```sh
INQUIRY_MODE=test npm run start --workspace=@sherpai/web -- --hostname 127.0.0.1 --port 3002
REVIEW_URL=http://127.0.0.1:3002 npm run screenshots --workspace=@sherpai/web -- after
```

Keep test mode on loopback. In that mode, `reviewer@example.test` exercises acceptance and `retry@example.test` fails the first attempt for an inquiry key and succeeds on retry with the same key. No email is sent. Captures and mobile lab results are written to `.review/`.

## Accounts and navigation

- `src/proxy.ts` gates workspace routes. Login, signup and logout use form POSTs with same-origin validation, local return paths, and 303 redirects. Account responses are marked `no-store`. The server sets or clears the HTTP-only session cookie using the same cookie scope.
- The shared account layout and sign-in controls are in `src/components/account-layout.tsx` and `src/components/sign-in-form.tsx`. Login tests use a clean browser context. Playwright setup gives the other projects a separate authenticated storage state.
- Work is the project reading directory. The former Insights routes have been removed from navigation and the sitemap.

## Driving Simulation

- The Three.js renderer, worker, fixed-step explorer loop, and route planner live in `src/features/realworld/`. [Driving architecture](architecture/REALWORLD_SIMULATION.md) covers worker handoffs, rendering profiles and route costing.
- The [Blender asset guide](realworld-blender/README.md) covers street furniture, surface textures, export budgets, matched camera captures and measurements.
- The default drive starts at Munger and selects Hadley as the destination with a 2 km scene radius. Balanced is the default rendering profile. Drag changes the camera angle without changing the driver input, route, or playback. Performance is the label for the persisted `Low` profile. The worker skips yellow pavement centerline generation for this workspace. The minimap draws the selected route, and the route planner displays maneuver instructions.
- Truck routing applies the semitrailer profile through `src/lib/map-route-costing.ts` and the Valhalla route proxy. Use `truck-routing.spec.ts`, `realworld.spec.ts`, and `realworld-motion.spec.ts` when changing route choices, streaming, braking or contact behavior. The [asset guide](architecture/TRIPO_ASSETS.md) describes the bundled Blender and Higgsfield finishes, which render without service credentials.
- The [Testbed Milestone 0 audit](testbed/00-audit.md) records the simulation clock, lead actor, track export, map evidence and the proposed separation needed for a repeatable runner.

## Publication and content

- Update titles, canonical slugs, publication flags, summaries and statuses in `packages/content/src/index.ts`. The work index, case route, case image, featured work, audience recommendations and sitemap use that registry. Record aliases as permanent redirects in `apps/web/next.config.ts`.
- Case methods and sources live in `apps/web/src/lib/case-studies.ts`. See the [evidence register](WEBSITE_EVIDENCE.md) for rights and data boundaries. The demo fixture is versioned in `apps/web/src/lib/footprint-sample.ts`. The fixture ships with original drawing coordinates and never fetches tiles or a project layer.
- The platform preview and draft terms are marked noindex and omitted from the sitemap.
- Keep CSS tokens and the token JSON aligned. Use the shared light and dark themes and local fonts. Check workspace controls, labels, focus, and map dimensions at desktop and phone widths. [Frontend foundations](FRONTEND_DESIGN_SYSTEM.md)
- At build time, set `NEXT_PUBLIC_SITE_URL` to the approved HTTPS origin and `SITE_INDEXABLE=true` only for production. Vercel preview builds are forced to noindex, and other review builds should leave indexing disabled. Allow crawlers to read noindex tags. Protect private previews with hosting access controls.

## Inquiry delivery

Use [the environment example](../apps/web/.env.example) as a template. Put development values in the ignored `apps/web/.env.local` and secrets in the hosting environment for staging or production. The contact page and API read the delivery configuration at runtime.

| Setting | Required value |
|---|---|
| `INQUIRY_MODE` | `resend` enables live sending only when all required settings are valid. |
| `INQUIRY_ORIGIN` | Exact HTTPS origin for the active environment. Browser requests from other origins are rejected. |
| `INQUIRY_FROM_EMAIL` | Sender address on a verified Resend sending domain. |
| `INQUIRY_TO_EMAIL` | Approved monitored recipient mailbox. Use a separate approved staging inbox for prelaunch checks. |
| `RESEND_API_KEY` | Server-side Resend sending key. |
| `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` | A dedicated Upstash Redis REST endpoint and write token. Rates are enforced across application instances. |
| `INQUIRY_HASH_KEY` | Unique, random server secret of at least 32 characters for short-lived rate counter keys. |
| `INQUIRY_PUBLIC_EMAIL` | Optional approved public fallback address when the form is unavailable. |

The API accepts same-origin JSON only, checks a 12 KiB streamed body limit and bounds fields. The browser preserves the input on error and retries unchanged content using the same random idempotency key. Resend retains the key for 24 hours. Loading a new page or editing the inquiry starts a new submission. A `202` confirms acceptance by the configured adapter. Confirm inbox delivery through provider events or the approved mailbox.

Shared Redis counters enforce 5 accepted API attempts per reply-address digest and 30 total per site over 15-minute windows. The API returns 429 if the limit is exceeded and fails closed if rate limiting is unavailable. Use host-level request throttling on `POST /api/inquiries` before enabling public traffic to limit upstream bursts. Review proxy controls and route timeouts for the chosen host. The endpoint writes no submissions to a site database. The provider and receiving mailbox handle message content.

Provider and quota operations have bounded timeouts. The route logs a generated request reference and outcome without personal data. Check corresponding provider events when a response times out or delivery cannot be confirmed. Approve mailbox retention, access and the privacy contact before launch.

The Content Security Policy restricts browser connections to the site origin. Delivery and quota calls run on the server. Static App Router bootstrap scripts and inline styles retain the existing inline allowances. The map uses inline drawing markup and the CSV is a browser download. Check CSP again if browser services or external assets are introduced.

[Resend email endpoint](https://resend.com/docs/api-reference/emails/send-email) · [Resend idempotency](https://resend.com/changelog/idempotency-keys) · [Upstash Redis REST API](https://upstash.com/docs/redis/features/restapi)

## Product boundaries

The public preview runs on synthetic data. See the [product roadmap](ROADMAP.md) and [companion modules](PLAN.md#companion-modules) for future identity, data access, workflow and infrastructure work. Only this repository is required to build and run the stack.
