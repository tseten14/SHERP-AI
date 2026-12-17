/**
 * Screen: check reports sent from the field.
 *
 * A reviewer accepts a report, sends it back, or asks for a closer look.
 * Reports live in this browser. They are not a national inbox.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { PageFrame } from "@/components/PageFrame";
import { Button } from "@/components/ui/button";
import { useCurrentRole } from "@/hooks/use-current-role";
import { listAllActivities, reviewFieldReport, type StoredActivity } from "@/lib/activities-store";

const REVIEWERS = new Set(["MRVOfficer", "Admin", "SeniorDecisionMaker"]);

export default function CheckReports() {
  const { user, activeRole } = useCurrentRole();
  const [reports, setReports] = useState(() => listAllActivities().filter((activity) => activity.kind === "field"));
  const allowed = activeRole != null && REVIEWERS.has(activeRole);

  function refresh() {
    setReports(listAllActivities().filter((activity) => activity.kind === "field"));
  }

  function review(activity: StoredActivity, label: "Accepted" | "Sent back" | "Needs a closer look") {
    if (!user) return;
    reviewFieldReport(activity.id, label, user.id);
    refresh();
  }

  if (!allowed) {
    return (
      <PageFrame title="Check this" lede="This page is for people who check field reports.">
        <Link className="text-sm font-medium text-primary underline underline-offset-2" to="/">Back to home</Link>
      </PageFrame>
    );
  }

  const waiting = reports.filter((activity) => activity.workflow_state === "Submitted");
  const checked = reports.filter((activity) => activity.workflow_state !== "Submitted" && activity.workflow_state !== "Draft");

  return (
    <PageFrame title="Check this" lede="Reports saved in this browser. Accept one, send it back, or mark that it needs a closer look.">
        {waiting.length === 0 && <p className="mt-6 text-sm text-muted-foreground">Nothing is waiting.</p>}
        <ul className="mt-6 space-y-4">
          {waiting.map((activity) => (
            <li key={activity.id} className="motion-panel border-b border-border py-5">
              <h2 className="font-display text-xl font-medium">{activity.title}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{activity.districts.join(", ") || "No district"} · {new Date(activity.created_at).toLocaleDateString()}</p>
              {activity.description && <p className="mt-3 text-sm leading-relaxed">{activity.description}</p>}
              {activity.photo_data_url && <img src={activity.photo_data_url} alt="Photo sent with this report" className="mt-3 max-h-48 rounded-lg border border-border" />}
              <div className="mt-4 flex flex-wrap gap-2">
                <Button type="button" className="h-11" onClick={() => review(activity, "Accepted")}>Accept</Button>
                <Button type="button" variant="outline" className="h-11" onClick={() => review(activity, "Sent back")}>Send back</Button>
                <Button type="button" variant="outline" className="h-11" onClick={() => review(activity, "Needs a closer look")}>Needs a closer look</Button>
              </div>
            </li>
          ))}
        </ul>
        {checked.length > 0 && (
          <section className="mt-10">
            <h2 className="font-display text-xl font-medium">Already checked</h2>
            <ul className="mt-3 space-y-2">
              {checked.map((activity) => (
                <li key={activity.id} className="text-sm">
                  <span className="font-medium">{activity.title}</span>
                  <span className="text-muted-foreground"> · {activity.review_label ?? activity.workflow_state}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
    </PageFrame>
  );
}
