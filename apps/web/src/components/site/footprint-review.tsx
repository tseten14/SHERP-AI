"use client";

import { useState } from "react";
import { FootprintMap } from "./footprint-map";
import { candidates, sampleId } from "@/lib/footprint-sample";

type Decision = "Pending" | "Accepted in demo" | "Rejected in demo";

export function FootprintReview() {
  const [reveal, setReveal] = useState(62);
  const [selected, setSelected] = useState<string>(candidates[0].id);
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const candidate =
    candidates.find((item) => item.id === selected) ?? candidates[0];
  const status = decisions[candidate.id] ?? "Pending";
  const remaining = candidates.filter(item => !decisions[item.id] || decisions[item.id] === "Pending");
  const next = remaining.find(item => item.id !== selected);
  const csv = [
    "sample_id,candidate_id,source,review_status",
    ...candidates.map(
      (item) =>
        `${sampleId},${item.id},synthetic,${decisions[item.id] ?? "Pending"}`,
    ),
  ].join("\n");

  function decide(decision: Decision) {
    setDecisions((previous) => ({ ...previous, [candidate.id]: decision }));
  }

  return (
    <div className="review-layout">
      <FootprintMap reveal={reveal} selected={selected} />
      <section className="review-panel" aria-labelledby="review-heading">
        <h2 id="review-heading">Review a candidate</h2>
        <div className="review-progress">
          <progress aria-label="Candidates reviewed" max={candidates.length} value={candidates.length - remaining.length} />
          <span>{remaining.length} pending</span>
        </div>
        <label>
          Candidate layer reveal <span aria-hidden="true">{reveal}%</span>
          <input
            type="range"
            min="0"
            max="100"
            value={reveal}
            onChange={(event) => setReveal(Number(event.target.value))}
          />
        </label>
        <label>
          Candidate
          <select
            value={selected}
            onChange={(event) => {
              setSelected(event.target.value);
              setReveal(100);
            }}
          >
            {candidates.map((item) => (
              <option key={item.id}>{item.id}</option>
            ))}
          </select>
        </label>
        <p>{candidate.note}</p>
        <p role="status">
          <strong>{candidate.id}</strong> · {status}
        </p>
        <div className="review-actions">
          <button
            className="button primary"
            type="button"
            onClick={() => decide("Accepted in demo")}
          >
            Accept outline
          </button>
          <button
            className="button"
            type="button"
            onClick={() => decide("Rejected in demo")}
          >
            Reject outline
          </button>
          <button
            className="button"
            type="button"
            onClick={() => decide("Pending")}
          >
            Reset decision
          </button>
        </div>
        {next && <button type="button" className="text-link review-next" onClick={() => {
          setSelected(next.id);
          setReveal(100);
        }}>Next pending outline →</button>}
        <details>
          <summary>Preview review export</summary>
          <p>
            The CSV contains sample IDs and decisions. You can join it to a
            matching layer by candidate ID. This sample uses an unreferenced
            drawing grid, so the export contains no coordinates.
          </p>
          <pre tabIndex={0} aria-label="Sample CSV">
            {csv}
          </pre>
          <a
            className="text-link"
            download="sherp-ai-sample-review.csv"
            href={`data:text/csv;charset=utf-8,${encodeURIComponent(csv)}`}
          >
            Download sample CSV
          </a>
        </details>
      </section>
    </div>
  );
}
