/** User-requested national-report demo values. Never describe these as official measurements. */
import { NDC_TARGETS } from "./ndcTargets.js";

export const DEMO_NATIONAL_REPORTS = {
  t1: [{ year: 2015, value: 77.6 }, { year: 2020, value: 103 }, { year: 2025, value: 110 }],
  t3: [{ year: 2020, value: 1299 }, { year: 2023, value: 2200 }, { year: 2025, value: 2800 }],
  t8: [{ year: 2020, value: 31.7 }, { year: 2023, value: 39.5 }, { year: 2025, value: 47.3 }],
  t9: [{ year: 2020, value: 8.9 }, { year: 2023, value: 9.2 }, { year: 2025, value: 9.6 }],
};

export function withDemoNationalReports(panel, since, to) {
  const targets = { ...panel };
  const afolu = NDC_TARGETS.afolu;
  const base = { ...panel, t1: { meta: {
    targetId: "t1", baselineYear: afolu.baseline_year, baselineValue: afolu.baseline,
    targetYear: afolu.target_year, targetValue: afolu.target, unit: "MtCO₂e",
    mrvOwnerMinistry: "Demo only", qaqcStatus: "ok", isValidated: false,
  } } };
  for (const [id, points] of Object.entries(DEMO_NATIONAL_REPORTS)) {
    if (!base[id]) continue;
    targets[id] = {
      meta: {
        ...base[id].meta, isDemo: true, sourceType: "synthetic", isValidated: false,
        dataProviders: ["Demo national reports — illustrative data"],
        lastUpdated: "2026-10-20",
        note: "User-requested dummy national-report data for demonstration. These values and their progress percentages are illustrative, not official or observed results.",
      },
      timeseries: points.filter((point) => point.year >= since && point.year <= to).map((point) => ({ ...point })),
    };
  }
  return targets;
}
