# Root scripts

## `dev-companions.mjs`

Started by `npm run dev` and `npm run dev:companions`.

- With `--dev-web`: runs the selected companion tools **and** `next dev` for `@sherpai/web`.
- Companion names: `a2`, `satellite`, `thermal`, `traffic`, `ndc` (see [products/README.md](../products/README.md)).

Port assignments and iframe URLs are documented in [docs/CODEMAP.md](../docs/CODEMAP.md) and defined in [companion-apps.ts](../apps/web/src/lib/companion-apps.ts).

```sh
npm run dev:companions -- a2 thermal   # subset of tools, no Next.js
npm run dev                            # all tools + site
```