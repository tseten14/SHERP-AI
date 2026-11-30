# Local launchers

`npm run dev` starts SherpAI and its companion tools on one loopback HTTP port through [dev-server.mjs](./dev-server.mjs). Roadmate’s route assessment, methodology and account pages share the `/local-tools/autonomy-roadmate/` mount. The workspace opens at `/tools/autonomy-roadmate`.

`npm run dev:companions` starts standalone services through [dev-companions.mjs](./dev-companions.mjs). Pass one or more names to start a subset. The available names are `a2`, `satellite`, `thermal`, `traffic`, `ndc` and `roadmate`. Running the launcher with `--start-web` also starts the built Next.js host.

```sh
npm run dev
npm run dev:companions -- roadmate
npm run dev:companions -- a2 thermal
```

Standalone Roadmate listens at `http://127.0.0.1:8185/`. See the [companion inventory](../products/README.md) for dependencies and configuration.
