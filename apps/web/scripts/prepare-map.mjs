// Serve MapLibre's matching ES module worker from the same origin as the page.
import { copyFile, mkdir } from "node:fs/promises";
const directory = new URL("../public/map-runtime/", import.meta.url);
await mkdir(directory, { recursive: true });
await copyFile(new URL(import.meta.resolve("maplibre-gl/dist/maplibre-gl-worker.mjs")), new URL("worker.mjs", directory));
