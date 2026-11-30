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
};

/** Explain the current result without recalculating scores or inventing road facts. */
export function describeRouteRecommendation({ profile, route, stability }: Recommendation): string {
  const eta = route.modeledEtaMin ?? route.etaMin;
  const parts = [
    `Route ${route.id} scores ${Math.round(route.suitability * 100)}/100 under the ${profile.replaceAll("-", " ")} profile, covering ${route.distanceKm.toFixed(1)} km in ${Math.round(eta)} ${route.modeledEtaMin != null ? "modeled " : ""}minutes.`,
  ];
  const reason = route.rationale[0];
  if (reason) parts.push(`Main reason: ${reason}`);
  const tradeoff = route.tradeoffs[0];
  if (tradeoff) parts.push(`Trade-off: ${tradeoff}`);
  if (stability.trials > 0) {
    parts.push(
      `The robustness check retains its baseline winner in ${stability.stable} of ${stability.trials} weight-variation trials.`,
    );
  }
  parts.push("Quality metrics are simulated sample data.");
  return parts.join(" ");
}
