import data from "./ann-arbor-routes.json";
import {
  buildCandidate,
  scoreCandidates,
  DEFAULT_SCENARIO,
  PROFILE_WEIGHTS,
  type LatLng,
} from "./av";

// Frozen OSRM alternatives so the experiment can be repeated without a network request.
// Distances are metres, durations seconds and coordinates [latitude, longitude].
export const exampleTrip = {
  from: { label: "Kerrytown, Ann Arbor", point: data.from as LatLng },
  to: { label: "Michigan Stadium, Ann Arbor", point: data.to as LatLng },
};
export function annArborRoutes() {
  // Keep candidate features tied to the trip even when the lab changes its trial seed.
  const seed = JSON.stringify([data.from, data.to]);
  const candidates = data.routes.map((route) =>
    buildCandidate(route.id, route.coords as LatLng[], route.distanceM, route.durationS, seed),
  );
  return scoreCandidates(candidates, "balanced", PROFILE_WEIGHTS.balanced, DEFAULT_SCENARIO);
}
