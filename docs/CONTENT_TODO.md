# Content and approval backlog

Priorities: **P0** blocks accurate public launch; **P1** needed for complete proof; **P2** improves polish.

| Priority | Item | Current handling |
|---|---|---|
| P0 | Confirm domain and public contact email | Use placeholders in configuration; mailto fallback cannot be live until supplied. |
| P0 | Approved founder bio and exact experience wording | No individual biography published until approved. |
| P0 | Written approval for project/organization names, client relationship wording, and public project descriptions | No organization logo or named buyer/client implication. |
| P0 | Privacy, security, data retention, and incident response policy | Mark statements as in progress; legal/security review needed before production. |
| P0 | Form delivery provider credentials and rate-limit deployment configuration | Keep server secrets in environment only; form test mode before production. |
| P1 | NDC live-demo capture and public demo walkthrough approval | Link omitted or clearly external; no staff quotes. |
| P1 | Molokaʻi approved area and sample-footprint geometry license; remove household-frame references | Do not use household or resident data. |
| P1 | Independent validation/QA results and uncertainty protocol for footprint detections | No accuracy number until documented. |
| P1 | CV-Scan-Satellite legally usable imagery and recording | Mark all sample imagery as sample. |
| P1 | ThermalPredict public wording, collaborator/co-author names, preprint link, award naming, and image rights | Avoid recognition and attribution claims until approved. |
| P1 | Ann Arbor permission, current development status, approved sample geometry, and results | No results or counts on public page. |
| P1 | Confirm current status and data licensing for Geotraffic AI route/map visual examples | Public page uses facts from `Traffic-GeoAI/README.md` and `autonomy-roadmate/README.md`; all contact-list functionality and records are excluded. |
| P1 | Review SolarTrace dataset freshness, source terms, imagery rights, and modeled estimate validation before showing live values | Public page is descriptive and contains no array/landfill records or numeric results. |
| P1 | Accessibility statement and accessibility review | Publish only after site audit. |
| P1 | Phase B evidence batch completion | First batch exists, but the requested 25–40 competitor sites, 100+ reviews, filing corpus, 30-target validation list, procurement award sample, and buyer interviews remain incomplete. The preliminary thesis must not be presented as validated. |
| P1 | Visual and browser verification | Fresh screenshots, Lighthouse, contrast measurement, reduced-motion check, and post-CSS E2E are unverified because Chrome exits with EPERM and local web-server binding returns EPERM in this environment. |
| P1 | pnpm lockfile | pnpm workspace config exists, but pnpm is unavailable locally and package registry DNS access failed. npm workspaces and package-lock currently drive the tested build/CI. |
| P0 | GitHub authentication for private repository publication | Local `gh auth status` reports the saved token for `tseten14` is invalid. Reauthenticate GitHub CLI before creating and pushing the private `SHERP-AI` repository. No repository has been created remotely. |
| P2 | Logo/wordmark and final font selection | Current text wordmark and system font fallback. |
| P2 | Asset licenses and descriptive alt text for all visual material | Use generated geometry only until asset rights are checked. |
| P2 | Legal review of terms and privacy policy | Boilerplate must be labeled draft until reviewed. |
| P2 | Additional language translations and locale review | English content structure only in initial increment. |
