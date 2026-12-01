# Decisions

## D1 — Product name

- **Decision:** use **SHERP-AI** in the repository, site, metadata, and product shell.
- **Alternatives:** SHERP-IT from the pasted prompt; another brand.
- **Reason:** founder correction in the active request.

## D2 — Repository boundary

- **Decision:** `SHERP-AI` is the single canonical repository. Companion apps live in `products/` and are developed here—not synced from other checkouts at build or run time.
- **Alternatives:** keep multiple independent git roots and copy modules ad hoc; or combine every legacy folder wholesale.
- **Reason:** one clone reduces credential and licensing risk, gives one CI surface, and matches how `npm run dev` orchestrates the site and companions.

## D9 — No external repo dependency

- **Decision:** do not document or implement runtime dependencies on sibling repositories, git submodules, or paths outside this repo root. Historical standalone repos may remain as archives only.
- **Reason:** the merged monorepo is complete for day-to-day work; independence is a requirement for deployment, onboarding, and deletion of legacy remotes.

## D3 — Public identity and evidence

- **Decision:** omit client/partner names, logos, testimonials, addresses, and numerical performance claims unless separately approved and evidenced. Describe only the project facts supplied in the brief or project READMEs. Keep project publication permission distinct from factual verification.
- **Alternatives:** treat project names in the brief as permission to publish all affiliations.
- **Reason:** the brief's privacy and publication rules require written approval for named organizations and restrict personal/household records.

## D4 — Unified product architecture

- **Decision:** use one product shell with shared identity, project and geography context, map/layer contracts, export contracts, and modular analysis workspaces. Integrate proven modules behind APIs and adapt them incrementally.
- **Alternatives:** present separate applications under one logo; copy all app code into one frontend immediately.
- **Reason:** the source projects span Next.js, React/Vite, React/TanStack, FastAPI, Express, Supabase, MongoDB, Postgres, and SQLite. A shared product model and staged API integration reduce breakage and keep deployment options open.

## D5 — Initial visual identity

- **Decision:** cartographic field layers with quiet UI, signal teal, detection amber, neutral blue-gray, responsive light/dark tokens, and Arial system fallbacks until font assets are selected.
- **Alternatives:** thematic mountain imagery, generic AI gradients, highly decorative editorial typography.
- **Reason:** map layers and review states are already meaningful visual materials; restrained system fonts avoid external font requests and simplify first paint.

## D6 — Unconfirmed buyer and product assumptions

- **Decision:** all demand, pilot, procurement, and buyer-behavior claims remain labeled hypotheses until supported by cited sources or buyer interviews.
- **Alternatives:** use common market generalizations as site copy.
- **Reason:** the founder's brief explicitly requires evidence grading and separate SAY / INFER / ASSUME labels.

## Headline options

1. Missing map data, found and made usable.
2. Find the gaps. Review the evidence. Put data to work.
3. Make overlooked places visible in the data.
4. From image to evidence-ready map layers.
5. Geospatial AI for the places maps miss.

**Selected direction:** “Find the gaps. Review the evidence. Put data to work.” It describes the workflow without implying comprehensive detection or guaranteed accuracy.

## M1 self-review

- Corrected the repository and brand name to SHERP-AI.
- Kept sibling project data and source trees outside the new repo.
- Added a typed project registry; Geotraffic AI and SolarTrace are now represented from read-only sibling project READMEs supplied by the founder. Public details remain limited to those files, and contact records, personal data, and unsupported affiliations are excluded.
- Recorded the architecture tradeoff created by combining heterogeneous source apps.
- Remaining visual review: browser automation and Lighthouse were blocked by local Chrome process restrictions and localhost bind denial. Build, lint, and typecheck pass, but those checks are not claimed as visual, accessibility, or performance certification.

## D7 — Research-limited offer order

- **Decision:** order the capabilities page with CV gap review first, followed by geospatial quality, MRV, policy applications, energy, and cited assistants.
- **Alternatives:** preserve the original list or imply all offers are equally ready.
- **Reason:** the first research batch found the closest available proof for human-reviewed CV gap work, while the other offer areas lack comparably direct support. The source set is limited and does not establish market demand; the page says so.

## D8 — Browser verification boundary

- **Decision:** do not mark Lighthouse, WCAG 2.2 AA, mobile screenshot review, or current E2E checks as passed without a fresh successful browser run after the final visual edits.
- **Alternatives:** rely on an earlier E2E pass from before the final CSS revision.
- **Reason:** the current environment terminates Chrome child processes with EPERM and blocks local server binding. Prior passing results do not cover the latest UI.
