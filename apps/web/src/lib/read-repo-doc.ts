import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Settings reads the guides at build time. Ask SherpAI reads the user guide
 * on request, so next.config.ts must also include it in the chat server bundle.
 * The working directory can be the repository root or apps/web.
 */
export function readRepoDoc(filename: string) {
  // Tracing a computed filename pulls in every report, capture and film under
  // docs/. The chat route explicitly includes its one runtime file instead.
  const candidates = [
    join(/*turbopackIgnore: true*/ process.cwd(), "docs", filename),
    join(/*turbopackIgnore: true*/ process.cwd(), "..", "..", "docs", filename),
  ];
  const path = candidates.find((candidate) => existsSync(candidate));
  if (!path) {
    throw new Error(`Could not find docs/${filename}`);
  }
  return readFileSync(path, "utf8");
}
