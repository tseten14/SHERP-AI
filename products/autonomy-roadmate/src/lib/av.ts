// Route geometry, distance and ETA come from OpenStreetMap via the public OSRM router.
// Confidence, freshness, sources, hazards and conditions are deterministic SIMULATED SAMPLE DATA.

export type LatLng = [number, number];
export type Source =
  "HD map survey" | "Fleet telemetry" | "City open data" | "Crowd report" | "Inferred";
export type Flag = "stale" | "conflict" | "missing" | "anomaly";
export type ProfileId = "balanced" | "conservative" | "data-rich" | "low-complexity" | "custom";
export type WeightKey =
  "time" | "distance" | "geometry" | "confidence" | "freshness" | "conditions" | "predictability";
export type RouteWeights = Record<WeightKey, number>;
export type Scenario = {
  minConfidence: number;
  freshnessPenaltyHrs: number;
  hazardSeverity: number;
  closedSegmentIds: string[];
};

export const PROFILE_WEIGHTS: Record<Exclude<ProfileId, "custom">, RouteWeights> = {
  balanced: {
    time: 16,
    distance: 8,
    geometry: 15,
    confidence: 20,
    freshness: 12,
    conditions: 13,
    predictability: 16,
  },
  conservative: {
    time: 7,
    distance: 4,
    geometry: 15,
    confidence: 29,
    freshness: 19,
    conditions: 14,
    predictability: 12,
  },
  "data-rich": {
    time: 6,
    distance: 4,
    geometry: 10,
    confidence: 32,
    freshness: 25,
    conditions: 10,
    predictability: 13,
  },
  "low-complexity": {
    time: 8,
    distance: 5,
    geometry: 34,
    confidence: 16,
    freshness: 8,
    conditions: 9,
    predictability: 20,
  },
};

export const DEFAULT_SCENARIO: Scenario = {
  minConfidence: 0,
  freshnessPenaltyHrs: 0,
  hazardSeverity: 1,
  closedSegmentIds: [],
};

export const CITIES: Record<
  string,
  { from: LatLng; to: LatLng; fromLabel: string; toLabel: string }
> = {
  NYC: {
    from: [40.7128, -74.006],
    to: [40.758, -73.9855],
    fromLabel: "Lower Manhattan",
    toLabel: "Times Square",
  },
  LA: {
    from: [34.0522, -118.2437],
    to: [34.0736, -118.4004],
    fromLabel: "Downtown LA",
    toLabel: "Beverly Hills",
  },
  Chicago: {
    from: [41.8781, -87.6298],
    to: [41.9484, -87.6553],
    fromLabel: "The Loop",
    toLabel: "Wrigleyville",
  },
  London: {
    from: [51.5074, -0.1278],
    to: [51.5416, -0.1428],
    fromLabel: "Charing Cross",
    toLabel: "Camden",
  },
  Tokyo: {
    from: [35.6812, 139.7671],
    to: [35.6595, 139.7005],
    fromLabel: "Tokyo Station",
    toLabel: "Shibuya",
  },
};

export interface Segment {
  id: string;
  name: string;
  coords: LatLng[];
  confidence: number;
  freshnessHrs: number;
  source: Source;
  speedLimit: number | null;
  flags: Flag[];
  note?: string;
}
export interface Hazard {
  id: string;
  kind: string;
  at: LatLng;
  detail: string;
  confidence: number;
}
export interface ScoreBreakdown {
  time: number;
  distance: number;
  geometry: number;
  confidence: number;
  freshness: number;
  conditions: number;
  predictability: number;
}
export interface AvRoute {
  id: string;
  label: string;
  coords: LatLng[];
  distanceKm: number;
  etaMin: number;
  turns: number;
  segments: Segment[];
  hazards: Hazard[];
  breakdown: ScoreBreakdown;
  suitability: number;
  baseSuitability: number;
  rationale: string[];
  tradeoffs: string[];
  sensitivities: string[];
  excluded: boolean;
  exclusionReason?: string;
  pareto: boolean;
  fastest: boolean;
  shortest: boolean;
  rankDelta: number;
  /** Present only when a modeled departure hour is applied; etaMin always stays the real OSRM value. */
  modeledEtaMin?: number;
  congestion?: number;
}

/** Deterministic modeled congestion: rush-hour peaks around 08:30 and 17:30, slight night discount. Modeled, not live traffic. */
function congestionFactor(id: string, hour: number) {
  const peak = Math.exp(-((hour - 8.5) ** 2) / 4.5) + Math.exp(-((hour - 17.5) ** 2) / 4.5);
  const random = rng(hash(id + "depart"));
  return Math.max(0.85, 1 + Math.min(1, peak) * (0.18 + random() * 0.22) - (hour < 6 ? 0.06 : 0));
}

export function rng(seed: number) {
  let s = seed >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
}
export const hashString = (str: string) =>
  [...str].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7);
const hash = hashString;

export type TrialRecord = {
  winnerId: string;
  winnerSuitability: number;
  runnerUpId: string | null;
  gap: number;
  top2Ids: string[];
  normalizedWeights: RouteWeights;
  jitteredWeights: RouteWeights;
};

export function trialSeedKey(candidates: AvRoute[], profile: ProfileId, suffix = "") {
  return candidates.map((route) => route.id).join("") + profile + suffix;
}

export function profileBaseWeights(profile: ProfileId, weights: RouteWeights): RouteWeights {
  return profile === "custom" ? weights : PROFILE_WEIGHTS[profile];
}

/** Deterministic weight-jitter trials shared by robustness and experimentation stats. */
export function runWeightPerturbationTrials(
  candidates: AvRoute[],
  profile: ProfileId,
  weights: RouteWeights,
  scenario: Scenario,
  departHour: number | undefined,
  trials: number,
  seedSuffix = "",
): TrialRecord[] {
  if (!candidates.length || trials <= 0) return [];
  const base = profileBaseWeights(profile, weights);
  const random = rng(hash(trialSeedKey(candidates, profile, seedSuffix)));
  const records: TrialRecord[] = [];
  for (let t = 0; t < trials; t++) {
    const jittered = Object.fromEntries(
      Object.entries(base).map(([key, value]) => [
        key,
        Math.max(0, value * (0.7 + random() * 0.6)),
      ]),
    ) as RouteWeights;
    const ranked = scoreCandidates(candidates, "custom", jittered, scenario, departHour).filter(
      (route) => !route.excluded,
    );
    const winner = ranked[0];
    const runner = ranked[1];
    if (!winner) continue;
    records.push({
      winnerId: winner.id,
      winnerSuitability: winner.suitability,
      runnerUpId: runner?.id ?? null,
      gap: winner.suitability - (runner?.suitability ?? winner.suitability),
      top2Ids: ranked.slice(0, 2).map((route) => route.id),
      normalizedWeights: normalizeWeights(jittered),
      jitteredWeights: jittered,
    });
  }
  return records;
}
const SOURCES: Source[] = [
  "HD map survey",
  "Fleet telemetry",
  "City open data",
  "Crowd report",
  "Inferred",
];
const HAZARDS = [
  "Construction lane shift",
  "Faded lane markings",
  "Reported debris",
  "School zone",
  "Temporary closure (partial)",
];
const clamp = (v: number) => Math.max(0, Math.min(1, v));

function bearing(a: LatLng, b: LatLng) {
  return (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
}
function countTurns(coords: LatLng[]) {
  let turns = 0;
  const step = Math.max(1, Math.floor(coords.length / 120));
  for (let i = step * 2; i < coords.length; i += step) {
    const a = coords[i - step * 2] ?? coords[0] ?? [0, 0];
    const b = coords[i - step] ?? coords[0] ?? [0, 0];
    const c = coords[i] ?? coords[0] ?? [0, 0];
    let delta = Math.abs(bearing(b, c) - bearing(a, b));
    if (delta > 180) delta = 360 - delta;
    if (delta > 35) turns++;
  }
  return turns;
}

function normalizeWeights(weights: RouteWeights): RouteWeights {
  const total = Object.values(weights).reduce((sum, value) => sum + Math.max(0, value), 0) || 1;
  return Object.fromEntries(
    Object.entries(weights).map(([key, value]) => [key, Math.max(0, value) / total]),
  ) as RouteWeights;
}

function buildCandidate(
  id: string,
  coords: LatLng[],
  distanceM: number,
  durationS: number,
  seed: string,
): AvRoute {
  const random = rng(hash(seed + id));
  const segmentCount = 7;
  const per = Math.ceil(coords.length / segmentCount);
  const segments: Segment[] = [];
  for (let i = 0; i < segmentCount; i++) {
    const slice = coords.slice(i * per, (i + 1) * per + 1);
    if (slice.length < 2) continue;
    const source = SOURCES[Math.floor(random() * SOURCES.length)] ?? "Inferred";
    const base = {
      "HD map survey": 0.94,
      "Fleet telemetry": 0.88,
      "City open data": 0.72,
      "Crowd report": 0.57,
      Inferred: 0.43,
    }[source];
    const confidence = clamp(base + (random() - 0.5) * 0.16);
    const freshnessHrs =
      source === "Fleet telemetry"
        ? random() * 4
        : source === "Inferred"
          ? 190 + random() * 430
          : random() * 155;
    const flags: Flag[] = [];
    let note: string | undefined;
    let speedLimit: number | null = [25, 30, 35, 40][Math.floor(random() * 4)] ?? 25;
    if (freshnessHrs > 96) flags.push("stale");
    if (source === "Inferred" && random() > 0.35) {
      flags.push("missing");
      speedLimit = null;
      note = "No speed limit on record; geometry inferred from imagery.";
    }
    if (source === "City open data" && random() > 0.48) {
      flags.push("conflict");
      note = `Sample sources disagree around the recorded ${speedLimit} mph limit.`;
    }
    if (source === "Crowd report" && random() > 0.5) {
      flags.push("anomaly");
      note = "Sample lane count changes without a matching map record.";
    }
    segments.push({
      id: `${id}${i + 1}`,
      name: `Segment ${id}${i + 1}`,
      coords: slice,
      confidence,
      freshnessHrs,
      source,
      speedLimit,
      flags,
      ...(note ? { note } : {}),
    });
  }
  const hazards: Hazard[] = [];
  for (let i = 0, count = Math.floor(random() * 3); i < count; i++) {
    const at = coords[Math.floor((0.2 + random() * 0.6) * coords.length)] ?? coords[0] ?? [0, 0];
    hazards.push({
      id: `${id}-H${i}`,
      kind: HAZARDS[Math.floor(random() * HAZARDS.length)] ?? "Reported debris",
      at,
      detail: "Simulated sample event",
      confidence: 0.3 + random() * 0.6,
    });
  }
  const distanceKm = distanceM / 1000;
  const etaMin = durationS / 60;
  const turns = countTurns(coords);
  const confidence =
    segments.reduce((sum, segment) => sum + segment.confidence, 0) / Math.max(1, segments.length);
  const freshness =
    segments.reduce((sum, segment) => sum + clamp(1 - segment.freshnessHrs / 240), 0) /
    Math.max(1, segments.length);
  const geometry = clamp(1 - turns / (distanceKm * 5 + 10));
  const conditions = clamp(
    0.96 - hazards.reduce((sum, hazard) => sum + hazard.confidence * 0.16, 0),
  );
  const flagged = segments.filter((segment) => segment.flags.length).length;
  const predictability = clamp((confidence + geometry + conditions) / 3 - flagged * 0.035);
  return {
    id,
    label: `Candidate ${id}`,
    coords,
    distanceKm,
    etaMin,
    turns,
    segments,
    hazards,
    breakdown: {
      time: 0,
      distance: 0,
      geometry,
      confidence,
      freshness,
      conditions,
      predictability,
    },
    suitability: 0,
    baseSuitability: 0,
    rationale: [],
    tradeoffs: [],
    sensitivities: [],
    excluded: false,
    pareto: false,
    fastest: false,
    shortest: false,
    rankDelta: 0,
  };
}

function dominates(a: AvRoute, b: AvRoute) {
  const av = [a.etaMin, a.distanceKm, 1 - a.breakdown.geometry, 1 - a.breakdown.confidence];
  const bv = [b.etaMin, b.distanceKm, 1 - b.breakdown.geometry, 1 - b.breakdown.confidence];
  return (
    av.every((value, i) => value <= (bv[i] ?? Infinity)) &&
    av.some((value, i) => value < (bv[i] ?? Infinity))
  );
}

export function scoreCandidates(
  candidates: AvRoute[],
  profile: ProfileId,
  customWeights: RouteWeights,
  scenario: Scenario,
  departHour?: number,
): AvRoute[] {
  if (!candidates.length) return [];
  const weights = normalizeWeights(profile === "custom" ? customWeights : PROFILE_WEIGHTS[profile]);
  const etas = candidates.map((route) =>
    departHour == null ? route.etaMin : route.etaMin * congestionFactor(route.id, departHour),
  );
  const maxEta = Math.max(...etas);
  const minEta = Math.min(...etas);
  const maxDistance = Math.max(...candidates.map((route) => route.distanceKm));
  const minDistance = Math.min(...candidates.map((route) => route.distanceKm));
  const baseOrder = new Map(
    candidates
      .slice()
      .sort((a, b) => b.baseSuitability - a.baseSuitability)
      .map((route, index) => [route.id, index]),
  );
  const prepared = candidates.map((route, routeIndex) => {
    const modeledEta = etas[routeIndex] ?? route.etaMin;
    const time = 1 - (modeledEta - minEta) / Math.max(0.001, maxEta - minEta);
    const distance =
      1 - (route.distanceKm - minDistance) / Math.max(0.001, maxDistance - minDistance);
    const adjustedFreshness =
      route.segments.reduce(
        (sum, segment) =>
          sum + clamp(1 - (segment.freshnessHrs + scenario.freshnessPenaltyHrs) / 240),
        0,
      ) / Math.max(1, route.segments.length);
    const adjustedConditions = clamp(
      route.breakdown.conditions -
        route.hazards.reduce(
          (sum, hazard) =>
            sum + hazard.confidence * 0.08 * Math.max(0, scenario.hazardSeverity - 1),
          0,
        ),
    );
    const breakdown = {
      ...route.breakdown,
      time,
      distance,
      freshness: adjustedFreshness,
      conditions: adjustedConditions,
    };
    const score = (Object.keys(weights) as WeightKey[]).reduce(
      (sum, key) => sum + breakdown[key] * weights[key],
      0,
    );
    const lowSegment = route.segments.find(
      (segment) => segment.confidence < scenario.minConfidence,
    );
    const closedSegment = route.segments.find((segment) =>
      scenario.closedSegmentIds.includes(segment.id),
    );
    const excluded = Boolean(lowSegment || closedSegment);
    const exclusionReason = closedSegment
      ? `${closedSegment.name} is closed in this simulation`
      : lowSegment
        ? `${lowSegment.name} falls below the confidence threshold`
        : undefined;
    const flags = route.segments.filter((segment) => segment.flags.length).length;
    const rationale = [
      breakdown.confidence >= 0.75
        ? "Stronger sample coverage across the route"
        : "Viable coverage with known uncertainty",
      breakdown.geometry >= 0.72
        ? `Simpler geometry with about ${route.turns} significant turns`
        : "Geometry complexity is reflected in the score",
      route.hazards.length
        ? `${route.hazards.length} simulated hazard${route.hazards.length > 1 ? "s" : ""} accounted for`
        : "No simulated hazards on this candidate",
    ];
    const tradeoffs = [
      flags
        ? `${flags} segment${flags > 1 ? "s" : ""} carry quality flags`
        : "No sample quality flags",
      `${Math.round((1 - breakdown.time) * 100)}% relative time penalty`,
      `${Math.round((1 - breakdown.distance) * 100)}% relative distance penalty`,
    ];
    const sensitivities = [
      "A new closure can remove this option",
      "Freshness decay can change its rank",
      "Re-surveying low-confidence segments can change the recommendation",
    ];
    return {
      ...route,
      breakdown,
      suitability: excluded ? 0 : score,
      baseSuitability: route.baseSuitability || score,
      rationale,
      tradeoffs,
      sensitivities,
      excluded,
      ...(exclusionReason ? { exclusionReason } : {}),
      ...(departHour == null
        ? {}
        : { modeledEtaMin: modeledEta, congestion: modeledEta / Math.max(0.001, route.etaMin) }),
    };
  });
  const active = prepared.filter((route) => !route.excluded);
  const fastestId = active
    .slice()
    .sort((a, b) => (a.modeledEtaMin ?? a.etaMin) - (b.modeledEtaMin ?? b.etaMin))[0]?.id;
  const shortestId = active.slice().sort((a, b) => a.distanceKm - b.distanceKm)[0]?.id;
  const paretoIds = new Set(
    active
      .filter((route) => !active.some((other) => other.id !== route.id && dominates(other, route)))
      .map((route) => route.id),
  );
  return prepared
    .sort((a, b) => Number(a.excluded) - Number(b.excluded) || b.suitability - a.suitability)
    .map((route, index) => ({
      ...route,
      label: index === 0 && !route.excluded ? "Recommended" : route.label,
      fastest: route.id === fastestId,
      shortest: route.id === shortestId,
      pareto: paretoIds.has(route.id),
      rankDelta: (baseOrder.get(route.id) ?? index) - index,
    }));
}

type OsrmRoute = {
  geometry: { coordinates: [number, number][] };
  distance: number;
  duration: number;
};
async function osrm(points: LatLng[], alternatives: boolean): Promise<OsrmRoute[]> {
  const coordinates = points.map(([lat, lng]) => `${lng},${lat}`).join(";");
  const response = await fetch(
    `https://router.project-osrm.org/route/v1/driving/${coordinates}?alternatives=${alternatives ? 3 : 0}&overview=full&geometries=geojson`,
    { signal: AbortSignal.timeout(18000) },
  );
  if (!response.ok) throw new Error(`Routing provider unavailable (${response.status})`);
  const payload = (await response.json()) as {
    code: string;
    message?: string;
    routes: OsrmRoute[];
  };
  if (payload.code !== "Ok") throw new Error(payload.message ?? "No road route found");
  return payload.routes;
}

function routeSignature(route: OsrmRoute) {
  return `${Math.round(route.distance / 100)}:${Math.round(route.duration / 30)}`;
}

export async function fetchPointAlternatives(
  from: LatLng,
  to: LatLng,
  seed: string,
  profile: ProfileId,
  weights: RouteWeights,
  scenario: Scenario,
): Promise<AvRoute[]> {
  const found = await osrm([from, to], true);
  const midpoint: LatLng = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
  const dx = to[1] - from[1];
  const dy = to[0] - from[0];
  for (const offset of [0.18, -0.18, 0.32, -0.32]) {
    if (found.length >= 6) break;
    try {
      const via: LatLng = [midpoint[0] + dx * offset, midpoint[1] - dy * offset];
      const [candidate] = await osrm([from, via, to], false);
      if (
        candidate &&
        !found.some((existing) => routeSignature(existing) === routeSignature(candidate))
      )
        found.push(candidate);
    } catch {
      /* A failed experimental via route should not discard valid alternatives. */
    }
  }
  const candidates = found.slice(0, 6).map((route, index) =>
    buildCandidate(
      String.fromCharCode(65 + index),
      route.geometry.coordinates.map(([lng, lat]) => [lat, lng] as LatLng),
      route.distance,
      route.duration,
      seed,
    ),
  );
  return scoreCandidates(candidates, profile, weights, scenario);
}
/** Deterministic weight-perturbation test: how often the recommended route stays on top. */
export function robustness(
  candidates: AvRoute[],
  profile: ProfileId,
  weights: RouteWeights,
  scenario: Scenario,
  trials = 20,
) {
  if (!candidates.length) return { stable: 0, trials, winnerId: null as string | null };
  const winnerId =
    scoreCandidates(candidates, profile, weights, scenario).find((route) => !route.excluded)?.id ??
    null;
  if (!winnerId) return { stable: 0, trials, winnerId: null };
  const records = runWeightPerturbationTrials(
    candidates,
    profile,
    weights,
    scenario,
    undefined,
    trials,
  );
  const stable = records.filter((record) => record.winnerId === winnerId).length;
  return { stable, trials, winnerId };
}
