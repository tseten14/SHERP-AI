import { frame, type Coord } from "./geo";

export const transitSource = "U-M Magic Bus" as const;
export const transitPollMs = 30_000;
export const transitExpiryMs = 90_000;

export type TransitObservation = {
  id: string;
  route: string;
  position: Coord;
  heading: number | null;
  speedMps: number | null;
  observedAt: number;
};

export type TransitSnapshot = {
  source: typeof transitSource;
  status: "unconfigured" | "available" | "unavailable";
  fetchedAt: number | null;
  vehicles: TransitObservation[];
  staleCount: number;
};

export function emptyTransit(
  status: TransitSnapshot["status"],
): TransitSnapshot {
  return {
    source: transitSource,
    status,
    fetchedAt: null,
    vehicles: [],
    staleCount: 0,
  };
}

/** Interpolate only between compatible fixes; never project beyond a measured position. */
export function observedBusPose(
  previous: TransitObservation | null | undefined,
  current: TransitObservation,
  nowMs: number,
): { position: Coord; heading: number | null } | null {
  if (
    nowMs - current.observedAt > transitExpiryMs ||
    current.observedAt > nowMs + 5_000
  )
    return null;
  if (
    !previous ||
    previous.id !== current.id ||
    previous.route !== current.route
  )
    return current;
  const dt = current.observedAt - previous.observedAt;
  if (dt <= 0 || dt > transitExpiryMs) return current;
  const projection = frame(previous.position);
  const [x, z] = projection.toLocal(current.position);
  const metres = Math.hypot(x, z);
  if (metres > 100 || metres / (dt / 1000) > 32) return current;
  const t = Math.max(
    0,
    Math.min(1, (nowMs - transitPollMs - previous.observedAt) / dt),
  );
  let heading = current.heading;
  if (previous.heading !== null && heading !== null) {
    const turn = ((heading - previous.heading + 540) % 360) - 180;
    heading = (previous.heading + t * turn + 360) % 360;
  }
  return { position: projection.toGeo(t * x, t * z), heading };
}

/** Each simulator instance owns its requests. Releasing the scene cancels any in-flight poll. */
export function subscribeTransit(update: (snapshot: TransitSnapshot) => void) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const poll = async () => {
    let snapshot: TransitSnapshot;
    try {
      const response = await fetch("/api/realworld/transit", {
        signal: controller.signal,
        cache: "no-store",
      });
      if (!response.ok) throw new Error("Transit feed unavailable");
      snapshot = await response.json();
    } catch {
      snapshot = emptyTransit("unavailable");
    }
    if (controller.signal.aborted) return;
    update(snapshot);
    if (!controller.signal.aborted && snapshot.status !== "unconfigured")
      timer = setTimeout(poll, transitPollMs);
  };
  void poll();
  return () => {
    controller.abort();
    clearTimeout(timer);
  };
}
