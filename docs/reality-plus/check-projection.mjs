import { readFileSync } from "node:fs";
import { frame } from "../../apps/web/src/features/realworld/geo.ts";

// Each independent pyproj.Geod direct solution supplies the ellipsoidal end point.
const trials = JSON.parse(readFileSync(0, "utf8"));
for (const trial of trials) {
  const f = frame([-83.74, trial.latitude]);
  let error = 0,
    roundtrip = 0;
  for (const [x, z, lon, lat] of trial.examples) {
    const v = f.toLocal([lon, lat]),
      rt = f.toLocal(f.toGeo(x, z));
    error = Math.max(error, Math.hypot(v[0] - x, v[1] - z));
    roundtrip = Math.max(roundtrip, Math.hypot(rt[0] - x, rt[1] - z));
  }
  delete trial.examples;
  trial.tangentPlaneGeodesicDiscrepancyM = error;
  trial.tangentPlaneRoundTripM = roundtrip;
}
console.log(JSON.stringify(trials));
