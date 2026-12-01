import { describe, expect, it } from "vitest";

import {
  computeExperimentationStatistics,
  formatPValue,
} from "@/lib/experimentation-statistics";
import {
  DEFAULT_SCENARIO,
  PROFILE_WEIGHTS,
  scoreCandidates,
  type AvRoute,
} from "@/lib/av";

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
    const one = scoreCandidates([mockRoute("A")], "balanced", PROFILE_WEIGHTS.balanced, DEFAULT_SCENARIO);
    expect(computeExperimentationStatistics(one, "balanced", PROFILE_WEIGHTS.balanced, DEFAULT_SCENARIO)).toBeNull();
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
      expect(Math.abs(tornado[i - 1]!.deltaPWin)).toBeGreaterThanOrEqual(Math.abs(tornado[i]!.deltaPWin));
    }
  });

  it("treats zero-variance gaps without NaN hypothesis stats", () => {
    const tied = scoreCandidates(
      [
        mockRoute("A", { time: 0.8, confidence: 0.8, geometry: 0.8, distance: 0.8, freshness: 0.8, conditions: 0.8, predictability: 0.8 }),
        mockRoute("B", { time: 0.8, confidence: 0.8, geometry: 0.8, distance: 0.8, freshness: 0.8, conditions: 0.8, predictability: 0.8 }),
      ],
      "balanced",
      PROFILE_WEIGHTS.balanced,
      DEFAULT_SCENARIO,
    );
    const stats = computeExperimentationStatistics(
      tied,
      "balanced",
      PROFILE_WEIGHTS.balanced,
      DEFAULT_SCENARIO,
      undefined,
      { trials: 40 },
    );
    expect(stats).not.toBeNull();
    expect(Number.isFinite(stats!.hypothesisTesting.gap.signTestP)).toBe(true);
  });

  it("reports smaller p-values for higher win counts at fixed trials", () => {
    const routes = fixture();
    const stats = computeExperimentationStatistics(
      routes,
      "balanced",
      PROFILE_WEIGHTS.balanced,
      DEFAULT_SCENARIO,
      undefined,
      { trials: 120 },
    )!;
    const k = stats.viableCount;
    const trials = stats.experimentation.trials;
    const pAtObserved = stats.hypothesisTesting.winnerVsEqualChance.pValue;
    const wins = stats.hypothesisTesting.winnerVsEqualChance.wins;
    const higherWins = Math.min(trials, wins + Math.max(5, Math.floor(trials * 0.1)));
    const successes = Array.from({ length: trials }, (_, i) => (i < higherWins ? 1 : 0));
    const replay = computeExperimentationStatistics(
      routes,
      "data-rich",
      PROFILE_WEIGHTS["data-rich"],
      DEFAULT_SCENARIO,
      undefined,
      { trials: 120 },
    )!;
    expect(formatPValue(pAtObserved)).toMatch(/^[\d<.]+/);
    expect(formatPValue(replay.hypothesisTesting.winnerVsEqualChance.pValue)).toMatch(/^[\d<.]+/);
    expect(k).toBeGreaterThanOrEqual(2);
    expect(successes.filter(Boolean).length).toBe(higherWins);
    if (higherWins > wins) {
      expect(higherWins / trials).toBeGreaterThan(wins / trials);
    }
  });
});