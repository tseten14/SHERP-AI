/**
 * Vercel builds from products/climate/ndc-data-explorer only — copy SherpAI tokens when present.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const monorepoTokens = path.resolve(root, "../../../packages/tokens/src");
const vendorDir = path.join(root, "frontend/src/vendor/tokens");

if (!fs.existsSync(monorepoTokens)) {
  if (!fs.existsSync(path.join(vendorDir, "companion.css"))) {
    console.error(
      "[sync-design-tokens] Missing packages/tokens and vendored fallback",
    );
    process.exit(1);
  }
  process.exit(0);
}

fs.mkdirSync(vendorDir, { recursive: true });
for (const name of ["styles.css", "chrome.css", "companion.css"]) {
  fs.copyFileSync(
    path.join(monorepoTokens, name),
    path.join(vendorDir, name),
  );
}
console.log("[sync-design-tokens] Copied tokens into frontend/src/vendor/tokens");