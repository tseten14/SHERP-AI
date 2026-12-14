import { useState } from "react";
import { ArrowLeftRight, Download, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  formatPValue,
  trialCsv,
  type ExperimentationStatistics as Stats,
  type ExperimentOptions,
  type Preset,
} from "@/lib/experimentation-statistics";
import { PROFILE_WEIGHTS, type AvRoute, type ProfileId, type WeightKey } from "@/lib/av";

const labels: Record<WeightKey, string> = {
  time: "Time",
  distance: "Distance",
  geometry: "Geometry",
  confidence: "Confidence",
  freshness: "Freshness",
  conditions: "Conditions",
  predictability: "Predictability",
};
const names: Record<ProfileId, string> = {
  balanced: "Balanced",
  conservative: "Conservative",
  "data-rich": "Data-rich",
  "low-complexity": "Low-complexity",
  custom: "Custom",
};
const percent = (x: number) => (x * 100).toFixed(1) + "%";
const signed = (x: number) =>
  (x > 0.00005 ? "+" : "") + (Math.abs(x) < 0.00005 ? 0 : x * 100).toFixed(2);
const test = (p: number) => (p < 0.001 ? "p < 0.001" : "p = " + formatPValue(p));
const interval = (ci: { lower: number; upper: number }) =>
  percent(ci.lower) + "–" + percent(ci.upper);
const presets = Object.keys(PROFILE_WEIGHTS) as Preset[];

function exportResults(stats: Stats, kind: "csv" | "json") {
  const { rows, ...summary } = stats;
  const content =
    kind === "csv"
      ? trialCsv(stats)
      : JSON.stringify(
          {
            format: "roadmate-route-choice-v1",
            ...summary,
            method:
              "Independent uniform multipliers in 1 ± spread, applied to both profiles and normalized. Scores and gaps in 0–1 units. Wilson and percentile bootstrap intervals at 95%.",
            scope:
              "Simulated priorities and quality on a fixed set of routes. No observed traffic or driver choices.",
            rows,
          },
          null,
          2,
        );
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([content], { type: kind === "csv" ? "text/csv" : "application/json" }),
  );
  a.download =
    "roadmate-" +
    stats.pair.left +
    "-" +
    stats.pair.right +
    "-" +
    stats.experimentation.seed +
    "." +
    kind;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function Choices({
  title,
  result,
  stats,
}: {
  title: string;
  result: Stats["pair"]["primary"];
  stats: Stats;
}) {
  const { left, right, ties } = result;
  const { trials } = stats.experimentation;
  return (
    <div className="choice-shares">
      <div>
        <strong>{title}</strong>
        <span>
          {Math.max(left, right)} / {trials} for{" "}
          {left === right ? "each" : left > right ? stats.pair.left : stats.pair.right}
          {ties > 0 && ` · ${ties} tied`}
        </span>
      </div>
      <div
        className="choice-bar"
        role="img"
        aria-label={`${title}, route ${stats.pair.left} wins ${left}, route ${stats.pair.right} wins ${right}, ${ties} tied`}
      >
        <span style={{ width: (100 * left) / trials + "%" }} />
        <span style={{ width: (100 * right) / trials + "%" }} />
      </div>
      <div>
        <b>
          Route {stats.pair.left} · {percent(left / trials)}
        </b>
        <b>
          {percent(right / trials)} · Route {stats.pair.right}
        </b>
      </div>
    </div>
  );
}

// Share a zero-centred scale across runs. A bar represents a count, not a fitted density.
function Distribution({ stats }: { stats: Stats }) {
  const {
    rows,
    pair,
    confidenceIntervals: { suitabilityGap: gap },
  } = stats;
  const extent = Math.max(1, Math.ceil(Math.max(...rows.map((r) => Math.abs(r.gap))) * 100));
  const bins = Array.from({ length: 25 }, () => 0);
  for (const row of rows) {
    const i = Math.round(12 + 12 * ((row.gap * 100) / extent));
    bins[i] = (bins[i] ?? 0) + 1;
  }
  const max = Math.max(...bins);
  const x = (v: number) => 175 + 156 * ((v * 100) / extent);
  return (
    <div className="choice-distribution">
      <div>
        <strong>Score difference</strong>
        <span>
          {pair.left} minus {pair.right} · {signed(gap.point)} pts
        </span>
      </div>
      <svg
        viewBox="0 0 350 121"
        role="img"
        aria-label={`Distribution of ${pair.left} minus ${pair.right} across ${rows.length} trials. Average ${signed(gap.point)} score points.`}
      >
        {[22, 52, 82].map((y) => (
          <path key={y} d={`M10 ${y}H340`} stroke="var(--border)" strokeDasharray="3 3" />
        ))}
        {bins.map(
          (n, i) =>
            n > 0 && (
              <rect
                key={i}
                x={14 + 13 * i}
                y={82 - (n / max) * 60}
                width={10}
                height={(n / max) * 60}
                rx={2}
                fill={
                  i === 12
                    ? "var(--muted-foreground)"
                    : i < 12
                      ? "var(--choice-right)"
                      : "var(--choice-left)"
                }
              >
                <title>
                  {(((i - 12) * extent) / 12).toFixed(1)} pts · {n} trials
                </title>
              </rect>
            ),
        )}
        <path d="M175 8V86" stroke="var(--muted-foreground)" strokeDasharray="3 3" />
        <path d={`M${x(gap.point)} 9V83`} stroke="currentColor" strokeWidth="1.5" />
        <circle cx={x(gap.point)} cy={9} r={3.5} fill="currentColor" />
        <g fill="currentColor" fontSize="12">
          <text x="10" y="102">
            −{extent} · favors {pair.right}
          </text>
          <text x="175" textAnchor="middle" y="102">
            0
          </text>
          <text x="340" textAnchor="end" y="102">
            favors {pair.left} · +{extent}
          </text>
        </g>
      </svg>
      {gap.lower !== null && gap.upper !== null && (
        <p>
          The mean gap has a 95% bootstrap interval of{" "}
          <b>
            {signed(gap.lower)} to {signed(gap.upper)} points
          </b>
          . Taller bars contain more trials. The dot marks the mean.
        </p>
      )}
    </div>
  );
}

function Evidence({ stats }: { stats: Stats }) {
  const { pair, experimentation: e } = stats;
  const changes = pair.toLeft + pair.toRight;
  return (
    <>
      <Distribution stats={stats} />
      <div className="choice-evidence">
        <strong>How often does the choice switch?</strong>
        {pair.matched > 0 ? (
          <p>
            {changes} of {pair.matched} decisive pairs switch when moving from {names[e.profile]} to{" "}
            {names[e.comparison]}. {pair.toRight} switch to {pair.right} and {pair.toLeft} to{" "}
            {pair.left}.
          </p>
        ) : (
          <p>No trials were decisive under both profiles.</p>
        )}
        {(pair.primary.interval || pair.comparison.interval) && (
          <div>
            <p>95% Wilson intervals for {pair.left}’s share of decisive trials</p>
            {([e.profile, e.comparison] as const).map((id, i) => {
              const ci = i === 0 ? pair.primary.interval : pair.comparison.interval;
              return (
                <div key={id} className="choice-line">
                  <span>{names[id]}</span>
                  <b>{ci ? interval(ci) : "All tied"}</b>
                </div>
              );
            })}
          </div>
        )}
        <details>
          <summary>Hypothesis tests and assumptions</summary>
          <p>
            A close call means the 95% Wilson interval includes 50% or every trial tied. The
            two-sided sign test checks whether either route is more likely to win under{" "}
            {names[e.profile]}.{" "}
            {pair.primary.interval
              ? test(pair.signTestP) + " after excluding ties."
              : "There are no decisive trials."}
          </p>
          <p>
            Exact McNemar test for equal switching rates in both directions.{" "}
            {changes
              ? test(pair.mcnemarP) + " using the discordant pairs."
              : "No switches to test."}{" "}
            Trials tied in either profile are omitted.
          </p>
          <p>
            We multiply each priority by an independent uniform draw from{" "}
            {(1 - e.spread).toFixed(2)} to {(1 + e.spread).toFixed(2)} and normalize. Each profile
            gets the same draws. We resample the paired score gaps 1,000 times for the mean
            interval.
          </p>
          <p>
            Intervals measure simulation error. More trials can narrow them even when a difference
            is small. Comparisons chosen after viewing results are exploratory.
          </p>
        </details>
      </div>
    </>
  );
}

function Drivers({ stats }: { stats: Stats }) {
  const { pair, regression } = stats;
  const max = Math.max(0.001, ...pair.contributions.map((c) => Math.abs(c.value)));
  const drivers = regression.names
    .slice(1)
    .map((key, i) => ({ key: key as WeightKey, value: regression.coefficients[i + 1] ?? 0 }))
    .sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
  return (
    <div className="choice-evidence">
      <strong>What separates the routes?</strong>
      <p>
        Each factor’s contribution to the original {pair.left} minus {pair.right} score. Positive
        points favor {pair.left}.
      </p>
      <ul className="choice-drivers">
        {pair.contributions.map((c) => (
          <li key={c.key}>
            <span>{labels[c.key]}</span>
            <div>
              <i
                style={{
                  width: (Math.abs(c.value) / max) * 50 + "%",
                  [c.value >= 0 ? "left" : "right"]: "50%",
                  background: c.value >= 0 ? "var(--choice-left)" : "var(--choice-right)",
                }}
              />
            </div>
            <b>{signed(c.value)}</b>
          </li>
        ))}
      </ul>
      <details>
        <summary>Regression on trial weights</summary>
        {regression.singular || regression.r2 === null ? (
          <p>There is too little variation to estimate weight effects.</p>
        ) : (
          <>
            <p>
              Estimated change in the gap for a 10% increase in each original weight, holding other
              multipliers fixed. The linear fit uses the independent multipliers before
              normalization. R² = {regression.r2.toFixed(3)}.
            </p>
            {drivers.map((d) => (
              <div className="choice-line" key={d.key}>
                <span>{labels[d.key]}</span>
                <b>{signed(d.value * 0.1)} pts</b>
              </div>
            ))}
          </>
        )}
      </details>
    </div>
  );
}

function Field({ stats, onSelect }: { stats: Stats; onSelect: (id: string) => void }) {
  const { probability, experimentation: e } = stats;
  const benchmark = stats.hypothesisTesting.winnerVsEqualChance;
  return (
    <div className="choice-evidence">
      <strong>All {stats.viableCount} eligible routes</strong>
      <p>
        Overall wins count only sole first places. Average loss is the number of points left on the
        table by always taking that route. {probability.tiedTrials} trials tied for first.
      </p>
      <table aria-label="All-route simulation results">
        <thead>
          <tr>
            <th>Route</th>
            <th>Wins</th>
            <th>95% Wilson</th>
            <th>Avg loss</th>
          </tr>
        </thead>
        <tbody>
          {probability.byRoute.map((r) => (
            <tr key={r.routeId}>
              <th>
                <button type="button" onClick={() => onSelect(r.routeId)}>
                  Route {r.routeId}
                </button>
              </th>
              <td>{percent(r.pWin)}</td>
              <td>{interval(r.interval)}</td>
              <td>{(r.meanRegret * 100).toFixed(2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        The original {names[e.profile]} profile selects {stats.baselineWinnerId}. Pairwise shares
        consider just the two routes selected above.
      </p>
      {probability.tiedTrials === 0 && (
        <details>
          <summary>Equal chance benchmark</summary>
          <p>
            If each route were equally likely to win ({percent(benchmark.nullP)}), how unusual would{" "}
            {benchmark.wins} or more wins for {stats.baselineWinnerId} be in {benchmark.trials}{" "}
            trials? The one-sided exact binomial test gives {test(benchmark.pValue)}. This benchmark
            assumes equal shares within the simulation.
          </p>
        </details>
      )}
    </div>
  );
}

type Props = {
  stats: Stats;
  routes: AvRoute[];
  options: ExperimentOptions;
  setOptions: (options: ExperimentOptions) => void;
  onSelect: (id: string) => void;
  onInspect: (id: string) => void;
  chooseProfile: (value: ProfileId) => void;
};

export default function ExperimentCharts({
  stats,
  routes,
  options,
  setOptions,
  onSelect,
  onInspect,
  chooseProfile,
}: Props) {
  const [view, setView] = useState("Evidence");
  const { pair, experimentation: e } = stats;
  const { left, right } = pair;
  const a = routes.find((r) => r.id === left)!,
    b = routes.find((r) => r.id === right)!;
  const update = (data: ExperimentOptions) => setOptions({ ...options, ...data });
  const eta = (r: AvRoute) => r.modeledEtaMin ?? r.etaMin;
  const difference = eta(a) - eta(b);
  const primary = pair.primary.left - pair.primary.right;
  const alternative = pair.comparison.left - pair.comparison.right;
  const lead = primary > 0 ? left : right;
  const uncertain = (ci: Stats["pair"]["primary"]["interval"]) =>
    !ci || (ci.lower <= 0.5 && ci.upper >= 0.5);
  const swap = () => update({ pair: [right, left] });
  return (
    <section className="choice-lab" aria-label="Route choice experiment">
      {options.pair && (options.pair[0] !== left || options.pair[1] !== right) && (
        <p role="status">
          The scenario excludes a selected route. Showing eligible routes {left} and {right}. Reset
          the scenario to restore the original pair.
        </p>
      )}
      <div className="choice-selects">
        {[a, b].map((route, i) => (
          <div key={i}>
            <label>
              <span>{i === 0 ? "First route" : "Second route"}</span>
              <select
                value={route.id}
                onChange={(ev) => {
                  const value = ev.target.value;
                  if (value === (i === 0 ? right : left)) swap();
                  else update({ pair: i === 0 ? [value, right] : [left, value] });
                  onSelect(value);
                }}
              >
                {routes
                  .filter((r) => !r.excluded)
                  .map((r) => (
                    <option value={r.id} key={r.id}>
                      Route {r.id}
                    </option>
                  ))}
              </select>
            </label>
            <button
              type="button"
              onClick={() => onInspect(route.id)}
              aria-label={"Inspect route " + route.id + " on map"}
            >
              {eta(route).toFixed(1)} min · {route.distanceKm.toFixed(1)} km
            </button>
          </div>
        ))}
        <button
          className="choice-swap"
          type="button"
          onClick={swap}
          aria-label="Swap compared routes"
        >
          <ArrowLeftRight size={16} />
        </button>
      </div>
      <div className="choice-design">
        <label>
          Current profile
          <select
            value={e.profile}
            onChange={(ev) => {
              update({
                pair: [left, right],
                comparison:
                  ev.target.value === e.comparison && e.profile !== "custom"
                    ? e.profile
                    : e.comparison,
              });
              chooseProfile(ev.target.value as ProfileId);
            }}
          >
            {[...presets, ...(e.profile === "custom" ? ["custom" as const] : [])].map((id) => (
              <option key={id} value={id}>
                {names[id]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Compare with
          <select
            value={e.comparison}
            onChange={(ev) => update({ comparison: ev.target.value as Preset })}
          >
            {presets
              .filter((id) => id !== e.profile)
              .map((id) => (
                <option key={id} value={id}>
                  {names[id]}
                </option>
              ))}
          </select>
        </label>
      </div>
      <div className="choice-design choice-params">
        <label>
          Trials
          <select value={e.trials} onChange={(ev) => update({ trials: Number(ev.target.value) })}>
            {[200, 500, 1000, 2000].map((n) => (
              <option value={n} key={n}>
                {n.toLocaleString("en-US")}
              </option>
            ))}
          </select>
        </label>
        <label>
          Variation
          <select value={e.spread} onChange={(ev) => update({ spread: Number(ev.target.value) })}>
            {[0.1, 0.3, 0.5, 0.7].map((n) => (
              <option value={n} key={n}>
                ±{Math.round(n * 100)}%
              </option>
            ))}
          </select>
        </label>
        <label>
          Seed
          <select value={e.seed} onChange={(ev) => update({ seed: Number(ev.target.value) })}>
            {[426, 507, 618, 2026, 7919].map((n) => (
              <option value={n} key={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="choice-results">
        <div role="status" className="choice-finding">
          <h2>
            {uncertain(pair.primary.interval)
              ? `${names[e.profile]} is too close to call`
              : uncertain(pair.comparison.interval)
                ? `${names[e.comparison]} is too close to call`
                : primary * alternative < 0
                  ? "The profile changes the favorite"
                  : `Route ${lead} leads under both profiles`}
          </h2>
          <p>
            {primary !== 0 &&
              `${names[e.profile]} picks ${lead} in ${Math.max(pair.primary.left, pair.primary.right)} of ${e.trials} paired trials. `}
            {Math.abs(difference) < 0.05
              ? "The routes have similar travel times."
              : `Route ${difference < 0 ? left : right} is ${Math.abs(difference).toFixed(1)} min faster by ${e.departHour === null ? "OSRM estimate" : "modeled ETA"}.`}
          </p>
        </div>
        <Choices title={names[e.profile]} result={pair.primary} stats={stats} />
        <Choices title={names[e.comparison]} result={pair.comparison} stats={stats} />
        <p>
          Both profiles get the same random weight changes. These shares describe simulated choices.
        </p>
      </div>
      <div role="group" aria-label="Experiment analysis" className="choice-tabs">
        {["Evidence", "Drivers", "All routes"].map((key) => (
          <button key={key} type="button" aria-pressed={key === view} onClick={() => setView(key)}>
            {key}
          </button>
        ))}
      </div>
      {view === "Evidence" ? (
        <Evidence stats={stats} />
      ) : view === "Drivers" ? (
        <Drivers stats={stats} />
      ) : (
        <Field stats={stats} onSelect={onInspect} />
      )}
      <div className="choice-exports">
        <Button size="sm" variant="outline" onClick={() => exportResults(stats, "csv")}>
          <Download />
          Trials CSV
        </Button>
        <Button size="sm" variant="outline" onClick={() => exportResults(stats, "json")}>
          Report JSON
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => setOptions({ pair: [left, right], comparison: e.comparison })}
        >
          <RotateCcw />
          Reset trials
        </Button>
      </div>
    </section>
  );
}
export function ScenarioSensitivityPanel({ stats }: { stats: Stats }) {
  const { curves } = stats.sensitivityAnalysis;
  const [key, setKey] = useState("minConfidence");
  const curve = curves.find((c) => c.key === key) ?? curves[0]!;
  function label(value: number) {
    switch (curve.key) {
      case "minConfidence":
        return Math.round(value * 100) + "%";
      case "freshnessPenaltyHrs":
        return value + " h";
      case "hazardSeverity":
        return value + "×";
      case "departHour":
        return String(value).padStart(2, "0") + ":00";
    }
  }
  return (
    <section className="choice-lab scenario-sensitivity" aria-label="Scenario sensitivity">
      <div className="choice-evidence">
        <strong>Does {stats.baselineWinnerId} keep first place?</strong>
        <p>
          Share of {stats.experimentation.trials} simulated trials won by {stats.baselineWinnerId}{" "}
          when only this setting changes. The current value is highlighted.
        </p>
        <label>
          Scenario variable
          <select value={curve.key} onChange={(ev) => setKey(ev.target.value)}>
            {curves.map((c) => (
              <option value={c.key} key={c.key}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        {curve.points.map((pt) => (
          <div key={pt.value} className="choice-sweep" data-active={pt.value === curve.current}>
            <span>{label(pt.value)}</span>
            <span>
              <i style={{ width: percent(pt.pWin) }} />
            </span>
            <span>{!pt.viable ? "No routes" : !pt.eligible ? "Excluded" : percent(pt.pWin)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
