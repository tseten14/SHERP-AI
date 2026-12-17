/** A few shared evidence sources, rather than one repeated source card per pledge. */
import { useState } from "react";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { useEmissionsData } from "@/context/EmissionsDataContext";
import { useUnData } from "@/hooks/use-un-data";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { latestNonNullPoint } from "@/lib/emissions-integration";
import { UNFCCC_UGANDA_NDC_PDF } from "@/lib/dashboard-ai-facts";

const UNDATA_DOCS = "https://projects.officialstatistics.org/undata2/undatacommons-mcp/what-the-server-does/";

export function DashboardEvidence() {
  const emissions = useEmissionsData();
  const unData = useUnData();
  const [activeSource, setActiveSource] = useState<string | null>(null);
  const traceYear = latestNonNullPoint(emissions.economyWideTimeseries)?.year;
  const unYears = unData.data?.series.flatMap((series) => series.timeseries.map((point) => point.year)) ?? [];
  const reportYears = ["t3", "t8", "t9"].flatMap((id) => emissions.indicatorTargets?.[id]?.timeseries.map((point) => point.year) ?? []);
  const cards = [
    { title: "Emissions estimates", source: "Climate TRACE", method: "Satellite + models", year: traceYear ?? "—", status: emissions.summaryIsLoading ? "Connecting…" : emissions.isApiReachable ? "Connected" : "Unavailable" },
    { title: "UN statistics", source: "UNData Commons", method: "Reported", year: unYears.length ? Math.max(...unYears) : "—", status: unData.isPending ? "Connecting…" : unData.data?.status === "connected" ? "Connected" : unData.data?.status === "degraded" ? "Partial connection" : "Unavailable" },
    { title: "National reports", source: "Demo data", method: "Illustrative", year: reportYears.length ? Math.max(...reportYears) : "—", status: "Dummy data · not official" },
    { title: "NDC targets", source: "UNFCCC", method: "Official pledge", year: 2022, status: "Source document" },
  ];
  return <>
    <div className="space-y-5" aria-label="Shared evidence sources">
      {cards.map((card) => <button key={card.title} type="button" onClick={() => setActiveSource(card.source)} aria-label={`View source: ${card.title}`} className="flex min-h-[132px] w-full flex-col justify-center border border-border bg-card px-5 py-5 text-left transition-colors hover:border-foreground/30">
        <span className="font-display text-xl font-medium">{card.title}</span>
        <span className="mt-3 flex flex-wrap gap-2 text-xs text-slate-700 dark:text-slate-200">
          {[card.source, card.method, card.year].map((tag, index) => <span key={index} className="rounded-full bg-cyan-900/5 px-3 py-1 dark:bg-cyan-300/10">{tag}</span>)}
        </span>
        {card.source === "Climate TRACE" && traceYear && <span className="mt-4 block w-full">
          <span className="mb-2 block text-xs text-muted-foreground">Emissions trend</span>
          <span className="block h-24 w-full" role="img" aria-label={`Climate TRACE emissions trend through ${traceYear}`}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={emissions.economyWideTimeseries} margin={{ top: 6, bottom: 4, left: 2, right: 2 }}>
                <XAxis dataKey="year" hide />
                <Tooltip labelFormatter={(year) => `Year ${year}`} formatter={(value: number) => [`${value.toLocaleString(undefined, { maximumFractionDigits: 1 })} million tonnes`, "Emissions"]} contentStyle={{ background: "hsl(var(--card))", borderColor: "hsl(var(--border))", borderRadius: 8, fontSize: 12 }} />
                <Bar dataKey="value" fill="hsl(var(--primary))" radius={[2, 2, 0, 0]} maxBarSize={12} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </span>
          <span className="mt-1 flex justify-between text-xs text-muted-foreground"><span>{emissions.economyWideTimeseries[0]?.year}</span><span>{traceYear}</span></span>
        </span>}
        <span className="mt-2 text-xs text-muted-foreground">{card.status}</span>
      </button>)}
    </div>
    <Dialog open={activeSource != null} onOpenChange={(open) => !open && setActiveSource(null)}>
      <DialogContent className="max-h-[85dvh] max-w-xl overflow-y-auto">
        <DialogHeader><DialogTitle>{cards.find((card) => card.source === activeSource)?.title ?? "Data sources"}</DialogTitle><DialogDescription>{activeSource === "Demo data" ? "Demo data · not official results" : activeSource === "UNFCCC" ? "Uganda’s official 2030 pledge" : "Uganda · latest available observations"}</DialogDescription></DialogHeader>
        <div className="space-y-5">
          {activeSource === "Climate TRACE" && <SourceTrend title="Emissions over time" points={emissions.economyWideTimeseries} unit="million tonnes" source="Climate TRACE" href="https://climatetrace.org/inventory" />}
          {activeSource === "UNData Commons" && <>
            {unData.data?.series.map((series) => <SourceTrend key={series.variableId} title={series.targetId === "t2" ? "Forest cover" : "Electricity access"} points={series.timeseries} unit="%" source="UN SDG Global Database" href={series.sourceUrl} />)}
            {!unData.data?.series.length && <p className="text-sm text-muted-foreground">{unData.isPending ? "Loading UN observations…" : "UN connection unavailable. Reported observations are retained."}</p>}
            <a className="text-xs text-primary underline" href={UNDATA_DOCS} target="_blank" rel="noreferrer">UNData Commons connection</a>
          </>}
          {activeSource === "Demo data" && ["t1", "t3", "t8", "t9"].map((id) => {
            const entry = emissions.indicatorTargets?.[id];
            return entry ? <SourceTrend key={id} title={{ t1: "Land-sector emissions", t3: "Power generation", t8: "Climate-smart farming", t9: "Wetland cover" }[id] ?? id} points={entry.timeseries} unit={entry.meta.unit === "MtCO₂e" ? "million tonnes" : entry.meta.unit} source={entry.meta.isDemo ? "Demo national report" : entry.meta.dataProviders.join(" · ")} /> : null;
          })}
          {activeSource === "UNFCCC" && <>
            <SourceTrend title="2030 emissions limits" points={[
              { year: "National", value: 112.1 }, { year: "Land", value: 91.8 }, { year: "Energy", value: 10.1 }, { year: "Transport", value: 6.8 }, { year: "Waste", value: 2.09 }, { year: "Industry", value: 0.86 },
            ]} unit="million tonnes" source="Uganda Updated NDC · 2022" href={UNFCCC_UGANDA_NDC_PDF} />
            <p className="text-xs text-muted-foreground">Target limits, not measured emissions. Sector definitions differ.</p>
          </>}
        </div>
      </DialogContent>
    </Dialog>
  </>;
}

function SourceTrend({ title, points, unit, source, href }: {
  title: string; points: { year: number | string; value: number | null }[]; unit: string; source: string; href?: string;
}) {
  return <section>
    <h3 className="text-sm font-semibold">{title}</h3>
    {points.some((point) => point.value != null) ? <div className="mt-3 h-40 w-full" role="img" aria-label={`${title} graph`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={points} margin={{ top: 8, right: 12, bottom: 0, left: 12 }}>
          <XAxis dataKey="year" axisLine={false} tickLine={false} minTickGap={24} tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} />
          <Tooltip formatter={(value: number) => [`${value.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${unit}`, title]} contentStyle={{ background: "hsl(var(--card))", borderColor: "hsl(var(--border))", borderRadius: 8 }} />
          <Bar dataKey="value" fill="hsl(var(--primary))" radius={[3, 3, 0, 0]} maxBarSize={32} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div> : <p className="py-6 text-sm text-muted-foreground">Loading observations…</p>}
    <p className="mt-2 text-xs text-muted-foreground">{href ? <a className="text-primary underline" href={href} target="_blank" rel="noreferrer">{source}</a> : source} · {unit}</p>
  </section>;
}
