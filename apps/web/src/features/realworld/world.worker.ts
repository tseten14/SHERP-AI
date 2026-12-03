import {
  loadBuildingEvidence,
  withBuildingEvidence,
} from "./building-evidence";
import type { InventoryQuality } from "./validate-inventory";
import { sceneObjects, type SceneObject } from "./scene-object";
import { elevation, surfaceAt } from "./terrain";
import { geometry } from "./geometry";
import { prepareRenderMesh, type RenderMesh } from "./mesh-upload";
import { TrafficNetwork, type TrafficLayout } from "./traffic-network";
import { inventory, type Source } from "./sources";
import type { Coord, Radius } from "./geo";

export type WorldRequest = { center: Coord; radius: Radius; id: number };
export type World = Omit<ReturnType<typeof geometry>, "meshes"> & {
  meshes: RenderMesh[];
  trafficLayout: TrafficLayout;
  objects: SceneObject[];
  quality: InventoryQuality;
  center: Coord;
  radius: Radius;
  source: Source;
  originElevation: number | null;
  elevationSource?: string;
  truncated: boolean;
  missing: number;
  acquireMs: number;
  meshMs: number;
};
export type WorldMessage = { id: number } & (
  { progress: string } | { error: string } | { world: World }
);

let pending: AbortController | undefined;
const scope = self as unknown as {
  postMessage(message: WorldMessage, transfer?: Transferable[]): void;
  onmessage: ((event: MessageEvent<WorldRequest>) => void) | null;
};

scope.onmessage = async ({ data: { center, radius, id } }) => {
  pending?.abort();
  const request = new AbortController();
  pending = request;
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(15000)]);
  try {
    const start = performance.now();
    scope.postMessage({ id, progress: "Loading geographic layers…" });
    const [data, ground, evidence] = await Promise.all([
      inventory(center, radius, signal),
      elevation(center, radius, signal).catch(() => ({
        at: () => 0,
        origin: null,
        source: "Flat ground fallback",
      })),
      loadBuildingEvidence(center, radius),
    ]);
    signal.throwIfAborted();
    const acquired = performance.now();
    scope.postMessage({ id, progress: "Building terrain and city geometry…" });
    const features = withBuildingEvidence(data.features, evidence);
    const result = geometry(center, radius, features, ground.at, ground.origin !== null);
    const groundAt = (x: number, z: number) => surfaceAt(result.grid, x, z);
    const objects = sceneObjects(
      features,
      center,
      radius,
      groundAt,
      data.sourceDates,
      new Map(
        result.colliders.flatMap((c) =>
          c.roofField ? [[c.roofField.sourceId, c.roofField] as const] : [],
        ),
      ),
    );
    const world: World = {
      ...result,
      objects,
      meshes: result.meshes.map(prepareRenderMesh),
      trafficLayout: new TrafficNetwork(
        result.roads,
        objects,
        result.parkingAreas,
        result.colliders,
        groundAt,
      ).layout(),
      center,
      radius,
      source: data.source,
      quality: data.quality ?? { rejected: 0, duplicates: 0 },
      originElevation: ground.origin,
      elevationSource: ground.source,
      truncated: data.truncated,
      missing: data.missing ?? 0,
      acquireMs: acquired - start,
      meshMs: performance.now() - acquired,
    };
    scope.postMessage({ id, world }, [
      world.grid.heights.buffer,
      ...world.colliders.flatMap((c) =>
        c.roofField ? [c.roofField.triangles.buffer as ArrayBuffer] : [],
      ),
      ...world.meshes.flatMap((item) => [
        item.positions.buffer,
        item.colors.buffer,
        item.uvs.buffer,
        item.depth.buffer,
        item.normals.buffer,
        ...(item.indices ? [item.indices.buffer] : []),
      ]),
    ]);
  } catch (error) {
    if (!request.signal.aborted)
      scope.postMessage({
        id,
        error:
          error instanceof Error
            ? error.message
            : "The area could not be generated.",
      });
  }
};
