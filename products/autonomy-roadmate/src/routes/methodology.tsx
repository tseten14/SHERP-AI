import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";

export const Route = createFileRoute("/methodology")({
  head: () => ({
    meta: [
      { title: "Methodology | Autonomy-Roadmate" },
      {
        name: "description",
        content:
          "What is live, what is sample, and how Autonomy-Roadmate scores autonomous-vehicle route candidates.",
      },
      { property: "og:title", content: "Methodology | Autonomy-Roadmate" },
      {
        property: "og:description",
        content:
          "Transparent scoring, data labels, and limits of the Autonomy-Roadmate route assessment tool.",
      },
      { property: "og:type", content: "article" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Methodology,
});

const sections = [
  {
    title: "What is real",
    body: "Road geometry, distance, and travel-time estimates come live from OpenStreetMap routing (OSRM). Place search uses OpenStreetMap geocoding.",
  },
  {
    title: "What is sample",
    body: "Segment confidence, data age, sources, speed-limit records, quality flags, and hazards are generated deterministically from each route so results are reproducible. They are illustrative, not observed.",
  },
  {
    title: "What is simulated",
    body: "Scenario closures, confidence thresholds, freshness decay, and hazard severity are temporary what-if changes. They never overwrite the base assessment.",
  },
  {
    title: "What is private",
    body: "Your road reports, saved assessments, and routing profiles are visible only to your account and never change sample scores.",
  },
  {
    title: "How scoring works",
    body: "Each candidate gets seven normalized features: travel time, distance, simple geometry, data confidence, freshness, conditions, and predictability. A profile weights them; weights are normalized to sum to one. Candidates not beaten on every axis by another form the Pareto frontier.",
  },
  {
    title: "Robustness",
    body: "The lab re-scores candidates 20 times with each weight randomly varied by ±30% using a fixed seed, and reports how often the recommendation stays first.",
  },
  {
    title: "Limits",
    body: "Strategies are selection logic over one road network, not separate routing engines. Public routing services may return few alternatives. This tool is decision support, not a safety guarantee.",
  },
];

function Methodology() {
  return (
    <div className="doc-page">
      <div className="doc-top">
        <Link to="/" className="doc-back">
          <ArrowLeft size={16} />
          Workspace
        </Link>
      </div>
      <article className="doc">
        <p className="doc-kicker">Methodology</p>
        <h1>How a route earns its score</h1>
        <p className="doc-lead">
          Every number on the map is labeled. Geometry and travel time are live. Quality, hazards,
          and scenarios are simulated.
        </p>
        <ol>
          {sections.map((section, index) => (
            <li key={section.title}>
              <span>{String(index + 1).padStart(2, "0")}</span>
              <div>
                <h2>{section.title}</h2>
                <p>{section.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </article>
    </div>
  );
}
