import { writeFile } from "node:fs/promises";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { createCarModel } from "../src/components/navigation/vehicle/model.ts";

class ExportFileReader {
  result: ArrayBuffer | null = null;
  onloadend?: () => void;

  readAsArrayBuffer(blob: Blob) {
    void blob.arrayBuffer().then((result) => {
      this.result = result;
      this.onloadend?.();
    });
  }
}

// The binary exporter only needs FileReader.readAsArrayBuffer for this asset.
Object.assign(globalThis, { FileReader: ExportFileReader });
const asset = await new GLTFExporter().parseAsync(createCarModel(true), {
  binary: true,
  trs: true,
});
if (!(asset instanceof ArrayBuffer))
  throw Error("Expected a binary glTF asset.");
await writeFile(
  new URL("../public/map-models/ann-arbor-compact-v1.glb", import.meta.url),
  Buffer.from(asset),
);
console.log("Generated " + asset.byteLength + " bytes of glTF.");
