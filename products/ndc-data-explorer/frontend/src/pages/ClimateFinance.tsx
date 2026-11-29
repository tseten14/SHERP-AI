/** Finance reference records, a plain readiness checklist, and user-authored proposals. */
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ndcTargets, sectorDefinitions, type SectorId } from "@/data/uganda-ndc-data";
import { currentClimateFinance } from "@/data/uganda-climate-finance";
import { getActivityBundle, listAllActivities, type StoredActivity } from "@/lib/activities-store";
import { fundingChecklist, fundingRecordForPromise } from "@/lib/funding-checklist";
import { targetTitle } from "@/lib/target-display";
import { FundingProposalDialog, type ProposalContext } from "@/components/finance/FundingProposalDialog";
import { McfDocumentsPanel } from "@/components/McfDocumentsPanel";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";

const usd = (value: number) => new Intl.NumberFormat("en-US", {
  style: "currency", currency: "USD", maximumFractionDigits: 0,
}).format(value);

export default function ClimateFinance() {
  const [searchParams] = useSearchParams();
  const sector = sectorDefinitions.find((item) => item.id === searchParams.get("sector"));
  const sectorId = sector?.id as SectorId | undefined;
  const intervention = searchParams.get("intervention") || undefined;
  const [budget, setBudget] = useState("");
  const [proposalOpen, setProposalOpen] = useState(false);
  const [projects, setProjects] = useState<StoredActivity[]>([]);
  const [projectId, setProjectId] = useState("");
  useEffect(() => {
    const saved = listAllActivities();
    setProjects(saved);
    setProjectId((current) => current || saved.find((item) => item.kind === "field")?.id || saved[0]?.id || "");
  }, []);
  const bundle = projectId ? getActivityBundle(projectId) : null;
  const checklist = bundle?.activity ? fundingChecklist(bundle.activity, bundle.links, bundle.evidence) : [];
  const budgetUSD = Number(budget);
  const hasBudget = budget.trim() !== "" && Number.isFinite(budgetUSD) && budgetUSD > 0;
  const proposalContext: ProposalContext = {
    projectName: searchParams.get("objective") || intervention || `${sector?.name ?? "Uganda"} climate project`,
    sectorLabel: sector?.name ?? "Not selected",
    interventionLabel: intervention,
    estimatedNeedUSD: hasBudget ? budgetUSD : undefined,
  };

  return (
    <ScrollArea className="h-full">
      <div className="p-4 space-y-6 max-w-5xl">
          <h1 className="font-display text-3xl font-medium tracking-tight">Climate Finance</h1>
        <section className="space-y-3" aria-labelledby="finance-reference-heading">
          <h2 id="finance-reference-heading" className="font-semibold">Published project commitments</h2>
          <p className="text-muted-foreground">
            These selected records were checked against funder sources on 28 September 2026.
            They are a partial reference list, not Uganda’s total climate finance or money already spent.
            Status and disbursements can change; open the source for the latest information.
          </p>
          <div className="grid gap-3 md:grid-cols-2">
            {currentClimateFinance.map((record) => (
              <Card key={record.id}><CardContent className="p-4 space-y-2">
                <h3 className="font-semibold">{record.programme}</h3>
                <p>{record.funder}</p>
                <p className="font-semibold">{usd(record.amountUSD)} committed</p>
                <p className="text-muted-foreground">{record.amountDescription}</p>
                <p>Approved: <time dateTime={record.approvedOn}>{record.approvedOn}</time></p>
                <a href={record.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-primary underline">
                  Source: {record.sourceLabel}
                </a>
              </CardContent></Card>
            ))}
          </div>
        </section>

        <section className="space-y-3" aria-labelledby="ready-for-funding-heading">
          <h2 id="ready-for-funding-heading" className="font-display text-2xl font-medium">Ready for funding?</h2>
          <p className="text-muted-foreground">This list only shows what is filled in. A funder still has to decide.</p>
          {projects.length === 0 && <p>No project has been reported yet. <Link className="text-primary underline" to="/report">Report from the field</Link>.</p>}
          {projects.length > 0 && (
            <>
              <label className="block max-w-md text-sm font-medium" htmlFor="funding-project">Choose a project saved in this browser</label>
              <select id="funding-project" value={projectId} onChange={(event) => setProjectId(event.target.value)} className="h-11 w-full max-w-md rounded-md border border-input bg-card px-3 text-base">
                {projects.map((project) => <option key={project.id} value={project.id}>{project.title}</option>)}
              </select>
              <ul className="max-w-xl border-y border-border">
                {checklist.map((row) => (
                  <li key={row.label} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                    <span>{row.label}</span>
                    <span className="shrink-0 font-medium">{row.done ? "Filled in" : "Still needed"}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          <h3 className="pt-2 font-semibold">Funding records for each climate promise</h3>
          <p className="text-muted-foreground">If a record is missing, that only means it is not shown here.</p>
          <ul className="space-y-2">
            {ndcTargets.map((target) => {
              const record = fundingRecordForPromise(target.id);
              return (
                <li key={target.id} className="break-words text-sm">
                  <span className="font-medium">{targetTitle(target)}. </span>
                  {record ? <span>A funding record is shown here: {record.programme} ({record.funder}).</span> : <span>No funding record is shown here.</span>}
                </li>
              );
            })}
          </ul>
        </section>

        <section className="space-y-3" aria-labelledby="finance-proposal-heading">
          <h2 id="finance-proposal-heading" className="font-semibold">Prepare your funding proposal</h2>
          <p className="text-muted-foreground">
            Enter your project’s budget. A sector’s emissions or its climate target cannot determine
            a project cost, funding approval or carbon-credit revenue.
          </p>
          {intervention && <p>Planned intervention: {intervention}</p>}
          <div className="max-w-sm space-y-2">
            <Label htmlFor="project-budget">Your estimated project budget (US dollars)</Label>
            <Input id="project-budget" type="number" min="0" step="any" value={budget}
              onChange={(event) => setBudget(event.target.value)} aria-describedby="budget-note" />
            <p id="budget-note" className="text-sm text-muted-foreground">Your input, not a verified cost estimate. Include evidence for it in the proposal.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button disabled={!hasBudget} onClick={() => setProposalOpen(true)}>Prepare funding proposal</Button>
            <Button variant="outline" asChild><Link to={`/mwp-marketplace${sectorId ? `?sector=${sectorId}&from=climate-finance` : ""}`}>Open Marketplace</Link></Button>
            <Button variant="outline" asChild><Link to="/policy-impact">Review policy intervention</Link></Button>
          </div>
          <p className="text-muted-foreground">Funding eligibility must be confirmed with the funder. The application does not verify project approval or issue carbon credits.</p>
        </section>

        {sectorId && <section className="space-y-2">
          <h2 className="font-semibold">Related fund project documents</h2>
          <McfDocumentsPanel sectorId={sectorId} />
        </section>}
      </div>
      {proposalOpen && <FundingProposalDialog open={proposalOpen} onOpenChange={setProposalOpen} context={proposalContext} />}
    </ScrollArea>
  );
}
