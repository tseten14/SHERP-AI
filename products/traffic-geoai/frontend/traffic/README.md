# Traffic GeoAI frontend

Start with the [product guide](../../README.md) to choose the shared SherpAI stack or standalone Express server. This Vite app needs an API for analysis. A static preview only serves the UI.

From this folder, `npm run dev` opens the Vite server at [8080/traffic/](http://127.0.0.1:8080/traffic/). Its [proxy](vite.config.ts) expects Express on port 3000. The Ann Arbor city option is specific to the SherpAI mount.

Run `npm test` for the frontend tests, `npm run lint` for ESLint and `npm run build` to write `dist/`. See the [code guide](CODEBASE_DOCUMENTATION.md) for request selection, geometry and result interpretation.
