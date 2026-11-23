export type ReviewState = "pending" | "confirmed" | "rejected";

export type FootprintFeature = {
  id: string;
  geometry: GeoJSON.Geometry;
  source: "reference" | "model" | "human";
  reviewState?: ReviewState;
};

export function colorForFeature(feature: FootprintFeature): string {
  if (feature.source === "reference") return "#176B67";
  if (feature.reviewState === "confirmed") return "#A84D19";
  if (feature.reviewState === "rejected") return "#627783";
  return "#E29A45";
}
