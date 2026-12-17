import { Link } from "react-router-dom";
import { landingStats } from "@/data/projectData";

export default function Landing() {
  return (
    <main className="mx-auto max-w-5xl px-4 pb-12 pt-24 sm:px-6">
      <header className="border-b border-border pb-6">
        <p className="text-sm text-muted-foreground">UMich × AWS Hackathon 2026</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">Thermal image prediction</h1>
        <p className="mt-3 max-w-prose text-muted-foreground">
          Generate a predicted thermal image from an aerial RGB capture. Add a thermal reference of the same scene to evaluate the prediction.
        </p>
      </header>
      <nav aria-label="Thermal workflows" className="divide-y divide-border border-b border-border">
        {[
          ["/demo", "Run a prediction", "Upload a capture and compare the model output with a reference."],
          ["/dataset", "Inspect the dataset", "Review paired images, capture metadata and model inputs."],
          ["/architecture", "Model architecture", "Inspect the stages that produce the predicted image."],
          ["/docs", "Methods and API", "Review the inference interface and its requirements."],
        ].map(([to, label, description]) => (
          <Link key={to} to={to} className="group grid gap-1 py-4 sm:grid-cols-[13rem_1fr_auto] sm:gap-4">
            <span className="font-semibold text-primary group-hover:underline">{label}</span>
            <span className="text-sm text-muted-foreground">{description}</span>
            <span aria-hidden="true" className="hidden sm:inline">→</span>
          </Link>
        ))}
      </nav>
      <section aria-labelledby="model-inputs" className="mt-7">
        <h2 id="model-inputs" className="mb-3 text-lg font-semibold">Model inputs</h2>
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {landingStats.map(stat => (
            <div key={stat.key} className="border-l border-border pl-3">
              <dt className="text-xs text-muted-foreground">{stat.label}</dt>
              <dd className="font-mono text-xl">{stat.value}{stat.key === "res" && " px"}</dd>
              <dd className="mt-1 break-words text-xs text-muted-foreground">{stat.desc}</dd>
            </div>
          ))}
        </dl>
      </section>
    </main>
  );
}
