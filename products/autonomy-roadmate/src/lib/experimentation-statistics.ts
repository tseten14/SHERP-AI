import {
  hashString,
  rng,
  runWeightPerturbationTrials,
  scoreCandidates,
  trialSeedKey,
  type AvRoute,
  type ProfileId,
  type RouteWeights,
  type Scenario,
  type WeightKey,
} from "@/lib/av";

export { runWeightPerturbationTrials, trialSeedKey };
export type { TrialRecord } from "@/lib/av";

const WEIGHT_KEYS: WeightKey[] = [
  "time",
  "distance",
  "geometry",
  "confidence",
  "freshness",
  "conditions",
  "predictability",
];

const hash = hashString;

function wilsonInterval(successes: number, trials: number, z = 1.96): { lower: number; upper: number } {
  if (trials <= 0) return { lower: 0, upper: 1 };
  const p = successes / trials;
  const z2 = z * z;
  const denom = 1 + z2 / trials;
  const centre = (p + z2 / (2 * trials)) / denom;
  const margin =
    (z * Math.sqrt((p * (1 - p)) / trials + z2 / (4 * trials * trials))) / denom;
  return {
    lower: Math.max(0, centre - margin),
    upper: Math.min(1, centre + margin),
  };
}

function binomialTailP(successes: number, trials: number, p0: number): number {
  if (trials <= 0) return 1;
  const mean = trials * p0;
  const variance = trials * p0 * (1 - p0);
  if (variance <= 0) return successes >= mean ? 0 : 1;
  const z = (successes - 0.5 - mean) / Math.sqrt(variance);
  const cdf = normalCdf(z);
  return Math.min(1, Math.max(0, 1 - cdf));
}

function normalCdf(z: number): number {
  return 0.5 * (1 + erf(z / Math.SQRT2));
}

function erf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-ax * ax));
  return sign * y;
}

function variance(values: number[]) {
  if (values.length < 2) return 0;
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1);
}

function bootstrapMeanCI(values: number[], seed: number, alpha = 0.05, reps = 400): {
  lower: number | null;
  upper: number | null;
} {
  if (values.length < 2) return { lower: values[0] ?? null, upper: values[0] ?? null };
  if (variance(values) === 0) {
    const flat = values[0] ?? null;
    return { lower: flat, upper: flat };
  }
  const random = rng(seed);
  const means: number[] = [];
  for (let b = 0; b < reps; b++) {
    let sum = 0;
    for (let i = 0; i < values.length; i++) {
      sum += values[Math.floor(random() * values.length)] ?? 0;
    }
    means.push(sum / values.length);
  }
  means.sort((a, b) => a - b);
  const lo = means[Math.floor((alpha / 2) * (reps - 1))] ?? means[0] ?? null;
  const hi = means[Math.ceil((1 - alpha / 2) * (reps - 1))] ?? means[means.length - 1] ?? null;
  return { lower: lo, upper: hi };
}

function spearmanRho(xs: number[], ys: number[]): number {
  if (xs.length !== ys.length || xs.length < 2) return 0;
  const rank = (values: number[]) => {
    const order = values.map((value, index) => ({ value, index })).sort((a, b) => a.value - b.value);
    const ranks = new Array<number>(values.length);
    for (let i = 0; i < order.length; ) {
      let j = i;
      while (j + 1 < order.length && order[j + 1]?.value === order[i]?.value) j++;
      const avg = (i + j + 2) / 2;
      for (let k = i; k <= j; k++) ranks[order[k]?.index ?? 0] = avg;
      i = j + 1;
    }
    return ranks;
  };
  const rx = rank(xs);
  const ry = rank(ys);
  const mx = rx.reduce((s, v) => s + v, 0) / rx.length;
  const my = ry.reduce((s, v) => s + v, 0) / ry.length;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < rx.length; i++) {
    const a = (rx[i] ?? 0) - mx;
    const b = (ry[i] ?? 0) - my;
    num += a * b;
    dx += a * a;
    dy += b * b;
  }
  const den = Math.sqrt(dx * dy);
  return den > 0 ? num / den : 0;
}

type OlsResult = {
  coefficients: number[];
  names: string[];
  r2: number | null;
  residualSe: number | null;
  singular: boolean;
  invXtX: number[][] | null;
  dof: number;
};

function invertMatrix(matrix: number[][]): number[][] | null {
  const n = matrix.length;
  const aug = matrix.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(aug[row]?.[col] ?? 0) > Math.abs(aug[pivot]?.[col] ?? 0)) pivot = row;
    }
    const pivotRow = aug[pivot];
    const pivotCol = pivotRow?.[col] ?? 0;
    if (Math.abs(pivotCol) < 1e-12) return null;
    if (pivot !== col) [aug[col], aug[pivot]] = [aug[pivot]!, aug[col]!];
    const scale = aug[col]![col]!;
    for (let j = 0; j < 2 * n; j++) aug[col]![j]! /= scale;
    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = aug[row]![col]!;
      for (let j = 0; j < 2 * n; j++) aug[row]![j]! -= factor * aug[col]![j]!;
    }
  }
  return aug.map((row) => row.slice(n));
}

function olsRegression(
  rows: number[][],
  y: number[],
  names: string[],
): OlsResult {
  const n = y.length;
  const p = rows[0]?.length ?? 0;
  if (n <= p + 1)
    return { coefficients: [], names, r2: null, residualSe: null, singular: true, invXtX: null, dof: 0 };
  const xtx = Array.from({ length: p }, () => Array<number>(p).fill(0));
  const xty = Array<number>(p).fill(0);
  for (let i = 0; i < n; i++) {
    const row = rows[i] ?? [];
    const yi = y[i] ?? 0;
    for (let a = 0; a < p; a++) {
      xty[a]! += (row[a] ?? 0) * yi;
      for (let b = 0; b < p; b++) xtx[a]![b]! += (row[a] ?? 0) * (row[b] ?? 0);
    }
  }
  const inv = invertMatrix(xtx);
  if (!inv)
    return { coefficients: [], names, r2: null, residualSe: null, singular: true, invXtX: null, dof: 0 };
  const beta = Array.from({ length: p }, (_, a) =>
    inv[a]!.reduce((sum, value, b) => sum + value * (xty[b] ?? 0), 0),
  );
  const yMean = y.reduce((s, v) => s + v, 0) / n;
  let sse = 0;
  let sst = 0;
  for (let i = 0; i < n; i++) {
    const row = rows[i] ?? [];
    const pred = row.reduce((sum, value, j) => sum + value * (beta[j] ?? 0), 0);
    sse += ((y[i] ?? 0) - pred) ** 2;
    sst += ((y[i] ?? 0) - yMean) ** 2;
  }
  const r2 = sst > 0 ? 1 - sse / sst : null;
  const residualSe = n > p ? Math.sqrt(sse / (n - p)) : null;
  return {
    coefficients: beta,
    names,
    r2,
    residualSe,
    singular: false,
    invXtX: inv,
    dof: n - p,
  };
}

function coefCI(
  ols: OlsResult,
  inv: number[][] | null,
  index: number,
  dof: number,
  alpha: number,
): { lower: number; upper: number } | null {
  if (!inv || ols.residualSe == null || dof <= 0) return null;
  const se = ols.residualSe * Math.sqrt(inv[index]?.[index] ?? 0);
  const t = 1.96;
  const est = ols.coefficients[index] ?? 0;
  return { lower: est - t * se, upper: est + t * se };
}

function twoProportionZ(successA: number, nA: number, successB: number, nB: number) {
  if (nA <= 0 || nB <= 0) return { z: 0, pValue: 1 };
  const pA = successA / nA;
  const pB = successB / nB;
  const pooled = (successA + successB) / (nA + nB);
  const se = Math.sqrt(pooled * (1 - pooled) * (1 / nA + 1 / nB));
  if (se <= 0) return { z: 0, pValue: 1 };
  const z = (pA - pB) / se;
  return { z, pValue: 2 * (1 - normalCdf(Math.abs(z))) };
}

export type ExperimentationStatistics = {
  baselineWinnerId: string;
  runnerUpId: string | null;
  viableCount: number;
  experimentation: {
    trials: number;
    alpha: number;
    seedKey: string;
    nullHypotheses: {
      equalWinChance: string;
      zeroGap: string;
    };
    perturbation: {
      weightJitter: string;
      scenarioOat: string;
    };
  };
  probability: {
    byRoute: {
      routeId: string;
      winCount: number;
      top2Count: number;
      pWin: number;
      pTop2: number;
    }[];
  };
  confidenceIntervals: {
    winnerWinRate: { point: number; lower: number; upper: number; level: number };
    suitabilityGap: {
      point: number;
      lower: number | null;
      upper: number | null;
      level: number;
    };
    regressionCoefficients: {
      name: string;
      estimate: number;
      lower: number | null;
      upper: number | null;
    }[];
  };
  hypothesisTesting: {
    winnerVsEqualChance: { pValue: number; nullP: number; wins: number; trials: number };
    gap: {
      tStatistic: number | null;
      pValue: number | null;
      cohensD: number | null;
      signTestP: number;
    };
    scenarioPerturbations: { dimension: string; pValue: number; z: number }[];
  };
  regression: {
    weightDrivers: {
      coefficients: Record<string, number>;
      r2: number | null;
      residualSe: number | null;
      singular: boolean;
    };
    crossRoute: {
      coefficients: Record<string, number>;
      r2: number | null;
      descriptive: boolean;
    } | null;
  };
  sensitivityAnalysis: {
    tornado: {
      dimension: string;
      label: string;
      deltaPWin: number;
      winnerFlip: boolean;
      direction: "up" | "down";
    }[];
    weightElasticity: { key: WeightKey; spearmanRho: number }[];
    drivers: string[];
    curves: Partial<
      Record<
        "minConfidence" | "freshnessPenaltyHrs" | "hazardSeverity" | "departHour",
        { value: number; pWin: number }[]
      >
    >;
  };
};

function rankedViable(candidates: AvRoute[], profile: ProfileId, weights: RouteWeights, scenario: Scenario, departHour?: number) {
  return scoreCandidates(candidates, profile, weights, scenario, departHour).filter(
    (route) => !route.excluded,
  );
}

function replayTrials(
  candidates: AvRoute[],
  scenario: Scenario,
  departHour: number | undefined,
  jitteredWeights: RouteWeights[],
  targetWinnerId: string,
) {
  let wins = 0;
  for (const jittered of jitteredWeights) {
    const winner = scoreCandidates(candidates, "custom", jittered, scenario, departHour).find(
      (route) => !route.excluded,
    );
    if (winner?.id === targetWinnerId) wins++;
  }
  return wins;
}

function scenarioWinCurve(
  candidates: AvRoute[],
  profile: ProfileId,
  weights: RouteWeights,
  baseScenario: Scenario,
  departHour: number | undefined,
  dimension: "minConfidence" | "freshnessPenaltyHrs" | "hazardSeverity" | "departHour",
  baselineWinnerId: string,
  jitteredWeights: RouteWeights[],
  steps: number[],
): { value: number; pWin: number }[] {
  return steps.map((value) => {
    const scenario = { ...baseScenario };
    let hour = departHour;
    if (dimension === "minConfidence") scenario.minConfidence = value;
    else if (dimension === "freshnessPenaltyHrs") scenario.freshnessPenaltyHrs = value;
    else if (dimension === "hazardSeverity") scenario.hazardSeverity = value;
    else hour = value;
    const wins = replayTrials(candidates, scenario, hour, jitteredWeights, baselineWinnerId);
    return { value, pWin: wins / Math.max(1, jitteredWeights.length) };
  });
}

export function computeExperimentationStatistics(
  rawRoutes: AvRoute[],
  profile: ProfileId,
  weights: RouteWeights,
  scenario: Scenario,
  departHour?: number,
  options?: { trials?: number; alpha?: number },
): ExperimentationStatistics | null {
  const trials = options?.trials ?? 200;
  const alpha = options?.alpha ?? 0.05;
  const viable = rankedViable(rawRoutes, profile, weights, scenario, departHour);
  if (viable.length < 2) return null;

  const baselineWinnerId = viable[0]?.id ?? "";
  const runnerUpId = viable[1]?.id ?? null;
  const seedKey = trialSeedKey(rawRoutes, profile, ":experiment");
  const records = runWeightPerturbationTrials(
    rawRoutes,
    profile,
    weights,
    scenario,
    departHour,
    trials,
    ":experiment",
  );
  if (!records.length) return null;

  const viableIds = new Set(viable.map((route) => route.id));
  const winCounts = new Map<string, number>();
  const top2Counts = new Map<string, number>();
  for (const id of viableIds) {
    winCounts.set(id, 0);
    top2Counts.set(id, 0);
  }
  for (const record of records) {
    winCounts.set(record.winnerId, (winCounts.get(record.winnerId) ?? 0) + 1);
    for (const id of record.top2Ids) {
      if (viableIds.has(id)) top2Counts.set(id, (top2Counts.get(id) ?? 0) + 1);
    }
  }

  const byRoute = [...viableIds]
    .map((routeId) => ({
      routeId,
      winCount: winCounts.get(routeId) ?? 0,
      top2Count: top2Counts.get(routeId) ?? 0,
      pWin: (winCounts.get(routeId) ?? 0) / trials,
      pTop2: (top2Counts.get(routeId) ?? 0) / trials,
    }))
    .sort((a, b) => b.pWin - a.pWin);

  const winnerWins = winCounts.get(baselineWinnerId) ?? 0;
  const wilson = wilsonInterval(winnerWins, trials);
  const gaps = records.map((record) => record.gap);
  const gapMean = gaps.reduce((s, v) => s + v, 0) / gaps.length;
  const gapBootstrap = bootstrapMeanCI(gaps, hash(seedKey + ":gap"), alpha);

  const k = viable.length;
  const nullP = 1 / k;
  const winnerP = binomialTailP(winnerWins, trials, nullP);

  const gapVar = variance(gaps);
  const gapStd = Math.sqrt(gapVar);
  let tStatistic: number | null = null;
  let gapP: number | null = null;
  let cohensD: number | null = null;
  if (gapStd > 1e-12 && gaps.length > 1) {
    tStatistic = gapMean / (gapStd / Math.sqrt(gaps.length));
    gapP = 2 * (1 - normalCdf(Math.abs(tStatistic)));
    cohensD = gapMean / gapStd;
  } else if (gaps.length > 0) {
    cohensD = gapMean === 0 ? 0 : null;
    gapP = gapMean === 0 ? 1 : null;
  }
  const positiveGaps = gaps.filter((gap) => gap > 0).length;
  const signTestP =
    gaps.length > 0 ? 2 * Math.min(binomialTailP(positiveGaps, gaps.length, 0.5), 1) : 1;

  const designRows = records.map((record) => [1, ...WEIGHT_KEYS.map((key) => record.normalizedWeights[key])]);
  const y = records.map((record) => record.winnerSuitability);
  const weightOls = olsRegression(designRows, y, ["intercept", ...WEIGHT_KEYS]);
  const regressionCoefficients = weightOls.names.map((name, index) => {
    const ci = coefCI(weightOls, weightOls.invXtX, index, weightOls.dof, alpha);
    return {
      name,
      estimate: weightOls.coefficients[index] ?? 0,
      lower: ci?.lower ?? null,
      upper: ci?.upper ?? null,
    };
  });

  const weightCoef: Record<string, number> = {};
  weightOls.names.forEach((name, i) => {
    weightCoef[name] = weightOls.coefficients[i] ?? 0;
  });

  const featureNames = WEIGHT_KEYS;
  const crossRows = viable.map((route) => [1, ...featureNames.map((key) => route.breakdown[key])]);
  const crossY = viable.map((route) => route.suitability);
  const crossOls = olsRegression(crossRows, crossY, ["intercept", ...featureNames]);
  const crossCoef: Record<string, number> = {};
  crossOls.names.forEach((name, i) => {
    crossCoef[name] = crossOls.coefficients[i] ?? 0;
  });

  const jitteredWeights = records.map((record) => record.jitteredWeights);
  const baselineWinRate = winnerWins / trials;

  type TornadoSpec = {
    dimension: string;
    label: string;
    direction: "up" | "down";
    scenario: Scenario;
    departHour?: number;
  };
  const tornadoSpecs: TornadoSpec[] = [
    {
      dimension: "minConfidence",
      label: "Minimum confidence",
      direction: "up",
      scenario: {
        ...scenario,
        minConfidence: Math.min(0.9, scenario.minConfidence + 0.1),
      },
    },
    {
      dimension: "minConfidence",
      label: "Minimum confidence",
      direction: "down",
      scenario: { ...scenario, minConfidence: Math.max(0, scenario.minConfidence - 0.1) },
    },
    {
      dimension: "freshnessPenaltyHrs",
      label: "Sample data age",
      direction: "up",
      scenario: {
        ...scenario,
        freshnessPenaltyHrs: Math.min(240, scenario.freshnessPenaltyHrs + 48),
      },
    },
    {
      dimension: "freshnessPenaltyHrs",
      label: "Sample data age",
      direction: "down",
      scenario: {
        ...scenario,
        freshnessPenaltyHrs: Math.max(0, scenario.freshnessPenaltyHrs - 48),
      },
    },
    {
      dimension: "hazardSeverity",
      label: "Hazard severity",
      direction: "up",
      scenario: { ...scenario, hazardSeverity: Math.min(3, scenario.hazardSeverity + 0.5) },
    },
    {
      dimension: "hazardSeverity",
      label: "Hazard severity",
      direction: "down",
      scenario: { ...scenario, hazardSeverity: Math.max(0, scenario.hazardSeverity - 0.5) },
    },
  ];
  if (departHour != null) {
    tornadoSpecs.push(
      {
        dimension: "departHour",
        label: "Departure hour",
        direction: "up",
        scenario,
        departHour: (departHour + 2) % 24,
      },
      {
        dimension: "departHour",
        label: "Departure hour",
        direction: "down",
        scenario,
        departHour: (departHour + 22) % 24,
      },
    );
  }

  const tornado: ExperimentationStatistics["sensitivityAnalysis"]["tornado"] = [];
  const scenarioPerturbations: { dimension: string; pValue: number; z: number }[] = [];
  const seenDimension = new Set<string>();

  for (const spec of tornadoSpecs) {
    const nominalWinner = rankedViable(
      rawRoutes,
      profile,
      weights,
      spec.scenario,
      spec.departHour ?? departHour,
    )[0]?.id;
    const perturbedWins = replayTrials(
      rawRoutes,
      spec.scenario,
      spec.departHour ?? departHour,
      jitteredWeights,
      baselineWinnerId,
    );
    const perturbedRate = perturbedWins / trials;
    tornado.push({
      dimension: spec.dimension,
      label: spec.label,
      deltaPWin: perturbedRate - baselineWinRate,
      winnerFlip: Boolean(nominalWinner && nominalWinner !== baselineWinnerId),
      direction: spec.direction,
    });
    const key = `${spec.dimension}:${spec.direction}`;
    if (!seenDimension.has(spec.dimension)) {
      seenDimension.add(spec.dimension);
      const { z, pValue } = twoProportionZ(winnerWins, trials, perturbedWins, trials);
      scenarioPerturbations.push({ dimension: spec.dimension, pValue, z });
    }
  }

  tornado.sort((a, b) => Math.abs(b.deltaPWin) - Math.abs(a.deltaPWin));

  const weightElasticity = WEIGHT_KEYS.map((key) => ({
    key,
    spearmanRho: spearmanRho(
      records.map((record) => record.normalizedWeights[key]),
      records.map((record) => record.winnerSuitability),
    ),
  })).sort((a, b) => Math.abs(b.spearmanRho) - Math.abs(a.spearmanRho));

  const drivers = [
    ...tornado.slice(0, 3).map((item) => `${item.label} (${item.direction})`),
    ...weightElasticity.slice(0, 2).map((item) => item.key),
  ].slice(0, 5);

  const curves: ExperimentationStatistics["sensitivityAnalysis"]["curves"] = {};
  const confSteps = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8].map((v) =>
    Math.max(0, Math.min(0.9, scenario.minConfidence - 0.3 + v * 0.1)),
  );
  curves.minConfidence = scenarioWinCurve(
    rawRoutes,
    profile,
    weights,
    scenario,
    departHour,
    "minConfidence",
    baselineWinnerId,
    jitteredWeights,
    [...new Set(confSteps.map((v) => Math.round(v * 100) / 100))],
  );
  curves.freshnessPenaltyHrs = scenarioWinCurve(
    rawRoutes,
    profile,
    weights,
    scenario,
    departHour,
    "freshnessPenaltyHrs",
    baselineWinnerId,
    jitteredWeights,
    [0, 48, 96, 144, 192, 240].map((v) =>
      Math.max(0, Math.min(240, scenario.freshnessPenaltyHrs - 96 + v)),
    ),
  );
  curves.hazardSeverity = scenarioWinCurve(
    rawRoutes,
    profile,
    weights,
    scenario,
    departHour,
    "hazardSeverity",
    baselineWinnerId,
    jitteredWeights,
    [0, 0.5, 1, 1.5, 2, 2.5, 3].map((v) =>
      Math.max(0, Math.min(3, scenario.hazardSeverity - 1 + v * 0.5)),
    ),
  );
  if (departHour != null) {
    curves.departHour = scenarioWinCurve(
      rawRoutes,
      profile,
      weights,
      scenario,
      departHour,
      "departHour",
      baselineWinnerId,
      jitteredWeights,
      Array.from({ length: 9 }, (_, i) => (departHour - 4 + i + 24) % 24),
    );
  }

  return {
    baselineWinnerId,
    runnerUpId,
    viableCount: k,
    experimentation: {
      trials,
      alpha,
      seedKey,
      nullHypotheses: {
        equalWinChance: `H0_weight: each of ${k} viable routes equally likely to win (p=${nullP.toFixed(3)})`,
        zeroGap: "H0_gap: mean suitability gap between first and second equals 0",
      },
      perturbation: {
        weightJitter: "Each trial multiplies profile weights by U(0.7, 1.3) with fixed seed",
        scenarioOat: "One-at-a-time scenario deltas with replayed jittered weights",
      },
    },
    probability: { byRoute },
    confidenceIntervals: {
      winnerWinRate: { point: winnerWins / trials, ...wilson, level: 1 - alpha },
      suitabilityGap: { point: gapMean, ...gapBootstrap, level: 1 - alpha },
      regressionCoefficients,
    },
    hypothesisTesting: {
      winnerVsEqualChance: { pValue: winnerP, nullP, wins: winnerWins, trials },
      gap: { tStatistic, pValue: gapP, cohensD, signTestP },
      scenarioPerturbations,
    },
    regression: {
      weightDrivers: {
        coefficients: weightCoef,
        r2: weightOls.r2,
        residualSe: weightOls.residualSe,
        singular: weightOls.singular,
      },
      crossRoute:
        viable.length >= 2
          ? {
              coefficients: crossCoef,
              r2: crossOls.r2,
              descriptive: viable.length < 5,
            }
          : null,
    },
    sensitivityAnalysis: {
      tornado,
      weightElasticity,
      drivers,
      curves,
    },
  };
}

/** Summary for route explanations (no full payload). */
export type ExperimentationSummary = {
  winnerId: string;
  runnerUpId: string | null;
  wins: number;
  trials: number;
  winRateCi: { lower: number; upper: number };
  pValueVsEqual: number;
  gapCi: { lower: number | null; upper: number | null; point: number };
};

export function summarizeExperimentation(
  stats: ExperimentationStatistics | null,
): ExperimentationSummary | null {
  if (!stats) return null;
  return {
    winnerId: stats.baselineWinnerId,
    runnerUpId: stats.runnerUpId,
    wins: stats.hypothesisTesting.winnerVsEqualChance.wins,
    trials: stats.experimentation.trials,
    winRateCi: {
      lower: stats.confidenceIntervals.winnerWinRate.lower,
      upper: stats.confidenceIntervals.winnerWinRate.upper,
    },
    pValueVsEqual: stats.hypothesisTesting.winnerVsEqualChance.pValue,
    gapCi: {
      point: stats.confidenceIntervals.suitabilityGap.point,
      lower: stats.confidenceIntervals.suitabilityGap.lower,
      upper: stats.confidenceIntervals.suitabilityGap.upper,
    },
  };
}

export function formatPValue(p: number): string {
  if (!Number.isFinite(p)) return "n/a";
  if (p < 0.001) return "<0.001";
  return p.toFixed(3);
}