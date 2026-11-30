import { frame, type Coord, type XY } from "./geo";
import {
  observedBusPose,
  type TransitObservation,
  type TransitSnapshot,
} from "./transit-observations";

export type ObservedActor = {
  id: number;
  kind: "van";
  model: "bus";
  parked: false;
  stall: false;
  shuttle?: undefined;
  x: number;
  z: number;
  yaw: number;
  priorX: number;
  priorZ: number;
  priorYaw: number;
  speed: number;
  distance: number;
  acceleration: number;
  turnRate: number;
  edge: { deck: number; drive: true };
  observed: TransitObservation;
};

type Track = {
  id: number;
  latest: TransitObservation;
  prior?: TransitObservation;
  actor?: ObservedActor;
};

/** Keep agency-reported fixes separate from simulated driving decisions and time-of-day profiles. */
export class ObservedTraffic {
  private tracks = new Map<string, Track>();
  private nextId = -1;
  private local = frame([0, 0]);
  private extent = 0;
  readonly actors: ObservedActor[] = [];
  lastUpdate: number | null = null;
  status: TransitSnapshot["status"] = "unconfigured";
  setWindow(center: Coord, radius: number) {
    this.local = frame(center);
    this.extent = radius;
    this.actors.length = 0;
    for (const track of this.tracks.values()) track.actor = undefined;
  }
  receive(packet: TransitSnapshot) {
    this.status = packet.status;
    if (packet.fetchedAt !== null && packet.status === "available")
      this.lastUpdate = packet.fetchedAt;
    const keep = new Map<string, Track>();
    for (const fix of packet.vehicles) {
      const prior = this.tracks.get(fix.id);
      if (prior && prior.latest.observedAt >= fix.observedAt)
        keep.set(fix.id, prior);
      else
        keep.set(fix.id, {
          id: prior?.id ?? this.nextId--,
          prior: prior?.latest,
          latest: fix,
          actor: prior?.actor,
        });
    }
    this.tracks = keep;
    if (!keep.size) this.actors.length = 0;
  }
  get hasFixes() {
    return this.tracks.size > 0;
  }
  sample(now: number, focus: XY, radius: number, limit: number) {
    this.actors.length = 0;
    for (const [key, track] of this.tracks) {
      const pose = observedBusPose(track.prior, track.latest, now);
      if (!pose) {
        this.tracks.delete(key);
        continue;
      }
      const [x, z] = this.local.toLocal(pose.position);
      if (
        Math.max(Math.abs(x), Math.abs(z)) >= this.extent ||
        Math.hypot(x - focus[0], z - focus[1]) > radius ||
        this.actors.length >= limit
      ) {
        track.actor = undefined;
        continue;
      }
      const yaw =
        pose.heading === null
          ? (track.actor?.yaw ?? 0)
          : (pose.heading * Math.PI) / 180;
      const bus: ObservedActor = track.actor ?? {
        id: track.id,
        kind: "van",
        model: "bus",
        parked: false,
        stall: false,
        edge: { deck: 0, drive: true },
        x,
        z,
        yaw,
        priorX: x,
        priorZ: z,
        priorYaw: yaw,
        speed: 0,
        distance: 0,
        acceleration: 0,
        turnRate: 0,
        observed: track.latest,
      };
      const travelled = Math.hypot(x - bus.x, z - bus.z);
      // Large gaps are independent observations; do not animate an invented path between them.
      const continuous = travelled < 3;
      bus.priorX = continuous ? bus.x : x;
      bus.priorZ = continuous ? bus.z : z;
      bus.priorYaw = continuous ? bus.yaw : yaw;
      if (continuous) bus.distance += travelled;
      bus.x = x;
      bus.z = z;
      bus.yaw = yaw;
      bus.speed = track.latest.speedMps ?? 0;
      bus.observed = track.latest;
      track.actor = bus;
      this.actors.push(bus);
    }
    return this.actors;
  }
}
