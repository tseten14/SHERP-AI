import { elevation } from "./terrain";
import { geometry } from "./geometry";
import { inventory, type Source } from "./sources";
import type { Coord, Radius } from "./geo";

export type WorldRequest = { center: Coord; radius: Radius; id: number };
export type World = ReturnType<typeof geometry> & {
  center: Coord;
  radius: Radius;
  source: Source;
  originElevation: number | null;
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
    const [data, ground] = await Promise.all([
      inventory(center, radius, signal),
      elevation(center, radius, signal).catch(() => ({
        at: () => 0,
        origin: null,
      })),
    ]);
    signal.throwIfAborted();
    const acquired = performance.now();
    scope.postMessage({ id, progress: "Building terrain and city geometry…" });
    const result = geometry(center, radius, data.features, ground.at);
    const world = {
      ...result,
      center,
      radius,
      source: data.source,
      originElevation: ground.origin,
      truncated: data.truncated,
      missing: data.missing ?? 0,
      acquireMs: acquired - start,
      meshMs: performance.now() - acquired,
    };
    scope.postMessage({ id, world }, [
      world.grid.heights.buffer,
      ...world.meshes.flatMap((item) => [
        item.positions.buffer,
        item.colors.buffer,
        item.uvs.buffer,
        item.depth.buffer,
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
