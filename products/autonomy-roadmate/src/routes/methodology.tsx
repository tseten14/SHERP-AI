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
    title: "Start with a trip",
    body: "New trips use OSRM to calculate routes, distances and estimated travel times on OpenStreetMap roads. The Ann Arbor example replays six routes from Kerrytown to Michigan Stadium recorded in December 2026. Travel times are estimates without live traffic.",
  },
  {
    title: "Separate estimates from simulations",
    body: "Roadmate generates repeatable sample values for segment confidence, age, sources, speed limits, quality flags and hazards. Only your account can see your private reports, saved assessments and profiles. Road reports never affect the simulation.",
  },
  {
    title: "Set your priorities",
    body: "The profile assigns weights to travel time, distance, geometry, confidence, freshness, conditions and predictability. Roadmate scales those weights to sum to one and scores every eligible candidate. The Pareto frontier shows routes where improving one of the compared measures requires a trade-off.",
  },
  {
    title: "Compare the same two routes",
    body: "In Lab, choose a pair and two profiles. By default, each of 500 trials multiplies each weight by an independent draw between 0.7 and 1.3, with all values equally likely. Both profiles use the same multipliers, then normalize their weights. Keep the seed and settings to repeat a run.",
  },
  {
    title: "Read the gap and win share",
    body: "A positive gap favors the first route. The histogram includes losses and ties. A 95% bootstrap interval estimates the mean gap from 1,000 resamples. A Wilson interval estimates the first route’s share of decisive trials. If it includes 50%, the result is too close to call. An exact two-sided sign test checks for unequal win rates, excluding ties.",
  },
  {
    title: "Find out what changes the choice",
    body: "The exact McNemar test compares switches in opposite directions among trials with a clear choice under both profiles. Drivers breaks down the original score gap and uses a linear regression on the independent weight multipliers to estimate how sensitive the gap is to each priority.",
  },
  {
    title: "Check other routes and conditions",
    body: "All routes counts outright wins against every eligible route. Average loss is the mean difference from the best score in each trial. Scenario replays the same draws while changing one input at a time. A closure or confidence threshold can exclude a route. Modeled departure time adjusts the estimated duration.",
  },
  {
    title: "Understand the limits",
    body: "These intervals measure simulation error for the routes and assumptions you chose. More trials improve numerical precision. They cannot establish actual driver preferences, traffic conditions or safety. Treat comparisons selected after looking at results as exploratory.",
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
        <h1>How Roadmate tests a route choice</h1>
        <p className="doc-lead">
          Would you still choose the same route if travel time mattered less, or the road data were
          older? The lab lets you change those assumptions and measure how often the choice flips.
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
