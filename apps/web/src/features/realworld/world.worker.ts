import { trimSavedPavement } from "./legacy-pavement";
import { readScene } from "./city-scenes";
import {
  detailCache,
  detailEndpoint,
  detailRevision,
  encodeDetail,
  readDetail,
} from "./detail-scene";
import { restoreCrossingControls } from "./legacy-crossings";
import { regionalElevation } from "./regional-elevation";
import {
  loadBuildingEvidence,
  withBuildingEvidence,
} from "./building-evidence";
import type { InventoryQuality } from "./validate-inventory";
import { sceneObjects, type SceneObject } from "./scene-object";
import { elevation, surfaceAt } from "./terrain";
import { geometry } from "./geometry";
import { batchStaticMeshes, prepareRenderMesh, type RenderMesh } from "./mesh-upload";
import { TrafficNetwork, type TrafficLayout } from "./traffic-network";
import { inventory, type Source } from "./sources";
import type { Coord, Radius } from "./geo";

export type WorldRequest = {
  offline?: boolean;
  prepared?: "local" | "detail" | null;
  center: Coord;
  radius: Radius;
  id: number;
};
export type World = Omit<ReturnType<typeof geometry>, "meshes"> & {
  meshes: RenderMesh[];
  trafficLayout: TrafficLayout;
  objects: SceneObject[];
  requestedCenter?: Coord;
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
  | { progress: string }
  | { error: string }
  | { world: World }
);

let pending: AbortController | undefined;
const scope = self as unknown as {
  postMessage(message: WorldMessage, transfer?: Transferable[]): void;
  onmessage: ((event: MessageEvent<WorldRequest>) => void) | null;
};

scope.onmessage = async ({
  data: { center, radius, id, offline, prepared },
}) => {
  pending?.abort();
  const request = new AbortController();
  pending = request;
  const signal = AbortSignal.any([
    request.signal,
    AbortSignal.timeout(prepared === "detail" ? 60000 : 15000),
  ]);
  try {
    let detailBake = false;
    if (offline && prepared) {
      const readStart = performance.now();
      try {
        const world =
          prepared === "detail" ? await readDetail(signal) : await readScene(center);
        signal.throwIfAborted();
        if (prepared === "detail") restoreCrossingControls(world, detailRevision);
        const loaded = performance.now();
        trimSavedPavement(world);
        send(id, {
          ...world,
          requestedCenter: center,
          acquireMs: loaded - readStart,
          meshMs: performance.now() - loaded,
        });
        return;
      } catch (error) {
        if (prepared !== "detail") throw error;
        signal.throwIfAborted();
        detailBake = true;
      }
    }
    const start = performance.now();
    scope.postMessage({
      id,
      progress: detailBake ? "Preparing the Ann Arbor offline map…" : "Loading geographic layers…",
    });
    const [data, ground, evidence] = await Promise.all([
      inventory(center, radius, signal, offline && !detailBake, detailBake),
      (offline && !detailBake
        ? regionalElevation(center, radius, signal).then(
            (result) =>
              result ?? {
                at: () => 0,
                origin: 0,
                source: "Flat ground outside local elevation coverage",
              },
          )
        : elevation(center, radius, signal, detailBake)
      ).catch(() => ({
        at: () => 0,
        origin: null,
        source: "Flat ground fallback",
      })),
      loadBuildingEvidence(center, radius),
    ]);
    signal.throwIfAborted();
    if (
      detailBake &&
      (data.truncated ||
        ground.origin === null ||
        ground.source === "Terrain Tiles elevation, partial")
    )
      throw Error("The map or elevation is incomplete. Retry the download.");
    const acquired = performance.now();
    scope.postMessage({ id, progress: "Building terrain and city geometry…" });
    const features = withBuildingEvidence(data.features, evidence);
    const result = geometry(
      center,
      radius,
      features,
      ground.at,
      ground.origin !== null,
    );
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
        result.colliders.concat(result.barriers),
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
    if (detailBake) {
      scope.postMessage({ id, progress: "Saving the Reality+ scene…" });
      const file = await encodeDetail(world, signal);
      signal.throwIfAborted();
      await detailCache().then((cache) => cache.put(detailEndpoint, new Response(file)));
    }
    send(id, world);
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

function send(id: number, world: World) {
  const start = performance.now();
  world.meshes = batchStaticMeshes(world.meshes);
  world.meshMs += performance.now() - start;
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
}
