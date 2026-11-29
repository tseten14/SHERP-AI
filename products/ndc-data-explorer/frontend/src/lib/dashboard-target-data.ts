/** Dashboard-only source selection keeps explicitly requested demo reports separate from TRACE. */
import { calculateProgress, type NDCTarget } from "@/data/uganda-ndc-data";
import type { EmissionsDataContextValue } from "@/context/EmissionsDataContext";
import { buildIndicatorPanelObservedDataSet, isDistrictProgressBlocked, latestNonNullPoint, resolveObservedDataSetForTarget } from "@/lib/emissions-integration";

export function dashboardTargetData(target: NDCTarget, emissions: EmissionsDataContextValue) {
  const meta = emissions.indicatorTargets?.[target.id]?.meta;
  const entry = emissions.indicatorTargets?.[target.id];
  const isDemo = meta?.isDemo === true;
  const observed = isDemo && entry ? buildIndicatorPanelObservedDataSet(target, entry) : resolveObservedDataSetForTarget(target, emissions);
  const blocked = isDistrictProgressBlocked(target, emissions.isDistrictView);
  const progress = isDemo && observed && !blocked ? calculateProgress(target, observed) : emissions.getProgressForTarget(target);
  return { meta, isDemo, observed, latest: observed ? latestNonNullPoint(observed.historicalData) : null, progress };
}
