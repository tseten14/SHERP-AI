import type { Media } from "./model";

export const models = {
  depth: "Depth Anything 3",
  wan: "Wan 2.2 5B",
  ltx23: "LTX-2.3 Q4",
  ltx25: "LTX-2.5",
  hunyuan: "HunyuanVideo 1.5",
};
export type Model = keyof typeof models;
export const motions = {
  push: "Slow push-in",
  slide: "Side glide",
  rise: "Vertical crane",
  reveal: "Drone reveal",
};
export const looks = {
  original: "Original light",
  gold: "Golden hour",
  night: "Day to night",
  warm: "Warm interior",
  winter: "Winter light",
  stage: "Virtual staging",
  sofa: "Sofa placement",
  renovate: "Renovation",
};
export const needsDiffusion = (look: string) =>
  ["stage", "sofa", "renovate"].includes(look);
export function selectModel(request: string, look: string, available: Model[]) {
  const choices = available.filter(
    (m) => m !== "depth" || !needsDiffusion(look),
  );
  return request === "auto" ? choices[0] : choices.find((m) => m === request);
}
export function inputs(media: Media) {
  if (!media.allowVisualization) return [];
  const photos = media.photos
    .filter((p) => p.kind === "photo")
    .map((p) => ({ url: p.url, name: p.caption }));
  const rooms = [media, ...media.units].flatMap((t) =>
    t.rooms
      .filter((r) => !r.panorama)
      .map((r) => ({
        url: r.image,
        name: ("name" in t ? t.name + " · " : "") + r.name,
      })),
  );
  return [...photos, ...rooms];
}
export type Job = {
  id: string;
  model: Model;
  progress: number;
  state: "running" | "ready" | "failed" | "cancelled";
  cached?: boolean;
};
