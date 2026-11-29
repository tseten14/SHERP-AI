/** The dashboard keeps targets, emissions and progress together; detail is opened on demand. */
import { useState, useCallback, useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { useAppContext } from "@/hooks/use-app-state";
import { useCurrentRole } from "@/hooks/use-current-role";
import { getDashboardPresets } from "@/lib/role-capabilities";
import { AlertCircle, Download, FileSpreadsheet, FileText, Sparkles, SlidersHorizontal, RefreshCw } from "lucide-react";
import { DataCoveragePanel } from "@/components/DataCoveragePanel";
import { FrameworkDivergenceCallout } from "@/components/FrameworkDivergenceCallout";
import { AccuracyAuditDrawer } from "@/components/AccuracyAuditDrawer";
import { NDCActivitiesColumn } from "@/components/columns/NDCActivities";
import { MitigationOptionsColumn } from "@/components/columns/MitigationOptions";
import { TopEmittingSources } from "@/components/TopEmittingSources";
import { DataTrackabilityPanel } from "@/components/DataTrackabilityPanel";
import { SpatialConfidencePanel } from "@/components/SpatialConfidencePanel";
import { OfficialSourcesPanel } from "@/components/OfficialSourcesPanel";
import { ndcTargets, sectorDefinitions } from "@/data/uganda-ndc-data";
import { useEmissionsData } from "@/context/EmissionsDataContext";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DashboardAnalyzePanel } from "@/components/dashboard/DashboardAnalyzePanel";
import { SimpleTargetDetails } from "@/components/dashboard/SimpleTargetDetails";
import { dashboardTargetData } from "@/lib/dashboard-target-data";
import { targetTitle } from "@/lib/target-display";
import { TargetProgressBoard } from "@/components/dashboard/TargetProgressBoard";
import { WhatWeCanTellYou } from "@/components/dashboard/WhatWeCanTellYou";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import type { NDCTarget, SectorId, TimeMode, GeographyLevel } from "@/data/uganda-ndc-data";

export default function NDCLayer() {
  const state = useAppContext();
  const emissions = useEmissionsData();
  const queryClient = useQueryClient();
  const { activeRole, canExport, isReadOnly } = useCurrentRole();
  const dashboardPresets = getDashboardPresets(activeRole);
  const readOnly = isReadOnly();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const [activePanel, setActivePanel] = useState<string | null>(null);
  const [accuracyOpen, setAccuracyOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);

  // Deep-link support: /dashboard?target=...&sector=...
  useEffect(() => {
    const target = ndcTargets.find((t) => t.id === searchParams.get("target"));
    const sector = sectorDefinitions.find((s) => s.id === searchParams.get("sector"));
    const sectorId = sector?.id ?? target?.sectorId ?? "economy-wide";
    state.setSelectedSector(sectorId, { preserveTarget: true });
    state.setSelectedTargetId(target && target.sectorId === sectorId ? target.id : null);
    setDetailsOpen(!!target && target.sectorId === sectorId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  // Auto-select a default district once the district list is available
  // (handles the case where District mode was toggled before the list loaded).
  useEffect(() => {
    if (
      state.geographyLevel === "district" &&
      !state.selectedDistrictId &&
      emissions.availableDistricts.length > 0
    ) {
      const preferred =
        emissions.availableDistricts.find((d) => d.name === "Kampala") ??
        emissions.availableDistricts[0];
      if (preferred) state.setSelectedDistrictId(preferred.name);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.geographyLevel, state.selectedDistrictId, emissions.availableDistricts]);

  // Re-apply dashboard presets whenever the active role changes.
  useEffect(() => {
    if (!activeRole) return;

    if (state.geographyLevel !== dashboardPresets.geographyLevel) {
      state.setGeographyLevel(dashboardPresets.geographyLevel);
    }

    if (dashboardPresets.sector && state.selectedSector !== dashboardPresets.sector) {
      state.setSelectedSector(dashboardPresets.sector);
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.set("sector", dashboardPresets.sector!);
        next.delete("target");
        return next;
      });
    }

    if (!dashboardPresets.emphasizeMrvPanels) {
      setActivePanel(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeRole]);

  const handleSelectTarget = useCallback((targetId: string) => {
    const target = ndcTargets.find((t) => t.id === targetId);
    if (!target) return;
    if (target.sectorId !== state.selectedSector) {
      state.setSelectedSector(target.sectorId, { preserveTarget: true });
    }
    state.setSelectedTargetId(targetId);
    setDetailsOpen(true);
    setSearchParams({ target: targetId, sector: target.sectorId });
  }, [state, setSearchParams]);

  const handleGapSectorSelect = useCallback((sectorId: string) => {
    state.setSelectedSector(sectorId);
    setSearchParams({ sector: sectorId });
  }, [state, setSearchParams]);

  const selectedTarget = state.selectedTargetId
    ? ndcTargets.find(t => t.id === state.selectedTargetId) ?? null
    : null;

  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    toast.info("Refreshing dashboard data...");
    try {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["emissions"] }, { throwOnError: true }),
        queryClient.invalidateQueries({ queryKey: ["cockpit"] }, { throwOnError: true }),
      ]);
      toast.success("Dashboard data refreshed");
    } catch {
      toast.error("Refresh failed — check API health");
    } finally {
      setIsRefreshing(false);
    }
  }, [queryClient]);

  const exportGeographyLabel =
    emissions.geography === "district" && emissions.districtName
      ? emissions.districtName
      : "national";

  const exportData = {
    ...emissions,
    getProgressForTarget: (target: NDCTarget) => ({
      ...emissions.getProgressForTarget(target),
      ...dashboardTargetData(target, emissions).progress,
    }),
  };
  const apiError = emissions.summaryError && !emissions.isApiReachable;

  return (
    <div className="mx-auto min-h-full max-w-[90rem] px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-medium tracking-tight sm:text-4xl">Uganda’s climate targets</h1>
          <p className="mt-2 text-sm text-muted-foreground">Targets, evidence and progress toward 2030.</p>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" className="gap-2"><SlidersHorizontal className="h-4 w-4" />Dashboard tools</Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64">
            <DropdownMenuItem onSelect={() => setActivePanel("ai")}><Sparkles className="mr-2 h-4 w-4" />NDC AI</DropdownMenuItem>
            <DropdownMenuItem disabled={isRefreshing} onSelect={() => { void handleRefresh(); }}><RefreshCw className="mr-2 h-4 w-4" />{isRefreshing ? "Refreshing…" : "Refresh data"}</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Data &amp; insights</DropdownMenuLabel>
            {([
              ["methodology", "Coverage & methodology"],
              ["activities", "Activities / Measures"],
              ["sources", "Top Emitting Sources"],
              ["spatial", "Spatial Certainty"],
              ["trackability", "What Climate TRACE Can Track"],
              ["official", "Official sources"],
              ...(!readOnly ? [["mitigation", "Mitigation Options"]] : []),
            ] as [string, string][]).map(([key, label]) => <DropdownMenuItem key={key} onSelect={() => setActivePanel(key)}>{label}</DropdownMenuItem>)}
            <DropdownMenuItem onSelect={() => setAccuracyOpen(true)}>Accuracy audit</DropdownMenuItem>
            {(canExport("excel") || canExport("pdf") || canExport("csv")) && <><DropdownMenuSeparator /><DropdownMenuLabel className="flex items-center gap-2"><Download className="h-3 w-3" />Export</DropdownMenuLabel></>}
            {canExport("excel") && <DropdownMenuItem onSelect={async () => {
              const { exportNdcDashboardExcel } = await import("@/lib/ndc-export");
              exportNdcDashboardExcel(exportData);
              toast.success(`Excel exported (${exportGeographyLabel})`);
            }}><FileSpreadsheet className="mr-2 h-4 w-4" />Excel</DropdownMenuItem>}
            {canExport("pdf") && <DropdownMenuItem onSelect={async () => {
              const { exportNdcDashboardPdf } = await import("@/lib/ndc-export");
              exportNdcDashboardPdf(exportData);
              toast.success(`PDF exported (${exportGeographyLabel})`);
            }}><FileText className="mr-2 h-4 w-4" />Summary PDF</DropdownMenuItem>}
            {canExport("csv") && <DropdownMenuItem onSelect={async () => {
              const { exportCrtBtrCsv } = await import("@/lib/ndc-export");
              exportCrtBtrCsv(exportData);
              toast.success(`CRT/BTR CSV exported (${exportGeographyLabel})`);
            }}><FileText className="mr-2 h-4 w-4" />CRT/BTR CSV</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <Select value={state.selectedSector} onValueChange={handleGapSectorSelect}>
          <SelectTrigger aria-label="Select sector" className="w-[200px] bg-card">
            <span className="truncate">{state.selectedSector === "economy-wide" ? "All sectors" : sectorDefinitions.find((s) => s.id === state.selectedSector)?.name}</span>
          </SelectTrigger>
          <SelectContent>
            {sectorDefinitions.map((s) => <SelectItem key={s.id} value={s.id}>{s.id === "economy-wide" ? "All sectors" : s.name}</SelectItem>)}
          </SelectContent>
        </Select>
        <div className="flex rounded-md border border-input bg-card p-1" role="group" aria-label="Geography">
          {(["national", "district"] as const).map((level) => <button key={level} type="button" aria-pressed={state.geographyLevel === level}
            disabled={dashboardPresets.lockGeography && dashboardPresets.geographyLevel !== level}
            onClick={() => state.setGeographyLevel(level)}
            className={cn("rounded px-3 py-1.5 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50", state.geographyLevel === level ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>
            {level === "national" ? "National" : "District"}
          </button>)}
        </div>
        {state.geographyLevel === "district" && <Select value={state.selectedDistrictId ?? ""} onValueChange={(value) => state.setSelectedDistrictId(value || null)}>
          <SelectTrigger aria-label="Select district" className="w-[180px] bg-card"><SelectValue placeholder="Select district" /></SelectTrigger>
          <SelectContent>{emissions.availableDistricts.map((d) => <SelectItem key={d.gadm_id} value={d.name}>{d.name}</SelectItem>)}</SelectContent>
        </Select>}
      </div>

      {apiError && <div role="alert" className="mb-4 flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
        <AlertCircle className="h-4 w-4 shrink-0" /><span>Climate TRACE API unavailable. Displayed data may be stale or incomplete.</span>
        <button className="ml-auto underline" disabled={isRefreshing} onClick={handleRefresh}>Retry</button>
      </div>}
      {state.geographyLevel === "district" && <p className="mb-4 text-sm text-muted-foreground">District emissions are local context. NDC targets apply nationally; district progress is not scored.</p>}

      <WhatWeCanTellYou target={selectedTarget} />
      <TargetProgressBoard selectedSector={state.selectedSector as SectorId} selectedTargetId={state.selectedTargetId} onSelectTarget={handleSelectTarget} />

      <Dialog open={detailsOpen && selectedTarget != null} onOpenChange={setDetailsOpen}>
        <DialogContent className="flex max-h-[90dvh] max-w-xl flex-col overflow-hidden p-0">
          <DialogHeader className="shrink-0 border-b border-border p-5 pr-14">
            <DialogTitle>{selectedTarget ? targetTitle(selectedTarget) : "Target details"}</DialogTitle>
            <DialogDescription>Uganda · Target {selectedTarget?.targetYear}</DialogDescription>
          </DialogHeader>
          <div className="overflow-y-auto">
            {selectedTarget && <SimpleTargetDetails key={`${selectedTarget.id}-${state.geographyLevel}-${state.selectedDistrictId}`} target={selectedTarget} />}
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={activePanel === "ai"} onOpenChange={(open) => !open && setActivePanel(null)}>
        <DialogContent className="flex h-[85dvh] max-w-2xl flex-col overflow-hidden p-0">
          <DialogHeader className="border-b p-4"><DialogTitle>NDC AI</DialogTitle><DialogDescription>Explore the evidence behind the selected sector.</DialogDescription></DialogHeader>
          <div className="min-h-0 flex-1"><DashboardAnalyzePanel selectedSector={state.selectedSector as SectorId} selectedTarget={selectedTarget} /></div>
        </DialogContent>
      </Dialog>
      <Dialog open={activePanel === "methodology"} onOpenChange={(open) => !open && setActivePanel(null)}>
        <DialogContent className="max-h-[80dvh] max-w-2xl overflow-y-auto">
          <DialogHeader><DialogTitle>Coverage &amp; methodology</DialogTitle><DialogDescription>Sources, coverage and comparison limits.</DialogDescription></DialogHeader>
          <DataCoveragePanel /><FrameworkDivergenceCallout selectedSector={state.selectedSector} />
        </DialogContent>
      </Dialog>
          {/* Detail dialogs opened from the Data & insights menu */}
          <Dialog open={activePanel === "activities"} onOpenChange={(o) => !o && setActivePanel(null)}>
            <DialogContent className="max-w-4xl h-[80vh] p-0 overflow-hidden flex flex-col">
              <DialogHeader className="px-4 py-3 border-b border-border">
                <DialogTitle className="text-sm">Activities / Measures</DialogTitle>
              </DialogHeader>
              <div className="flex-1 min-h-0">
                <NDCActivitiesColumn
                  selectedTargetId={state.selectedTargetId}
                  geographyLevel={state.geographyLevel as GeographyLevel}
                  selectedDistrictId={state.selectedDistrictId}
                />
              </div>
            </DialogContent>
          </Dialog>

          <Dialog open={activePanel === "sources"} onOpenChange={(o) => !o && setActivePanel(null)}>
            <DialogContent className="max-w-3xl h-[80vh] p-0 overflow-hidden flex flex-col">
              <DialogHeader className="px-4 py-3 border-b border-border">
                <DialogTitle className="text-sm">Top Emitting Sources (Climate TRACE)</DialogTitle>
              </DialogHeader>
              <div className="flex-1 min-h-0">
                <TopEmittingSources />
              </div>
            </DialogContent>
          </Dialog>

          <Dialog open={activePanel === "spatial"} onOpenChange={(o) => !o && setActivePanel(null)}>
            <DialogContent className="max-w-2xl h-[80vh] p-0 overflow-hidden flex flex-col">
              <DialogHeader className="px-4 py-3 border-b border-border">
                <DialogTitle className="text-sm">Spatial Certainty (Climate TRACE)</DialogTitle>
              </DialogHeader>
              <div className="flex-1 min-h-0">
                <SpatialConfidencePanel />
              </div>
            </DialogContent>
          </Dialog>

          <Dialog open={activePanel === "trackability"} onOpenChange={(o) => !o && setActivePanel(null)}>
            <DialogContent className="max-w-3xl h-[80vh] p-0 overflow-hidden flex flex-col">
              <DialogHeader className="px-4 py-3 border-b border-border">
                <DialogTitle className="text-sm">NDC Trackability (Climate TRACE)</DialogTitle>
              </DialogHeader>
              <div className="flex-1 min-h-0">
                <DataTrackabilityPanel />
              </div>
            </DialogContent>
          </Dialog>

          <Dialog open={activePanel === "official"} onOpenChange={(o) => !o && setActivePanel(null)}>
            <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle className="text-sm">Official sources</DialogTitle>
              </DialogHeader>
              <OfficialSourcesPanel sectorId={state.selectedSector as SectorId} embedded />
            </DialogContent>
          </Dialog>

          {!readOnly && (
            <Dialog open={activePanel === "mitigation"} onOpenChange={(o) => !o && setActivePanel(null)}>
              <DialogContent className="max-w-4xl h-[80vh] p-0 overflow-hidden flex flex-col">
                <DialogHeader className="px-4 py-3 border-b border-border">
                  <DialogTitle className="text-sm">Mitigation Options</DialogTitle>
                </DialogHeader>
                <div className="flex-1 min-h-0">
                  <MitigationOptionsColumn
                    selectedTarget={selectedTarget}
                    selectedSector={state.selectedSector as SectorId}
                    timeMode={state.timeMode as TimeMode}
                    selectedMitigationOptions={state.selectedMitigationOptions}
                    onToggleMitigationOption={state.toggleMitigationOption}
                    decisionLog={state.decisionLog}
                    onAddToDecisionLog={state.addToDecisionLog}
                    onUpdateDecisionStatus={state.updateDecisionStatus}
                  />
                </div>
              </DialogContent>
            </Dialog>
          )}

      <AccuracyAuditDrawer open={accuracyOpen} onOpenChange={setAccuracyOpen} />
    </div>
  );
}
