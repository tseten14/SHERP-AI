import { EMBEDDING_DIM, IMAGE_SIZE_CFG, NUMERIC_CONDITIONING_FEATURES } from "@/data/projectData";

const stages = [
  ["RGB capture", `The notebook resizes the input image to ${IMAGE_SIZE_CFG} × ${IMAGE_SIZE_CFG} pixels.`],
  ["Image encoder", "The encoder extracts visual features from the capture."],
  ["Conditioning", `The notebook configuration defines ${NUMERIC_CONDITIONING_FEATURES} weather, time and location fields and a ${EMBEDDING_DIM}-dimensional embedding channel. The default configuration disables AlphaEarth embeddings.`],
  ["Generator", "The generative model combines encoded imagery with the available conditioning inputs."],
  ["Thermal output", "The inference service renders predicted intensity as a false-color image. A supplied thermal reference enables image comparison."],
];

export default function Architecture() {
  return (
    <main className="mx-auto max-w-4xl px-4 pb-12 pt-24 sm:px-6">
      <h1 className="mb-5 text-3xl font-semibold tracking-tight">Model architecture</h1>
      <ol className="list-decimal divide-y divide-border border-y border-border pl-6 marker:font-mono marker:text-muted-foreground">
        {stages.map(([label, description]) => (
          <li key={label} className="py-4 pl-2">
            <h2 className="text-base font-semibold">{label}</h2>
            <p className="mt-1 max-w-prose text-sm text-muted-foreground">{description}</p>
          </li>
        ))}
      </ol>
    </main>
  );
}
