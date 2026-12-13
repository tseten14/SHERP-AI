// A specific signal tag takes precedence over the broader crossing type.
// Undefined leaves the simulator's proximity match in place.
export function crossingControl(tags: Record<string, string>) {
  const signals = tags["crossing:signals"];
  if (signals === "yes" || signals === "no") return signals === "yes";
  if (tags.crossing === "traffic_signals") return true;
  if (tags.crossing === "uncontrolled") return false;
}
