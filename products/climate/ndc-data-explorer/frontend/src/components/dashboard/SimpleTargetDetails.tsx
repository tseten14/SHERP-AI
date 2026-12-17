/** One trend and two figures; the technical source material stays collapsed. */
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useEmissionsData } from "@/context/EmissionsDataContext";
import { type NDCTarget } from "@/data/uganda-ndc-data";
import { isIndicatorPanelTarget } from "@/lib/emissions-integration";
import { dashboardTargetData } from "@/lib/dashboard-target-data";
import { displayTargetValue } from "@/lib/target-display";

export function SimpleTargetDetails({ target }: { target: NDCTarget }) {
  const emissions = useEmissionsData();
  const { observed, latest, meta, isDemo } = dashboardTargetData(target, emissions);
  const indicator = isIndicatorPanelTarget(target);
  const source = meta?.dataProviders.join(" · ") ?? (indicator ? "National reports" : "Climate TRACE");
  const sourceUrl = meta?.sourceUrl ?? (!indicator && !isDemo ? "https://climatetrace.org/inventory" : null);
  const loading = indicator ? emissions.indicatorPanelLoading : emissions.summaryIsLoading;
  const unitNote = target.unit === "MtCO₂e" ? "Million tonnes of greenhouse gases (CO₂e)" : target.unit.startsWith("%") ? target.unit.replace("%", "Share of").trim() : target.unit;
  return (
    <div className="space-y-5 p-5 sm:p-6">
      {isDemo && <p className="rounded-lg border border-amber-600/30 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">Demo national report · illustrative data, not official results.</p>}
      <div className="grid grid-cols-2 gap-4">
        <div className="rounded-xl bg-muted/40 p-4">
          <p className="text-sm text-muted-foreground">{isDemo ? "Demo figure" : indicator ? "Latest reported" : "Latest estimate"}{latest ? ` · ${latest.year}` : ""}</p>
          <p className="mt-2 text-xl font-bold tabular-nums" data-latest-value>{latest ? displayTargetValue(target, latest.value) : loading ? "Loading…" : "Data unavailable"}</p>
        </div>
        <div className="rounded-xl bg-muted/40 p-4">
          <p className="text-sm text-muted-foreground">{target.targetYear} {indicator ? "goal" : "limit"}</p>
          <p className="mt-2 text-xl font-bold tabular-nums">{displayTargetValue(target, target.targetValue)}</p>
        </div>
      </div>
      {!indicator && !isDemo && emissions.isDistrictView && <p className="text-sm text-muted-foreground">Local estimate for {emissions.districtName}. The goal applies to all of Uganda.</p>}
      <div>
        <h3 className="font-semibold">{indicator ? "Change over time" : "Emissions over time"}</h3>
        <p className="mt-1 text-xs text-muted-foreground">{unitNote}{indicator && emissions.isDistrictView ? " · national data" : ""}</p>
        {latest && observed ? <div className="mt-4 h-48 w-full" role="img" aria-label={`Annual trend. Latest ${latest.year}: ${displayTargetValue(target, latest.value)}.`}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={observed.historicalData} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
              <XAxis dataKey="year" axisLine={false} tickLine={false} minTickGap={24} tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }} />
              <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }} />
              <Tooltip cursor={false} formatter={(value: number) => [displayTargetValue(target, value), indicator ? "Reported" : "Estimate"]} contentStyle={{ background: "hsl(var(--card))", borderColor: "hsl(var(--border))", borderRadius: 8 }} />
              <Bar dataKey="value" fill="hsl(var(--primary))" radius={[3, 3, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div> : <p className="py-8 text-sm text-muted-foreground">{loading ? "Loading the trend…" : "No data reported for this period"}</p>}
      </div>
      <p className="text-sm text-muted-foreground">Source: {sourceUrl ? <a className="text-primary underline underline-offset-2" href={sourceUrl} target="_blank" rel="noreferrer">{source}</a> : source}</p>
      <details className="border-t border-border pt-4 text-sm">
        <summary className="w-fit cursor-pointer font-medium">Sources and details</summary>
        <div className="mt-3 space-y-3 leading-relaxed text-muted-foreground">
          <p>{target.targetText}</p>
          <p>{meta?.note ?? "Climate TRACE provides satellite and model-based emissions estimates. Its coverage can differ from Uganda’s official inventory."}</p>
          {latest && <p>Latest: {latest.value.toLocaleString(undefined, { maximumFractionDigits: 2 })} {target.unit} ({latest.year}).</p>}
          <p>Target source: Uganda’s Updated NDC, 2022.</p>
          {meta?.variableId && <p>UNData series: {meta.variableId}</p>}
        </div>
      </details>
    </div>
  );
}
