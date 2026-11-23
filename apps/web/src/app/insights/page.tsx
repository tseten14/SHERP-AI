import Link from "next/link";
import { insights } from "@/lib/insights";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata(
  "/insights",
  "Insights",
  "Technical notes on evaluating footprint coverage and tracing energy policy evidence.",
);

export default function InsightsPage() {
  return (
    <section className="page wrap">
      <p className="eyebrow">Insights</p>
      <h1>Field notes on spatial evidence.</h1>
      <p className="page-lede">
        Methods for checking what a map or source can tell you.
      </p>
      {insights.map((post) => (
        <article className="work-row" key={post.slug}>
          <time className="data-label" dateTime={post.date}>
            {post.date}
          </time>
          <h2>
            <Link href={`/insights/${post.slug}`}>{post.title}</Link>
          </h2>
          <p>{post.summary}</p>
        </article>
      ))}
    </section>
  );
}
