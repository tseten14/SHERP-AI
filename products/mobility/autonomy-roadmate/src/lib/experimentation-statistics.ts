import {
  DEFAULT_SCENARIO,
  PROFILE_WEIGHTS,
  WEIGHT_KEYS,
  hashString,
  normalizeWeights,
  rng,
  scoreCandidates,
  weightedScore,
  type AvRoute,
  type ProfileId,
  type RouteWeights,
  type Scenario,
  type WeightKey,
} from "./av";

export type Preset = Exclude<ProfileId, "custom">;
export type ExperimentOptions = {
  trials?: number;
  seed?: number;
  spread?: number;
  pair?: [string, string];
  comparison?: Preset;
};

export function experimentSettings(options: ExperimentOptions, profile: ProfileId) {
  const { trials = 500, spread = 0.3, seed = 426, comparison } = options;
  return {
    trials: Number.isInteger(trials) && trials >= 1 && trials <= 2000 ? trials : 500,
    seed: Number.isInteger(seed) && seed >= 0 && seed <= 999999 ? seed : 426,
    spread: Number.isFinite(spread) && spread >= 0 && spread <= 0.9 ? spread : 0.3,
    comparison:
      comparison && Object.hasOwn(PROFILE_WEIGHTS, comparison) && comparison !== profile
        ? comparison
        : profile === "conservative"
          ? "balanced"
          : "conservative",
  } as const;
}

export function wilsonInterval(successes: number, trials: number) {
  if (!trials) return null;
  const z = 1.959963984540054,
    p = successes / trials;
  const denominator = 1 + (z * z) / trials;
  const center = (p + (z * z) / (2 * trials)) / denominator;
  const margin = (z * Math.sqrt((p * (1 - p) + (z * z) / (4 * trials)) / trials)) / denominator;
  return {
    lower: successes === 0 ? 0 : Math.max(0, center - margin),
    upper: successes === trials ? 1 : Math.min(1, center + margin),
  };
}

// Sum masses relative to the mode. Starting at P(X=0) would underflow for large runs.
export function binomialUpper(successes: number, trials: number, p: number) {
  if (successes <= 0) return 1;
  if (successes > trials || p === 0) return 0;
  if (p === 1) return 1;
  const mode = Math.floor((trials + 1) * p);
  let total = 1,
    tail = Number(mode >= successes),
    mass = 1;
  for (let i = mode; i > 0; i--) {
    mass *= ((i / (trials - i + 1)) * (1 - p)) / p;
    total += mass;
    if (i - 1 >= successes) tail += mass;
  }
  mass = 1;
  for (let i = mode; i < trials; i++) {
    mass *= (((trials - i) / (i + 1)) * p) / (1 - p);
    total += mass;
    if (i + 1 >= successes) tail += mass;
  }
  return Math.min(1, tail / total);
}

// Exact two-sided sign test, also used on the discordant cells of paired binary choices.
export function pairedP(left: number, right: number) {
  return Math.min(1, 2 * binomialUpper(Math.max(left, right), left + right, 0.5));
}

function variance(values: number[]) {
  if (values.length < 2) return 0;
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1);
}

function bootstrapMeanCI(
  values: number[],
  seed: number,
  alpha = 0.05,
  reps = 1000,
): {
  lower: number | null;
  upper: number | null;
} {
  if (values.length < 2) return { lower: null, upper: null };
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

type OlsResult = {
  coefficients: number[];
  names: string[];
  r2: number | null;
  residualSe: number | null;
  singular: boolean;
};

function invertMatrix(matrix: number[][]): number[][] | null {
  const n = matrix.length;
  const aug = matrix.map((row, i) => [
    ...row,
    ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)),
  ]);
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

function olsRegression(rows: number[][], y: number[], names: string[]): OlsResult {
  const n = y.length;
  const p = rows[0]?.length ?? 0;
  if (n <= p + 1) return { coefficients: [], names, r2: null, residualSe: null, singular: true };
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
  if (!inv) return { coefficients: [], names, r2: null, residualSe: null, singular: true };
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
  const r2 = sst > 1e-18 ? 1 - sse / sst : null;
  const residualSe = n > p ? Math.sqrt(sse / (n - p)) : null;
  return {
    coefficients: beta,
    names,
    r2,
    residualSe,
    singular: false,
  };
}

const precision = 1e-12;
const decision = (gap: number) => (gap > precision ? 1 : gap < -precision ? -1 : 0);
type Trial = {
  factors: RouteWeights;
  weights: RouteWeights;
  scores: number[];
  winner: string | null;
  gap: number;
  alternativeGap: number;
};
function drawWeights(base: RouteWeights, factors: RouteWeights) {
  const scaled = { ...base };
  for (const k of WEIGHT_KEYS) scaled[k] *= factors[k];
  return normalizeWeights(scaled);
}
function uniqueWinner(routes: AvRoute[], scores: number[]) {
  const max = Math.max(...scores);
  const index = scores.findIndex((x) => max - x <= precision);
  return scores.some((x, i) => i !== index && max - x <= precision)
    ? null
    : (routes[index]?.id ?? null);
}
export function pairedOutcomes(rows: Pick<Trial, "gap" | "alternativeGap">[]) {
  let left = 0,
    right = 0,
    altLeft = 0,
    altRight = 0,
    toLeft = 0,
    toRight = 0,
    matched = 0;
  for (const { gap, alternativeGap } of rows) {
    const a = decision(gap),
      b = decision(alternativeGap);
    if (a === 1) left++;
    if (a === -1) right++;
    if (b === 1) altLeft++;
    if (b === -1) altRight++;
    if (!a || !b) continue;
    matched++;
    if (a !== b) {
      if (a === 1) toRight++;
      else toLeft++;
    }
  }
  const share = (l: number, r: number) => ({
    left: l,
    right: r,
    ties: rows.length - l - r,
    interval: wilsonInterval(l, l + r),
  });
  return {
    primary: share(left, right),
    comparison: share(altLeft, altRight),
    signTestP: pairedP(left, right),
    toLeft,
    toRight,
    matched,
    mcnemarP: pairedP(toLeft, toRight),
  };
}

type Dimension = "minConfidence" | "freshnessPenaltyHrs" | "hazardSeverity" | "departHour";
function sensitivity(
  raw: AvRoute[],
  scenario: Scenario,
  hour: number | undefined,
  baselineId: string,
  rows: Trial[],
) {
  // The same draws are reused. Prepare each changed scenario only once.
  const score = (dimension: Dimension, value: number) => {
    const changed = dimension === "departHour" ? scenario : { ...scenario, [dimension]: value };
    const when = dimension === "departHour" ? value : hour;
    const candidates = scoreCandidates(
      raw,
      "balanced",
      PROFILE_WEIGHTS.balanced,
      changed,
      when,
    ).filter((r) => !r.excluded);
    const target = candidates.find((r) => r.id === baselineId);
    let wins = 0,
      gained = 0,
      lost = 0;
    for (const row of rows) {
      const original = row.winner === baselineId;
      const score = target ? weightedScore(target.breakdown, row.weights) : 0;
      const won =
        !!target &&
        candidates.every(
          (r) => r === target || score - weightedScore(r.breakdown, row.weights) > precision,
        );
      if (won) wins++;
      if (won && !original) gained++;
      if (!won && original) lost++;
    }
    return {
      value,
      viable: candidates.length,
      eligible: !!target,
      pWin: wins / rows.length,
      deltaPWin: (gained - lost) / rows.length,
      gained,
      lost,
    };
  };
  const variables: {
    key: Dimension;
    label: string;
    current: number;
    step: number;
    grid: number[];
  }[] = [
    {
      key: "minConfidence",
      label: "Minimum confidence",
      current: scenario.minConfidence,
      step: 0.1,
      grid: Array.from({ length: 10 }, (_, i) => i / 10),
    },
    {
      key: "freshnessPenaltyHrs",
      label: "Data age",
      current: scenario.freshnessPenaltyHrs,
      step: 48,
      grid: [0, 48, 96, 144, 192, 240],
    },
    {
      key: "hazardSeverity",
      label: "Hazard severity",
      current: scenario.hazardSeverity,
      step: 0.5,
      grid: [0, 0.5, 1, 1.5, 2, 2.5, 3],
    },
  ];
  if (hour != null)
    variables.push({
      key: "departHour",
      label: "Departure hour",
      current: hour,
      step: 2,
      grid: Array.from({ length: 9 }, (_, i) => (hour - 4 + i + 24) % 24),
    });
  const curves = variables.map(({ key, label, current, step, grid }) => {
    const clamp = (v: number) =>
      key === "departHour"
        ? (v + 24) % 24
        : Math.max(0, Math.min(grid.at(-1)!, Number(v.toFixed(3))));
    const targets = [clamp(current - step), clamp(current + step)];
    const xs =
      key === "departHour"
        ? grid
        : [...new Set([...grid, current, ...targets])].sort((a, b) => a - b);
    const points = xs.map((v) => score(key, v));
    return { key, label, points, targets, current };
  });
  const tornado = curves
    .flatMap((c) =>
      c.targets.flatMap((value, i) => {
        if (value === c.current) return [];
        const point = c.points.find((p) => p.value === value)!;
        return [{ ...point, label: c.label, dimension: c.key, direction: i === 0 ? "down" : "up" }];
      }),
    )
    .sort((a, b) => Math.abs(b.deltaPWin) - Math.abs(a.deltaPWin));
  return { curves, tornado };
}

export function computeExperimentationStatistics(
  rawRoutes: AvRoute[],
  profile: ProfileId,
  weights: RouteWeights,
  scenario: Scenario = DEFAULT_SCENARIO,
  departHour?: number,
  options: ExperimentOptions = {},
) {
  const viable = scoreCandidates(rawRoutes, profile, weights, scenario, departHour).filter(
    (r) => !r.excluded,
  );
  if (viable.length < 2) return null;
  const { trials, seed, spread, comparison } = experimentSettings(options, profile);
  const leader = viable[0]!,
    runner = viable[1]!;
  const [first, second] = options.pair ?? [];
  const left = viable.find((r) => r.id === first) ?? leader;
  const right =
    viable.find((r) => r.id === second && r !== left) ?? viable.find((r) => r !== left)!;
  const base = profile === "custom" ? weights : PROFILE_WEIGHTS[profile];
  const alt = PROFILE_WEIGHTS[comparison];
  const random = rng(seed);
  const leftIndex = viable.indexOf(left),
    rightIndex = viable.indexOf(right);
  const rows: Trial[] = [];
  for (let t = 0; t < trials; t++) {
    // Canonical key order keeps draws paired across profiles and saved JSON key order.
    const factors = { ...base };
    for (const key of WEIGHT_KEYS) factors[key] = 1 + spread * (2 * random() - 1);
    const w = drawWeights(base, factors),
      alternative = drawWeights(alt, factors);
    const scores = viable.map((r) => weightedScore(r.breakdown, w));
    rows.push({
      factors,
      weights: w,
      scores,
      winner: uniqueWinner(viable, scores),
      gap: scores[leftIndex]! - scores[rightIndex]!,
      alternativeGap:
        weightedScore(left.breakdown, alternative) - weightedScore(right.breakdown, alternative),
    });
  }
  const byRoute = viable.map((route, i) => {
    let winCount = 0,
      regret = 0;
    for (const row of rows) {
      if (row.winner === route.id) winCount++;
      regret += Math.max(...row.scores) - row.scores[i]!;
    }
    return {
      routeId: route.id,
      winCount,
      pWin: winCount / trials,
      interval: wilsonInterval(winCount, trials)!,
      meanRegret: regret / trials,
      features: route.breakdown,
    };
  });
  const winner = byRoute[0]!;
  const nullP = 1 / viable.length;
  const gaps = rows.map((r) => r.gap);
  const point = gaps.reduce((s, x) => s + x, 0) / trials;
  const gapInterval = { point, ...bootstrapMeanCI(gaps, hashString(seed + ":paired-bootstrap")) };
  const outcomes = pairedOutcomes(rows);
  const normalized = normalizeWeights(base);
  const contributions = WEIGHT_KEYS.map((key) => ({
    key,
    value: normalized[key] * (left.breakdown[key] - right.breakdown[key]),
  })).sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
  // Raw factors are independent. Regressing on all normalized weights plus an
  // intercept would make the columns linearly dependent by construction.
  const keys = WEIGHT_KEYS.filter((k) => base[k] > 0);
  const drivers = olsRegression(
    rows.map((r) => [1, ...keys.map((k) => r.factors[k] - 1)]),
    gaps,
    ["intercept", ...keys],
  );
  return {
    baselineWinnerId: leader.id,
    runnerUpId: runner.id,
    viableCount: viable.length,
    experimentation: {
      trials,
      seed,
      spread,
      profile,
      comparison,
      weights: base,
      alternativeWeights: alt,
      scenario,
      departHour: departHour ?? null,
    },
    probability: { byRoute, tiedTrials: rows.filter((r) => r.winner === null).length },
    confidenceIntervals: {
      winnerWinRate: { ...winner.interval, point: winner.pWin, level: 0.95 },
      suitabilityGap: gapInterval,
    },
    hypothesisTesting: {
      winnerVsEqualChance: {
        pValue: binomialUpper(winner.winCount, trials, nullP),
        nullP,
        wins: winner.winCount,
        trials,
      },
      gap: { signTestP: outcomes.signTestP },
    },
    pair: { left: left.id, right: right.id, contributions, ...outcomes },
    regression: drivers,
    sensitivityAnalysis: sensitivity(rawRoutes, scenario, departHour, leader.id, rows),
    rows,
  };
}
export type ExperimentationStatistics = NonNullable<
  ReturnType<typeof computeExperimentationStatistics>
>;
export type ExperimentationSummary = {
  winnerId: string;
  wins: number;
  trials: number;
  winRateCi: { lower: number; upper: number };
  left: string;
  right: string;
  gapCi: { point: number; lower: number | null; upper: number | null };
};
export function summarizeExperimentation(
  stats: ExperimentationStatistics | null,
): ExperimentationSummary | null {
  if (!stats) return null;
  const { lower, upper } = stats.confidenceIntervals.winnerWinRate;
  return {
    winnerId: stats.baselineWinnerId,
    wins: stats.hypothesisTesting.winnerVsEqualChance.wins,
    trials: stats.experimentation.trials,
    winRateCi: { lower, upper },
    left: stats.pair.left,
    right: stats.pair.right,
    gapCi: stats.confidenceIntervals.suitabilityGap,
  };
}
export function formatPValue(p: number) {
  if (!Number.isFinite(p)) return "n/a";
  return p < 0.001 ? "<0.001" : p.toFixed(3);
}

export function trialCsv(stats: ExperimentationStatistics) {
  const {
    experimentation: e,
    pair: { left, right },
    probability: { byRoute },
  } = stats;
  // Only identifiers generated by Roadmate and numeric trial inputs. No location
  // names, personal road reports, or free text are exported.
  const safe = (value: string) => value.replace(/[^a-zA-Z0-9_]/g, "_");
  const header = [
    "trial",
    "seed",
    "spread",
    "profile",
    "comparison",
    "left",
    "right",
    "winner",
    "gap_points",
    "comparison_gap_points",
    ...WEIGHT_KEYS.map((k) => "factor_" + k),
    ...byRoute.map((r) => "score_" + safe(r.routeId)),
  ];
  return (
    [
      header.join(","),
      ...stats.rows.map((r, i) =>
        [
          i + 1,
          e.seed,
          e.spread,
          safe(e.profile),
          safe(e.comparison),
          safe(left),
          safe(right),
          r.winner === null ? "tie" : safe(r.winner),
          r.gap * 100,
          r.alternativeGap * 100,
          ...WEIGHT_KEYS.map((k) => r.factors[k]),
          ...r.scores.map((v) => v * 100),
        ].join(","),
      ),
    ].join("\r\n") + "\r\n"
  );
}
