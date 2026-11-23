import { socialImage } from "@/lib/social-image";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "SHERP-AI, geospatial and energy-data studio";

export default function OpenGraphImage() {
  return socialImage(
    "Better maps start with evidence.",
    "Geospatial & energy-data studio",
  );
}
