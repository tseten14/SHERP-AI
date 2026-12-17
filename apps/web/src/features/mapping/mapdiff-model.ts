import tuned from "../../../../../products/mapping/mapdiff-ai/release/checkpoint.json";
import lab from "../../../../../products/mapping/mapdiff-ai/release/lab.json";
import report from "../../../../../products/mapping/mapdiff-ai/release/metrics.json";

export type Marking = "crosswalk" | "lane_boundary";
export type Presence = "both" | "map" | "survey";
export { report };
export const samples = lab.samples;
export const classes = tuned.classes;

// Same two hidden layers, ReLU activations and stable softmax as GeometryChangeNet.
// Python encodes the sample geometries with the serving vectorizer at export time.
// Sample inference stays in the browser.
function forward(weights: typeof tuned.state_dict, input: number[]) {
  function linear(x: number[], matrix: number[][], bias: number[]) {
    return matrix.map((row, i) =>
      row.reduce((sum, w, j) => sum + w * x[j], bias[i]),
    );
  }
  const relu = (x: number) => Math.max(0, x);
  const first = linear(
    input,
    weights["network.0.weight"],
    weights["network.0.bias"],
  ).map(relu);
  const second = linear(
    first,
    weights["network.2.weight"],
    weights["network.2.bias"],
  ).map(relu);
  const logits = linear(
    second,
    weights["network.4.weight"],
    weights["network.4.bias"],
  );
  const peak = Math.max(...logits);
  const exps = logits.map((x) => Math.exp(x - peak));
  const total = exps.reduce((a, b) => a + b, 0);
  return {
    label: classes[logits.indexOf(peak)],
    scores: exps.map((x) => x / total),
  };
}

export function classifySample(
  kind: Marking,
  presence: Presence,
  position: number,
) {
  if (
    tuned.version !== report.model_version ||
    lab.parent_version !== report.parent_version
  )
    throw new Error("MapDiff release files belong to different experiments.");
  const rows = samples[kind];
  const input = presence === "both" ? rows.both[position] : rows[presence];
  if (!input || input.length !== tuned.feature_names.length)
    throw new Error("Invalid sample geometry.");
  return {
    base: forward(lab.base, input),
    tuned: forward(tuned.state_dict, input),
  };
}
