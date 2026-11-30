import {
  reconstructCanopy,
  type CanopyJob,
  type CanopyMesh,
} from "./canopy-survey";

export type CanopyRequest = CanopyJob & { id: number };
export type CanopyResult = { id: number; mesh?: CanopyMesh };
let source: Promise<ArrayBuffer> | undefined;
let latest = 0;
self.onmessage = async (event: MessageEvent<CanopyRequest>) => {
  const job = event.data;
  latest = job.id;
  try {
    source ??= fetch("/realworld/capture/canopy.bin").then((r) => {
      if (!r.ok) throw Error("Capture unavailable");
      return r.arrayBuffer();
    });
    const bytes = await source;
    if (latest !== job.id) return;
    const mesh = reconstructCanopy(bytes, job);
    self.postMessage(
      { id: job.id, mesh },
      {
        transfer: [
          mesh.positions.buffer,
          mesh.colors.buffer,
          mesh.anchors.buffer,
          mesh.dimensions.buffer,
        ],
      },
    );
  } catch {
    source = undefined;
    self.postMessage({ id: job.id });
  }
};
