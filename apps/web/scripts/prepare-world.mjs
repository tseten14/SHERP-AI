// World Simulation runs in a browser frame and imports modules outside Next.
// Keep its dependencies on the same locked versions as the host application.
// Copy only its browser entry points, transitive ES modules and licenses.
import ts from "typescript";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const runtime = fileURLToPath(new URL("../public/map-runtime/", import.meta.url));
const modules = {
  three: [
    "LICENSE",
    "build/three.module.js",
    "build/three.core.js",
    "examples/jsm/loaders/GLTFLoader.js",
    "examples/jsm/utils/BufferGeometryUtils.js",
    "examples/jsm/utils/SkeletonUtils.js",
  ],
  "maplibre-gl": ["LICENSE.txt", "dist/maplibre-gl.mjs", "dist/maplibre-gl.css"],
};
for (const [name, paths] of Object.entries(modules)) {
  const source = resolve(dirname(fileURLToPath(import.meta.resolve(name))), "..");
  for (const path of paths) {
    const dest = resolve(runtime, name, path);
    await mkdir(dirname(dest), { recursive: true });
    await copyFile(resolve(source, path), dest);
  }
}

// Both renderers use the same registered footprints and architectural mesh builders.
// Their only import is type-only, so the browser module has no runtime dependencies.
const landmarks = await readFile(
  new URL("../src/features/realworld/campus-landmarks.ts", import.meta.url),
  "utf8",
);
const { outputText } = ts.transpileModule(landmarks, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
await writeFile(resolve(runtime, "campus-landmarks.mjs"), outputText);
