import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const gallery = join(
  process.env.SHERPAI_GAME_DATA ||
    join(homedir(), "Library/Application Support/SherpAI/Gaming Simulation"),
  "gallery",
);
const files = [
  "ann-arbor.webp",
  "free-roam-drive.webp",
  "free-roam-cabin.webp",
];

export function cityCapturesAvailable() {
  return files.every((name) => existsSync(join(gallery, name)));
}

export function capturePath(name: string) {
  return files.includes(name) ? join(gallery, name) : null;
}
