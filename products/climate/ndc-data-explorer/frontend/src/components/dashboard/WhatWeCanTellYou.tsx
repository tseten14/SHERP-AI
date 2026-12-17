/**
 * Three short lines for the promise currently selected on the dashboard.
 */
import { Link } from "react-router-dom";
import type { NDCTarget } from "@/data/uganda-ndc-data";
import { targetTitle } from "@/lib/target-display";
import { whatWeCanTellYou } from "@/lib/what-we-can-tell-you";

export function WhatWeCanTellYou({ target }: { target: NDCTarget | null }) {
  const copy = target ? whatWeCanTellYou(target) : null;
  return (
    <section aria-label="What we can tell you" className="motion-panel mb-8 border-y border-border py-5">
      <h2 className="font-display text-lg font-medium">What we can tell you</h2>
      {!copy && <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Select a promise below.</p>}
      {copy && target && (
        <div className="mt-3 space-y-2 text-sm leading-relaxed">
          <p className="font-medium">{targetTitle(target)}</p>
          <p>{copy.can}</p>
          <p>{copy.cannot}</p>
          <p>
            <Link className="font-medium text-primary underline underline-offset-2" to={`/our-data?find=${encodeURIComponent(copy.find)}`}>
              See the missing information
            </Link>
          </p>
        </div>
      )}
    </section>
  );
}
