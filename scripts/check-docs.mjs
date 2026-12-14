import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const source = "apps/web/src";
const read = (file) => readFileSync(join(root, file), "utf8");
const problems = [];

function compare(file, implemented, documented) {
  for (const route of implemented)
    if (!documented.has(route)) problems.push(file + " is missing " + route);
  for (const route of documented)
    if (!implemented.has(route))
      problems.push(file + " lists a removed route " + route);
}

// Route groups organize source files without contributing a URL segment.
const app = join(root, source, "app");
const pages = new Set();
const handlers = new Set();
for (const file of readdirSync(app, { recursive: true })) {
  const parts = file.split(sep);
  const name = parts.pop();
  if (
    !/^(page|route)\.[jt]sx?$/.test(name) ||
    parts.some((part) => part.startsWith("_"))
  )
    continue;
  const path = "/" + parts.filter((part) => !part.startsWith("(")).join("/");
  if (name.startsWith("page.")) {
    pages.add(path);
    continue;
  }
  const endpoint = path.replace(/\[([^\]]+)\]/g, "{$1}");
  const code = readFileSync(join(app, file), "utf8");
  const methods = code.matchAll(
    /^export (?:async )?(?:function|const) (GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)\b/gm,
  );
  const previous = handlers.size;
  for (const [, method] of methods) handlers.add(method + " " + endpoint);
  if (handlers.size === previous)
    problems.push("Check handler exports in " + file);
}

const codeMap = read("docs/CODEMAP.md");
const api = read("docs/API_REFERENCE.md");
// Only the first table column declares a route. Examples can include query strings.
function entries(text, pattern) {
  return new Set(Array.from(text.matchAll(pattern), (m) => m[1]));
}
compare("docs/CODEMAP.md", pages, entries(codeMap, /^\|\s*`(\/[^`]*)`/gm));
compare(
  "docs/API_REFERENCE.md",
  handlers,
  entries(api, /^\|\s*`([A-Z]+ \/api\/[^`?]+)(?:\?[^`]*)?`/gm),
);
for (const [, path] of codeMap.matchAll(
  /`((?:app|components|features|lib)\/[^`]+|proxy\.ts)`/g,
)) {
  if (!existsSync(join(root, source, path)))
    problems.push("docs/CODEMAP.md references missing " + path);
}

const guides = [
  "README.md",
  "SECURITY.md",
  "apps/README.md",
  "apps/app/README.md",
  "apps/web/README.md",
  "apps/web/tests/README.md",
  "apps/web/map-data/README.md",
  "apps/web/src/features/realworld/README.md",
  "packages/README.md",
  "products/README.md",
  "scripts/README.md",
  "services/README.md",
  "data-pipeline/README.md",
  "apps/web/scripts/README.md",
  ...readdirSync(join(root, "products"), { withFileTypes: true })
    .filter((item) => item.isDirectory() && !item.name.startsWith("."))
    .map((item) => join("products", item.name, "README.md")),
  ...readdirSync(join(root, "docs"), { recursive: true })
    .filter((file) => file.endsWith(".md"))
    .map((file) => join("docs", file)),
];

// Settings renders only application paths and HTTPS links as clickable links.
const inApp = new Set(
  ["docs/USER_GUIDE.md", "docs/SYSTEM_DESIGN.md"].map((path) =>
    join(root, path),
  ),
);
function matchesPage(path) {
  const segments = path.split("/");
  return [...pages].some((page) => {
    const parts = page.split("/");
    return (
      parts.length === segments.length &&
      parts.every(
        (part, i) =>
          part === segments[i] || (part.startsWith("[") && segments[i]),
      )
    );
  });
}

function hasHeading(path, fragment) {
  const headings = readFileSync(path, "utf8").matchAll(/^#{1,6}\s+(.+)$/gm);
  for (const [, title] of headings) {
    const slug = title
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}_ -]/gu, "")
      .replaceAll(" ", "-");
    if (slug === fragment) return true;
  }
  return false;
}

for (const file of guides) {
  if (!existsSync(join(root, file))) {
    problems.push("Missing guide " + file);
    continue;
  }
  const text = read(file).replace(/^```[^]*?^```/gm, "");
  // Allow parenthesized Next.js groups in local Markdown destinations.
  for (const [, target] of text.matchAll(
    /\]\(((?:[^()\s]|\([^()\s]*\))+)\)/g,
  )) {
    const [location, fragment] = target.split("#");
    const [path] = location.split("?");
    if (inApp.has(join(root, file)) && !target.startsWith("https://")) {
      if (!matchesPage(path))
        problems.push(file + " has an invalid app link " + target);
      continue;
    }
    if (/^(?:[a-z]+:|\/)/i.test(path)) continue;
    const destination = path
      ? resolve(root, dirname(file), decodeURIComponent(path))
      : join(root, file);
    if (!existsSync(destination)) {
      problems.push(file + " links to missing " + path);
    } else if (
      fragment &&
      destination.endsWith(".md") &&
      !hasHeading(destination, decodeURIComponent(fragment))
    ) {
      problems.push(file + " links to a missing heading " + target);
    }
  }
}

if (problems.length) {
  console.error(problems.join("\n"));
  process.exitCode = 1;
} else {
  console.log(
    "Checked %d guides, %d pages and %d API methods.",
    guides.length,
    pages.size,
    handlers.size,
  );
}
