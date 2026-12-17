import { describe, expect, it } from "vitest";
import { describeRouteRecommendation } from "@/lib/route-explanation";

const assessment = {
  profile: "data-rich",
  route: {
    id: "B",
    distanceKm: 8.34,
    etaMin: 15.2,
    suitability: 0.86,
    rationale: ["Higher sample data confidence."],
    tradeoffs: ["Longer than the fastest alternative."],
  },
  stability: { stable: 17, trials: 20 },
};

describe("Route explanation", () => {
  it("reproduces the supplied scores, reasons, trade-offs, and sample label", () => {
    const explanation = describeRouteRecommendation(assessment);
    expect(explanation).toContain("Route B scores 86/100 under the data rich profile");
    expect(explanation).toContain("8.3 km in 15 minutes");
    expect(explanation).toContain(assessment.route.rationale[0]);
    expect(explanation).toContain(assessment.route.tradeoffs[0]);
    expect(explanation).toContain("baseline winner in 17 of 20");
    expect(explanation).toContain("simulated sample data");
    expect(describeRouteRecommendation(assessment)).toBe(explanation);
  });

  it("uses and labels scenario travel time when supplied", () => {
    expect(
      describeRouteRecommendation({
        ...assessment,
        route: { ...assessment.route, modeledEtaMin: 23.7 },
      }),
    ).toContain("8.3 km in 24 modeled minutes");
  });

  it("does not invent reasons, trade-offs, or trials when they are absent", () => {
    const explanation = describeRouteRecommendation({
      ...assessment,
      route: { ...assessment.route, rationale: [], tradeoffs: [] },
      stability: { stable: 0, trials: 0 },
    });
    expect(explanation).not.toMatch(/Main reason|Trade-off|weight-variation/);
    expect(explanation).toContain("simulated sample data");
  });
});
