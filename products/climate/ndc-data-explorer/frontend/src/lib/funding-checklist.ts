/**
 * A plain checklist for one saved project, and which climate promises have a
 * funding record in this app. A missing record is "not shown here", not "unfunded".
 */
import { currentClimateFinance } from "@/data/uganda-climate-finance";
import type { ActivityTargetLink, EvidenceItem, StoredActivity } from "@/lib/activities-store";

export interface ChecklistRow {
  label: string;
  done: boolean;
}

export function fundingChecklist(
  activity: StoredActivity,
  links: ActivityTargetLink[],
  evidence: EvidenceItem[],
): ChecklistRow[] {
  const responsible = activity.ministry?.trim()
    || (activity.organization && activity.organization !== "Field report" ? activity.organization.trim() : "");
  return [
    { label: "Linked to the climate promise", done: links.length > 0 },
    { label: "Place", done: activity.districts.some((district) => district.trim()) || activity.latitude != null },
    { label: "Photo or file", done: Boolean(activity.photo_data_url) || evidence.length > 0 },
    { label: "Rough cost", done: Boolean(activity.rough_cost?.trim()) },
    { label: "Who is responsible", done: Boolean(responsible) },
    { label: "Who benefits", done: Boolean(activity.who_benefits?.trim()) },
    { label: "Any harm to check", done: Boolean(activity.harm_to_check?.trim()) },
  ];
}

export function fundingRecordForPromise(targetId: string): { programme: string; funder: string } | null {
  const id = targetId === "t9" ? "gcf-fp034" : targetId === "t10" ? "wb-p166685" : null;
  if (!id) return null;
  const record = currentClimateFinance.find((row) => row.id === id);
  return record ? { programme: record.programme, funder: record.funder } : null;
}
