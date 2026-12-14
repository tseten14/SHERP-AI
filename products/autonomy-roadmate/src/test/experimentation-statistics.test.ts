import { annArborRoutes } from "@/lib/ann-arbor";
import {
  trialCsv,
  pairedP,
  pairedOutcomes,
  binomialUpper,
  wilsonInterval,
  summarizeExperimentation,
  type ExperimentOptions,
} from "@/lib/experimentation-statistics";
import { describeRouteRecommendation } from "@/lib/route-explanation";
import { describe, expect, it } from "vitest";

import { computeExperimentationStatistics, formatPValue } from "@/lib/experimentation-statistics";
import { DEFAULT_SCENARIO, PROFILE_WEIGHTS, scoreCandidates, type AvRoute } from "@/lib/av";

function mockRoute(id: string, breakdown: Partial<AvRoute["breakdown"]> = {}): AvRoute {
  const merged = {
    time: 0.85,
    distance: 0.8,
    geometry: 0.7,
    confidence: 0.75,
    freshness: 0.7,
    conditions: 0.85,
    predictability: 0.8,
    ...breakdown,
  };
  return {
    id,
    label: `Candidate ${id}`,
    coords: [
      [40.7, -74],
      [40.75, -73.98],
    ],
    distanceKm: 5 + (id.charCodeAt(0) % 5) * 0.3,
    etaMin: 10 + (id.charCodeAt(0) % 4),
    turns: 3,
    segments: [
      {
        id: `${id}1`,
        name: `Segment ${id}1`,
        coords: [
          [40.7, -74],
          [40.75, -73.98],
        ],
        confidence: merged.confidence,
        freshnessHrs: 24,
        source: "Inferred",
        speedLimit: 30,
        flags: [],
      },
    ],
    hazards: [],
    breakdown: merged,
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

const fixture = () =>
  scoreCandidates(
    [
      mockRoute("A", { confidence: 0.92, time: 0.88 }),
      mockRoute("B", { confidence: 0.78, time: 0.95 }),
      mockRoute("C", { confidence: 0.7, time: 0.82 }),
    ],
    "balanced",
    PROFILE_WEIGHTS.balanced,
    DEFAULT_SCENARIO,
  );

describe("computeExperimentationStatistics", () => {
  it("returns null with fewer than two viable routes", () => {
    const one = scoreCandidates(
      [mockRoute("A")],
      "balanced",
      PROFILE_WEIGHTS.balanced,
      DEFAULT_SCENARIO,
    );
    expect(
      computeExperimentationStatistics(one, "balanced", PROFILE_WEIGHTS.balanced, DEFAULT_SCENARIO),
    ).toBeNull();
  });

  it("is deterministic for the same inputs", () => {
    const routes = fixture();
    const first = computeExperimentationStatistics(
      routes,
      "balanced",
      PROFILE_WEIGHTS.balanced,
      DEFAULT_SCENARIO,
      undefined,
      { trials: 60 },
    );
    const second = computeExperimentationStatistics(
      routes,
      "balanced",
      PROFILE_WEIGHTS.balanced,
      DEFAULT_SCENARIO,
      undefined,
      { trials: 60 },
    );
    expect(second).toEqual(first);
  });

  it("keeps Wilson bounds inside [0, 1]", () => {
    const stats = computeExperimentationStatistics(
      fixture(),
      "conservative",
      PROFILE_WEIGHTS.conservative,
      DEFAULT_SCENARIO,
      undefined,
      { trials: 80 },
    );
    expect(stats).not.toBeNull();
    const ci = stats!.confidenceIntervals.winnerWinRate;
    expect(ci.lower).toBeGreaterThanOrEqual(0);
    expect(ci.upper).toBeLessThanOrEqual(1);
    expect(ci.lower).toBeLessThanOrEqual(ci.upper);
  });

  it("orders tornado entries by absolute delta win rate", () => {
    const stats = computeExperimentationStatistics(
      fixture(),
      "balanced",
      PROFILE_WEIGHTS.balanced,
      DEFAULT_SCENARIO,
      undefined,
      { trials: 100 },
    );
    const tornado = stats!.sensitivityAnalysis.tornado;
    for (let i = 1; i < tornado.length; i++) {
      expect(Math.abs(tornado[i - 1]!.deltaPWin)).toBeGreaterThanOrEqual(
        Math.abs(tornado[i]!.deltaPWin),
      );
    }
  });

  it("counts exact ties separately without awarding the first listed route a win", () => {
    const a = mockRoute("A"),
      b = { ...a, id: "B" };
    const stats = computeExperimentationStatistics(
      [a, b],
      "balanced",
      PROFILE_WEIGHTS.balanced,
      DEFAULT_SCENARIO,
      undefined,
      { trials: 40 },
    )!;
    expect(stats.hypothesisTesting.gap.signTestP).toBe(1);
    expect(stats.pair.primary).toEqual({ left: 0, right: 0, ties: 40, interval: null });
    expect(stats.probability.tiedTrials).toBe(40);
    expect(stats.probability.byRoute.map((r) => r.winCount)).toEqual([0, 0]);
    expect(stats.pair.matched).toBe(0);
    expect(stats.regression.r2).toBeNull();
    expect(stats.confidenceIntervals.suitabilityGap).toEqual({ point: 0, lower: 0, upper: 0 });
  });

  it("matches known exact tails, including small samples and extreme counts", () => {
    expect(binomialUpper(3, 4, 0.5)).toBeCloseTo(5 / 16, 12);
    expect(binomialUpper(4, 4, 0.25)).toBeCloseTo(1 / 256, 12);
    expect(pairedP(8, 2)).toBeCloseTo(112 / 1024, 12);
    expect(pairedP(2, 8)).toBeCloseTo(pairedP(8, 2), 14);
    expect(pairedP(0, 0)).toBe(1);
    expect(pairedP(1000, 1000)).toBeCloseTo(1, 12);
    expect(pairedP(1980, 20)).toBeLessThan(1e-40);
    expect(wilsonInterval(0, 10)!.upper).toBeCloseTo(0.2775328, 6);
    expect(wilsonInterval(10, 10)!.upper).toBe(1);
    expect(formatPValue(pairedP(13, 0))).toBe("<0.001");
  });
  it("tests profile switches only on discordant non-tied draws", () => {
    const rows = [
      ...Array(8).fill([1, -1]),
      ...Array(2).fill([-1, 1]),
      [1, 1],
      [-1, -1],
      [0, 1],
      [-1, 0],
    ];
    const pair = pairedOutcomes(rows.map(([gap, alternativeGap]) => ({ gap, alternativeGap })));
    expect(pair).toMatchObject({
      matched: 12,
      toLeft: 2,
      toRight: 8,
      primary: { ties: 1 },
      comparison: { ties: 1 },
    });
    expect(pair.mcnemarP).toBeCloseTo(112 / 1024, 12);
  });
});

describe("Ann Arbor route experiment", () => {
  const routes = annArborRoutes();
  function run(options: ExperimentOptions = {}, scenario = DEFAULT_SCENARIO, hour?: number) {
    return computeExperimentationStatistics(
      routes,
      "balanced",
      PROFILE_WEIGHTS.balanced,
      scenario,
      hour,
      options,
    )!;
  }
  it("uses the same pair for every trial, including losses and wins by another route", () => {
    const stats = run({ pair: ["B", "F"], trials: 200, spread: 0.7 });
    const ids = stats.probability.byRoute.map((r) => r.routeId);
    expect(stats.rows.some((row) => row.winner === "A")).toBe(true);
    expect(stats.rows.some((row) => row.gap < 0)).toBe(true);
    expect(stats.rows.some((row) => row.gap > 0)).toBe(true);
    for (const row of stats.rows)
      expect(row.gap).toBe(row.scores[ids.indexOf("B")]! - row.scores[ids.indexOf("F")]!);
    expect(
      stats.probability.byRoute.reduce((sum, r) => sum + r.winCount, 0) +
        stats.probability.tiedTrials,
    ).toBe(200);
    const reverse = run({ pair: ["F", "B"], trials: 200, spread: 0.7 });
    expect(stats.confidenceIntervals.suitabilityGap.point).toBeCloseTo(
      -reverse.confidenceIntervals.suitabilityGap.point,
      12,
    );
    expect(stats.confidenceIntervals.suitabilityGap.upper).toBeCloseTo(
      -reverse.confidenceIntervals.suitabilityGap.lower!,
      12,
    );
    expect(stats.pair.signTestP).toBe(reverse.pair.signTestP);
    expect(stats.pair.toLeft).toBe(reverse.pair.toRight);
    expect(stats.regression.singular).toBe(false);
    expect(stats.regression.r2).toBeGreaterThan(0.85);
  });
  it("replays both profiles with exactly the same draws and modeled departure time", () => {
    const scenario = { ...DEFAULT_SCENARIO, hazardSeverity: 2, freshnessPenaltyHrs: 48 };
    const stats = run({ pair: ["A", "F"], seed: 618, trials: 50 }, scenario, 8);
    const other = computeExperimentationStatistics(
      routes,
      "conservative",
      PROFILE_WEIGHTS.conservative,
      scenario,
      8,
      { pair: ["A", "F"], seed: 618, trials: 50 },
    )!;
    expect(stats.rows.map((r) => r.alternativeGap)).toEqual(other.rows.map((r) => r.gap));
    for (const row of stats.rows.slice(0, 10)) {
      const scored = scoreCandidates(routes, "custom", row.weights, scenario, 8);
      for (const [i, r] of stats.probability.byRoute.entries()) {
        expect(row.scores[i]).toBeCloseTo(scored.find((s) => s.id === r.routeId)!.suitability, 12);
      }
    }
    for (const curve of stats.sensitivityAnalysis.curves) {
      const control = curve.points.find((pt) => pt.value === curve.current)!;
      expect(control.deltaPWin).toEqual(0);
      expect(control.pWin).toEqual(stats.confidenceIntervals.winnerWinRate.point);
      expect(new Set(curve.points.map((pt) => pt.value)).size).toBe(curve.points.length);
    }
  });
  it("respects exclusions, even when the same pair was selected before a closure", () => {
    const stats = run({ pair: ["A", "F"] }, { ...DEFAULT_SCENARIO, closedSegmentIds: ["A1"] });
    expect(stats.probability.byRoute.some((r) => r.routeId === "A")).toBe(false);
    expect(stats.pair.left).not.toBe("A");
    expect(stats.pair.left).not.toBe(stats.pair.right);
    expect(stats.sensitivityAnalysis.curves[0]!.points.at(-1)?.viable).toBe(0);
  });
  it("matches the bundled experiment and exports each signed gap with reproducible inputs", () => {
    const stats = run();
    expect(stats.pair).toMatchObject({
      left: "A",
      right: "F",
      primary: { left: 488, right: 12 },
      comparison: { left: 0, right: 500 },
    });
    const trialLines = trialCsv(stats).trim().split("\r\n");
    expect(trialLines.length).toBe(501);
    expect(trialLines[0]).toContain("factor_time");
    expect(Number(trialLines[1]!.split(",")[8])).toBeCloseTo(stats.rows[0]!.gap * 100, 12);
    expect(trialCsv(run({ seed: 507 }))).not.toEqual(trialCsv(stats));
    expect(trialCsv(stats)).not.toMatch(/coords|segments|reports|latitude/);
    const stats2 = run({ trials: 1000 });
    expect(stats2.rows.slice(0, 500)).toEqual(stats.rows);
    expect(stats2.confidenceIntervals.winnerWinRate.lower).toBeGreaterThan(0.9);
  });
  it("explains the selected pair separately from the global winner", () => {
    const stats = run({ pair: ["B", "C"] });
    const summary = summarizeExperimentation(stats)!;
    const route = routes.find((r) => r.id === summary.winnerId)!;
    const text = describeRouteRecommendation({
      profile: "balanced",
      route,
      stability: { trials: 0, stable: 0 },
      experimentation: summary,
    });
    expect(text).toContain("Route A wins outright");
    expect(text).toContain("Route B minus Route C");
  });
});
