import { datasetCards, representativeWeather } from "@/data/projectData";

export default function DatasetExplorer() {
  return (
    <main className="mx-auto max-w-5xl px-4 pb-12 pt-24 sm:px-6">
      <h1 className="mb-5 text-3xl font-semibold tracking-tight">Dataset explorer</h1>
      <dl className="divide-y divide-border border-y border-border">
        {datasetCards.map(stat => (
          <div key={stat.label} className="grid grid-cols-1 gap-1 py-3 sm:grid-cols-[11rem_9rem_1fr] sm:gap-4">
            <dt className="font-semibold">{stat.label}</dt>
            <dd className="font-mono text-sm">{stat.value}</dd>
            <dd className="min-w-0 [overflow-wrap:anywhere] text-sm text-muted-foreground">{stat.desc}</dd>
          </div>
        ))}
      </dl>
      <section className="mt-7" aria-labelledby="weather-example">
        <h2 id="weather-example" className="text-lg font-semibold">{representativeWeather.title}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{representativeWeather.subtitle}</p>
        <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3">
          {representativeWeather.fields.map(field => (
            <div key={field.label} className="border-l border-border pl-3">
              <dt className="text-sm text-muted-foreground">{field.label}</dt>
              <dd className="font-mono">{field.value}</dd>
            </div>
          ))}
        </dl>
      </section>
    </main>
  );
}
