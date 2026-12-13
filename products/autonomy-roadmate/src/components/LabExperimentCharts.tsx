import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, XAxis, YAxis } from "recharts";

import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import type { ExperimentationStatistics } from "@/lib/experimentation-statistics";
import { formatPValue } from "@/lib/experimentation-statistics";
import type { Scenario, WeightKey } from "@/lib/av";

const WEIGHT_LABELS: Record<WeightKey, string> = {
  time: "Travel time",
  distance: "Distance",
  geometry: "Simple geometry",
  confidence: "Data confidence",
  freshness: "Freshness",
  conditions: "Conditions",
  predictability: "Predictability",
};

const percent = (value: number) => `${Math.round(value * 100)}%`;

export function ExperimentationSummaryCard({ stats }: { stats: ExperimentationStatistics }) {
  const { wins, trials } = stats.hypothesisTesting.winnerVsEqualChance;
  const ci = stats.confidenceIntervals.winnerWinRate;
  const gap = stats.confidenceIntervals.suitabilityGap;
  const p = stats.hypothesisTesting.winnerVsEqualChance.pValue;
  const runner = stats.runnerUpId;
  return (
    <div className="robust-card stat-summary">
      <span>
        Route {stats.baselineWinnerId} wins in{" "}
        <strong>
          {wins}/{trials}
        </strong>{" "}
        weight-jitter trials
      </span>
      <p className="stat-line">
        95% CI [{percent(ci.lower)}, {percent(ci.upper)}]; p={formatPValue(p)} vs equal chance
        across {stats.viableCount} routes
      </p>
      {runner && (
        <p className="stat-line">
          Suitability gap vs {runner}: {gap.point.toFixed(3)}
          {gap.lower != null && gap.upper != null
            ? ` (95% bootstrap CI [${gap.lower.toFixed(3)}, ${gap.upper.toFixed(3)}])`
            : ""}
        </p>
      )}
    </div>
  );
}

export function WinRateChart({ stats }: { stats: ExperimentationStatistics }) {
  const data = stats.probability.byRoute.map((row) => {
    const isWinner = row.routeId === stats.baselineWinnerId;
    const ci =
      isWinner && stats.confidenceIntervals.winnerWinRate
        ? stats.confidenceIntervals.winnerWinRate
        : null;
    return {
      id: row.routeId,
      rate: row.pWin,
      low: ci?.lower ?? row.pWin,
      high: ci?.upper ?? row.pWin,
    };
  });
  return (
    <ChartContainer
      config={{ rate: { label: "Win rate", color: "hsl(var(--primary))" } }}
      className="stat-chart"
    >
      <BarChart data={data} layout="vertical" margin={{ left: 4, right: 8, top: 4, bottom: 4 }}>
        <CartesianGrid horizontal={false} strokeDasharray="3 3" />
        <XAxis type="number" domain={[0, 1]} tickFormatter={(v) => `${Math.round(v * 100)}%`} />
        <YAxis type="category" dataKey="id" width={28} tickLine={false} axisLine={false} />
        <ChartTooltip
          content={
            <ChartTooltipContent
              formatter={(value, _name, item) => {
                const row = item?.payload as (typeof data)[number];
                return row?.id === stats.baselineWinnerId
                  ? `${percent(Number(value))} (Wilson ${percent(row.low)}–${percent(row.high)})`
                  : percent(Number(value));
              }}
            />
          }
        />
        <Bar dataKey="rate" radius={4}>
          {data.map((entry) => (
            <Cell
              key={entry.id}
              fill={
                entry.id === stats.baselineWinnerId
                  ? "hsl(var(--primary))"
                  : "hsl(var(--muted-foreground) / 0.35)"
              }
            />
          ))}
        </Bar>
      </BarChart>
    </ChartContainer>
  );
}

export function RegressionCoefficientsChart({ stats }: { stats: ExperimentationStatistics }) {
  const data = stats.confidenceIntervals.regressionCoefficients
    .filter((row) => row.name !== "intercept")
    .map((row) => ({
      key: WEIGHT_LABELS[row.name as WeightKey] ?? row.name,
      value: row.estimate,
    }));
  if (!data.length) return null;
  return (
    <ChartContainer
      config={{ value: { label: "Coefficient", color: "hsl(var(--foreground))" } }}
      className="stat-chart stat-chart--tall"
    >
      <BarChart data={data} margin={{ left: 0, right: 8, top: 4, bottom: 48 }}>
        <CartesianGrid vertical={false} strokeDasharray="3 3" />
        <XAxis
          dataKey="key"
          tickLine={false}
          axisLine={false}
          interval={0}
          angle={-32}
          textAnchor="end"
          height={56}
          tick={{ fontSize: 10 }}
        />
        <YAxis tickLine={false} axisLine={false} width={36} />
        <ChartTooltip content={<ChartTooltipContent />} />
        <Bar dataKey="value" fill="var(--color-value)" radius={4} />
      </BarChart>
    </ChartContainer>
  );
}

export function SensitivityDriversList({ stats }: { stats: ExperimentationStatistics }) {
  const top = stats.sensitivityAnalysis.tornado.slice(0, 3);
  if (!top.length) return null;
  return (
    <ul className="sensitivity-list">
      {top.map((item) => (
        <li key={`${item.dimension}-${item.direction}`}>
          <span>
            {item.label} {item.direction === "up" ? "↑" : "↓"}
          </span>
          <strong>
            {item.deltaPWin >= 0 ? "+" : ""}
            {percent(item.deltaPWin)}
          </strong>
          {item.winnerFlip && <small>winner may flip</small>}
        </li>
      ))}
    </ul>
  );
}

export function ScenarioSensitivityPanel({
  stats,
  scenario,
  departHour,
}: {
  stats: ExperimentationStatistics;
  scenario: Scenario;
  departHour: number | null;
}) {
  const tornado = stats.sensitivityAnalysis.tornado;
  const byDim = (dimension: string) =>
    tornado
      .filter((item) => item.dimension === dimension)
      .sort((a, b) => b.deltaPWin - a.deltaPWin)[0];

  const items = [
    byDim("minConfidence"),
    byDim("freshnessPenaltyHrs"),
    byDim("hazardSeverity"),
    departHour != null ? byDim("departHour") : undefined,
  ].filter(Boolean);

  let activeKey: keyof typeof stats.sensitivityAnalysis.curves = "minConfidence";
  if (departHour != null) {
    const max = Math.max(...items.map((item) => Math.abs(item?.deltaPWin ?? 0)));
    const depart = byDim("departHour");
    if (depart && Math.abs(depart.deltaPWin) === max) activeKey = "departHour";
  }

  const curve = stats.sensitivityAnalysis.curves[activeKey] ?? [];
  const chartData = curve.map((point) => ({
    x:
      activeKey === "minConfidence"
        ? `${Math.round(point.value * 100)}%`
        : activeKey === "departHour"
          ? `${String(Math.round(point.value)).padStart(2, "0")}:00`
          : String(Math.round(point.value * 10) / 10),
    pWin: point.pWin,
    value: point.value,
  }));

  return (
    <div className="scenario-sensitivity">
      <div className="section-label">
        <span>Sensitivity</span>
        <small>trial replay</small>
      </div>
      <ul className="sensitivity-list">
        {items.map((item) =>
          item ? (
            <li key={`${item.dimension}-${item.direction}`}>
              <span>
                {item.label} {item.direction === "up" ? "↑" : "↓"}
              </span>
              <strong>
                {item.deltaPWin >= 0 ? "+" : ""}
                {percent(item.deltaPWin)} win rate
              </strong>
              {item.winnerFlip && <small>may switch winner</small>}
            </li>
          ) : null,
        )}
      </ul>
      {chartData.length > 1 && (
        <ChartContainer
          config={{ pWin: { label: "P(win)", color: "hsl(var(--primary))" } }}
          className="stat-chart stat-chart--spark"
        >
          <LineChart data={chartData} margin={{ left: 0, right: 8, top: 8, bottom: 0 }}>
            <XAxis dataKey="x" tickLine={false} axisLine={false} tick={{ fontSize: 10 }} />
            <YAxis
              domain={[0, 1]}
              tickFormatter={(v) => `${Math.round(v * 100)}%`}
              width={36}
              tickLine={false}
              axisLine={false}
            />
            <ChartTooltip content={<ChartTooltipContent />} />
            <Line
              type="monotone"
              dataKey="pWin"
              stroke="var(--color-pWin)"
              strokeWidth={2}
              dot={false}
            />
          </LineChart>
        </ChartContainer>
      )}
    </div>
  );
}

export default function ExperimentCharts({ stats }: { stats: ExperimentationStatistics }) {
  return (
    <>
      <div className="section-label">
        <span>Experimentation</span>
        <small>{stats.experimentation.trials} trials · α=0.05</small>
      </div>
      <ExperimentationSummaryCard stats={stats} />
      <div className="section-label">
        <span>Win probability</span>
        <small>Wilson 95% CI on leader</small>
      </div>
      <WinRateChart stats={stats} />
      <div className="section-label">
        <span>Weight regression</span>
        <small>R²={stats.regression.weightDrivers.r2?.toFixed(2) ?? "n/a"}</small>
      </div>
      <RegressionCoefficientsChart stats={stats} />
      <div className="section-label">
        <span>Sensitivity drivers</span>
      </div>
      <SensitivityDriversList stats={stats} />
    </>
  );
}
