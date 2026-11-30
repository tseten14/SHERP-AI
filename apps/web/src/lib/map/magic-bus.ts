import { annArbor } from "../../features/realworld/geo";
import {
  emptyTransit,
  transitExpiryMs,
  transitPollMs,
  type TransitObservation,
  type TransitSnapshot,
} from "../../features/realworld/transit-observations";

const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "America/Detroit",
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

function observationTime(value: unknown) {
  const match =
    typeof value === "string" &&
    /^(\d{4})(\d{2})(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const [y, m, d, h, min, s] = match.slice(1).map(Number);
  const nominal = Date.UTC(y, m - 1, d, h, min, s);
  // BusTime's local wall clock carries no UTC offset. Reject DST gaps and duplicated times.
  const candidates = [4, 5]
    .map((hours) => nominal + hours * 3_600_000)
    .filter((candidate) => {
      const p = Object.fromEntries(
        clock.formatToParts(candidate).map((part) => [part.type, part.value]),
      );
      const date = [p.year, p.month, p.day].join("");
      const time = [p.hour, p.minute, p.second].join(":");
      return date + " " + time === value;
    });
  return candidates.length === 1 ? candidates[0] : null;
}

const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
function numberField(v: unknown) {
  return typeof v === "number" || (typeof v === "string" && v.trim())
    ? Number(v)
    : NaN;
}

export function parseMagicBus(
  body: unknown,
  routes: string[],
  fetchedAt: number,
): TransitSnapshot {
  const root = record(body) && body["bustime-response"];
  if (!record(root)) throw new Error("Malformed transit response");
  if (
    root.error !== undefined &&
    (!Array.isArray(root.error) ||
      root.error.some(
        (error) =>
          !record(error) || error.msg !== "No data found for parameter(s)",
      ))
  )
    throw new Error("Provider rejected transit request");
  if (
    !Array.isArray(root.vehicle) &&
    !(
      root.vehicle === undefined &&
      Array.isArray(root.error) &&
      root.error.length
    )
  ) {
    throw new Error("Missing vehicle records");
  }
  const latest = new Map<string, TransitObservation>();
  let staleCount = 0;
  for (const v of (root.vehicle ?? []) as unknown[]) {
    if (
      !record(v) ||
      typeof v.vid !== "string" ||
      !/^[a-z\d_-]{1,32}$/i.test(v.vid) ||
      typeof v.rt !== "string" ||
      !routes.includes(v.rt)
    )
      continue;
    const lon = numberField(v.lon),
      lat = numberField(v.lat),
      observedAt = observationTime(v.tmstmp);
    if (
      !annArbor([lon, lat, lon, lat]) ||
      observedAt === null ||
      observedAt > fetchedAt + 5_000
    )
      continue;
    if (fetchedAt - observedAt > transitExpiryMs) {
      staleCount++;
      continue;
    }
    const id = "um-bus-" + v.vid;
    if ((latest.get(id)?.observedAt ?? 0) >= observedAt) continue;
    const hdg = numberField(v.hdg),
      mph = numberField(v.spd);
    latest.set(id, {
      id,
      route: v.rt,
      observedAt,
      position: [lon, lat],
      heading: hdg >= 0 && hdg <= 360 ? hdg % 360 : null,
      speedMps: mph >= 0 && mph <= 100 ? mph * 0.44704 : null,
    });
  }
  return {
    ...emptyTransit("available"),
    fetchedAt,
    staleCount,
    vehicles: Array.from(latest.values()),
  };
}

export function createMagicBusReader(
  key: string | undefined,
  routeList: string | undefined,
  request: typeof fetch = fetch,
  now = Date.now,
) {
  let cache: TransitSnapshot | undefined;
  let expires = 0;
  let pending: Promise<TransitSnapshot> | undefined;
  const routes = [
    ...new Set((routeList ?? "").split(",").map((s) => s.trim())),
  ];
  return async (): Promise<TransitSnapshot> => {
    if (!key) return emptyTransit("unconfigured");
    if (
      routes.length > 10 ||
      routes.some((route) => !/^[a-z\d_-]{1,20}$/i.test(route))
    )
      return emptyTransit("unconfigured");
    if (!cache || expires <= now()) {
      pending ??= (async () => {
        const url = new URL(
          "https://mbus.ltp.umich.edu/bustime/api/v3/getvehicles",
        );
        url.search = new URLSearchParams({
          key,
          rt: routes.join(","),
          tmres: "s",
          format: "json",
        }).toString();
        try {
          const response = await request(url, {
            signal: AbortSignal.timeout(6_000),
            cache: "no-store",
            redirect: "error",
          });
          if (!response.ok) throw new Error("Transit feed unavailable");
          cache = parseMagicBus(await response.json(), routes, now());
        } catch {
          cache = emptyTransit("unavailable");
        }
        expires = now() + transitPollMs;
        return cache;
      })().finally(() => {
        pending = undefined;
      });
      await pending;
    }
    const response = cache!;
    const vehicles = response.vehicles.filter(
      (v) => now() - v.observedAt <= transitExpiryMs,
    );
    return {
      ...response,
      vehicles,
      staleCount:
        response.staleCount + response.vehicles.length - vehicles.length,
    };
  };
}
