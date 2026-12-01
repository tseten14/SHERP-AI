import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Load a markdown file from the repo `docs/` folder in dev or a monorepo deploy. */
export function readRepoDoc(filename: string) {
  const candidates = [
    join(process.cwd(), "docs", filename),
    join(process.cwd(), "..", "..", "docs", filename),
  ];
  const path = candidates.find((candidate) => existsSync(candidate));
  if (!path) {
    throw new Error(`Could not find docs/${filename}`);
  }
  return readFileSync(path, "utf8");
}
