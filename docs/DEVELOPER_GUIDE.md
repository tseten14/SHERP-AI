# SherpAI developer guide

The public website lives in `apps/web` and builds with npm workspaces and the Next.js App Router. The authenticated product is tracked in `apps/app` for a separate milestone.

**Navigate the tree:** [CODEMAP.md](CODEMAP.md) (routes → files), [apps/web/README.md](../apps/web/README.md) (web layout), [products/README.md](../products/README.md) (companions).

## Run and verify

Use Node.js 22 or newer. From the repository root:

```sh
npm ci
npm run dev
npm run lint
npm run typecheck
npm run build
npm run test:e2e
```

Run the check commands independently of the dev server. Playwright starts the production build on loopback port 3001 with the local inquiry adapter. CI installs Playwright Chromium, while the local configuration uses installed Chrome. To open the production build and make screenshots from HTTP:

```sh
INQUIRY_MODE=test npm run start --workspace=@sherpai/web -- --hostname 127.0.0.1 --port 3002
REVIEW_URL=http://127.0.0.1:3002 npm run screenshots --workspace=@sherpai/web -- after
```

Keep test mode on loopback. In that mode, `reviewer@example.test` exercises acceptance and `retry@example.test` fails the first attempt for an inquiry key and succeeds on retry with the same key. No email is sent. Captures and mobile lab results are written to `.review/`.

## Publication and content

- Update titles, canonical slugs, publication flags, summaries and statuses in `packages/content/src/index.ts`. The work index, case route, case image, featured work, audience recommendations and sitemap use that registry. Record aliases as permanent redirects in `apps/web/next.config.ts`.
- Case methods and sources live in `apps/web/src/lib/case-studies.ts`. See the [evidence register](WEBSITE_EVIDENCE.md) for rights and data boundaries. The demo fixture is versioned in `apps/web/src/lib/footprint-sample.ts`. The fixture ships with original drawing coordinates and never fetches tiles or a project layer.
- Insights live in `apps/web/src/lib/insights.ts`. Only finished entries belong in this list. The platform preview and draft terms are marked noindex and omitted from the sitemap.
- Keep CSS tokens and the token JSON aligned. The release uses a single light theme and local system fonts. The homepage atlas uses a responsive generated illustration and original map geometry. Native radio controls switch the view; CSS provides brief motion and honors reduced-motion settings. Interactive review decisions load only on the platform route.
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
