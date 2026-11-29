# Documentation index

| Guide | Audience | Contents |
| --- | --- | --- |
| [HOW_IT_WORKS.md](HOW_IT_WORKS.md) | Reviewers, stakeholders | Scan → review → export workflow in plain language |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Developers | Request flow, modules, and where to change behavior |
| [DEVELOPMENT.md](DEVELOPMENT.md) | Developers | Setup, commands, environment variables, testing |
| [FILE_REFERENCE.md](FILE_REFERENCE.md) | Developers | Every source file (generated from `codebase-catalog.json`) |
| [API_REFERENCE.md](API_REFERENCE.md) | Developers | Every HTTP route (generated from `api-catalog.json`) |
| [GEOGRAPHY_AND_TUNING.md](GEOGRAPHY_AND_TUNING.md) | Operators | CRS, grid size, imagery, and SAM 3 tuning for Ann Arbor |
| [PORTING_NOTES.md](PORTING_NOTES.md) | Maintainers | How this repo relates to the Harvard CV footprints project |
| [SUPABASE_SETUP.md](SUPABASE_SETUP.md) | Operators | Optional migration from local Postgres to hosted Supabase |

**In the app:** open **Docs** from the map workspace for the same material plus a searchable file catalog.

After editing `docs/codebase-catalog.json` or `docs/api-catalog.json`, run:

```sh
npm run docs:sync
npm run docs:check
```