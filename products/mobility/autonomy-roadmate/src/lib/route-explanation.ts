import type { ExperimentationSummary } from "@/lib/experimentation-statistics";

type Recommendation = {
  profile: string;
  route: {
    id: string;
    distanceKm: number;
    etaMin: number;
    modeledEtaMin?: number | undefined;
    suitability: number;
    rationale: string[];
    tradeoffs: string[];
  };
  stability: { stable: number; trials: number };
  experimentation?: ExperimentationSummary | undefined;
};

/** Explain the current result without recalculating scores or inventing road facts. */
export function describeRouteRecommendation({
  profile,
  route,
  stability,
  experimentation,
}: Recommendation): string {
  const eta = route.modeledEtaMin ?? route.etaMin;
  const parts = [
    `Route ${route.id} scores ${Math.round(route.suitability * 100)}/100 under the ${profile.replaceAll("-", " ")} profile, covering ${route.distanceKm.toFixed(1)} km in ${Math.round(eta)} ${route.modeledEtaMin != null ? "modeled " : ""}minutes.`,
  ];
  const reason = route.rationale[0];
  if (reason) parts.push(reason.replace(/[.]?$/, "."));
  const tradeoff = route.tradeoffs[0];
  if (tradeoff) parts.push(tradeoff.replace(/[.]?$/, "."));
  if (experimentation) {
    const ciLow = Math.round(experimentation.winRateCi.lower * 100);
    const ciHigh = Math.round(experimentation.winRateCi.upper * 100);
    parts.push(
      `Across ${experimentation.trials} simulated priority draws, Route ${experimentation.winnerId} wins outright ${experimentation.wins} times among all eligible routes (95% Wilson interval ${ciLow}–${ciHigh}%).`,
    );
    const { left, right, gapCi } = experimentation;
    if (gapCi.lower != null && gapCi.upper != null) {
      parts.push(
        `Route ${left} minus Route ${right} averages ${(100 * gapCi.point).toFixed(2)} score points (95% bootstrap interval from ${(100 * gapCi.lower).toFixed(2)} to ${(100 * gapCi.upper).toFixed(2)}). These intervals measure simulation uncertainty.`,
      );
    }
  } else if (stability.trials > 0) {
    parts.push(
      `The robustness check retains its baseline winner in ${stability.stable} of ${stability.trials} weight-variation trials.`,
    );
  }
  parts.push("Quality metrics are simulated sample data.");
  return parts.join(" ");
}
