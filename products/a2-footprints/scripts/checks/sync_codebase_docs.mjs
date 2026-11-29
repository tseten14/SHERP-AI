/** Keeps docs/FILE_REFERENCE.md and docs/API_REFERENCE.md in sync with JSON catalogs. */
import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { resolve, relative, extname, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const catalog = JSON.parse(readFileSync(resolve(root, "docs/codebase-catalog.json"), "utf8"));
const api = JSON.parse(readFileSync(resolve(root, "docs/api-catalog.json"), "utf8"));
const extensions = new Set([".py", ".ts", ".tsx", ".css", ".sh", ".mjs", ".sql"]);
const excluded = new Set([
  "node_modules",
  "dist",
  "__pycache__",
  ".pytest_cache",
  ".venv",
  ".venv-model",
  ".runtime",
  ".local-db",
  "weights",
  "exports",
]);

function sourceFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) return excluded.has(entry.name) ? [] : sourceFiles(path);
    return extensions.has(extname(entry.name)) ? [relative(root, path).split(sep).join("/")] : [];
  });
}

const paths = catalog.groups.flatMap((group) => group.files.map((file) => file.path));
const known = new Set(paths);
const required = ["frontend", "backend", "scripts", "supabase"].flatMap((folder) =>
  sourceFiles(resolve(root, folder))
);
const missing = required.filter((path) => !known.has(path));
const stale = paths.filter((path) => !existsSync(resolve(root, path)));
if (known.size !== paths.length || missing.length || stale.length) {
  throw new Error(
    `Invalid file catalog. Missing: ${missing.join(", ")}; stale: ${stale.join(", ")}; duplicate entries: ${paths.length - known.size}`
  );
}

const routeKeys = new Set(api.routes.map((route) => `${route.method} ${route.path}`));
const declaredKeys = new Set();
for (const source of ["backend/pipeline/review_api.py", "backend/pipeline/agent/router.py"]) {
  const python = readFileSync(resolve(root, source), "utf8");
  const prefix = python.match(/APIRouter\(\s*prefix=["']([^"']+)["']/)?.[1] ?? "";
  for (const match of python.matchAll(/@(?:app|router)\.(get|post|delete|put|patch)\(\s*["']([^"']+)["']/g)) {
    declaredKeys.add(`${match[1].toUpperCase()} ${prefix}${match[2]}`);
  }
}
const routeDrift = [...declaredKeys].filter((key) => !routeKeys.has(key)).concat(
  [...routeKeys].filter((key) => !declaredKeys.has(key))
);
if (routeKeys.size !== api.routes.length || routeDrift.length) {
  throw new Error(`API documentation differs from route declarations: ${routeDrift.join(", ")}`);
}

const cell = (value) => value.replaceAll("|", "\\|").replaceAll("\n", " ");
const lines = [
  "# File reference",
  "",
  "Plain-language guide to every authored source file.",
  "The in-app Docs page reads `docs/codebase-catalog.json`.",
  "Edit that catalog, then run `npm run docs:sync`; `npm run docs:check` detects drift.",
  "",
  "See [Architecture](ARCHITECTURE.md) for request flow and [Development](DEVELOPMENT.md) for commands.",
  "",
];
for (const group of catalog.groups) {
  lines.push(`## ${group.title}`, "", group.description, "", "| File | Purpose |", "| --- | --- |");
  for (const file of group.files) lines.push(`| [${cell(file.path)}](../${file.path}) | ${cell(file.purpose)} |`);
  lines.push("");
}
const generated = `${lines.join("\n").trimEnd()}\n`;
const output = resolve(root, "docs/FILE_REFERENCE.md");
const apiLines = [
  "# API reference",
  "",
  "Shared with `docs/api-catalog.json`. Checked by `npm run docs:check`.",
  "",
  "The browser proxies `/api` to the review service. Requests send `X-CV-Area: ann_arbor` and `X-Reviewer`.",
  "Protected routes require `REVIEW_API_KEY` in `.env` (see [Development](DEVELOPMENT.md)).",
  "",
  "| Method | Route | Purpose | Handler |",
  "| --- | --- | --- | --- |",
  ...api.routes.map(
    (route) =>
      `| ${route.method} | ${cell(route.path)} | ${cell(route.purpose)} | [${route.handler}](../${route.source}) |`
  ),
  "",
];
const apiOutput = resolve(root, "docs/API_REFERENCE.md");
const apiGenerated = `${apiLines.join("\n").trimEnd()}\n`;
if (process.argv.includes("--check")) {
  if (!existsSync(output) || readFileSync(output, "utf8") !== generated) {
    throw new Error("File reference is out of date. Run npm run docs:sync.");
  }
  if (!existsSync(apiOutput) || readFileSync(apiOutput, "utf8") !== apiGenerated) {
    throw new Error("API reference is out of date. Run npm run docs:sync.");
  }
  console.log(`Documentation matches ${paths.length} files and ${routeKeys.size} API routes.`);
} else {
  writeFileSync(output, generated);
  writeFileSync(apiOutput, apiGenerated);
  console.log(`Updated docs/FILE_REFERENCE.md (${paths.length} files) and API_REFERENCE.md (${routeKeys.size} routes).`);
}