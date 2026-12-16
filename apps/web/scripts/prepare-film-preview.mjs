import sharp from "sharp";
import { fileURLToPath } from "node:url";

const path = (name) =>
  fileURLToPath(new URL("../public/film/" + name, import.meta.url));
const poster = path("physical-world.webp");

// The cover takes up to 283 CSS pixels in the Watch the film control.
await Promise.all(
  [
    [320, ""],
    [576, "-2x"],
  ].map(([width, suffix]) =>
    sharp(poster)
      .resize({ width })
      .webp({ quality: 88, effort: 6 })
      .toFile(path(`physical-world-preview${suffix}.webp`)),
  ),
);
