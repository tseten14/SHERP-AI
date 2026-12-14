import type { Map as CityMap } from "maplibre-gl";

const paths = {
  explore: "M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2z M9 3v16m6-14v16",
  layers: "M2 8l10-5 10 5-10 5z M2 12l10 5 10-5 M2 16l10 5 10-5",
  measure: "M3 15L15 3l6 6-12 12z M6 12l2 2m1-5 3 3m0-6 2 2",
  info: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M11 11h1v6h1m-1-10v.5",
  campus: "M2 9l10-5 10 5-10 5z M6 11v6q6 4 12 0v-6 M22 9v7",
  navigation: "M21 3 13 21l-2.5-7.5L3 11z",
  pin: "M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0 M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  swap: "M7 20V4L3 8m4-4 4 4m6-4v16l4-4m-4 4-4-4",
  car: "M4 10l2-5h12l2 5 M4 10h16l2 3v5H2v-5z M4 18v2m16-2v2M5 14h2m10 0h2",
  truck: "M2 17V5h12v12H8m-4 0H2 M14 9h5l3 5v3h-2m-4 0h-2 M8 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M20 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
  walk: "M16 4a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M6 13l1-4 5-2 3 4 4 1 M12 7l-2 7 5 3 1 5 M10 14l-2 5-4 2",
  cycle: "M9 16a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M23 16a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M5 16l4-8h7l-5 8H5 M11 16 8 6H6 M19 16l-4-12h3",
  fit: "M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5 M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  check: "M4 12l5 5L20 6",
  search: "M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0 M16 16l5 5",
  panel:
    "M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2 M9 4v16",
  reset: "M8 20a8.9 8.9 0 1 0-4-11 M3 4v6h6",
  left: "M8 4L3 9l5 5 M3 9h11a7 7 0 0 1 0 14",
  right: "M16 4l5 5-5 5 M21 9H10a7 7 0 0 0 0 14",
  tilt: "M3 14l9-4 9 4-9 5z M9 6l3-3 3 3",
  save: "M6 4q0-1 1-1h10q1 0 1 1v17l-6-4-6 4z",
  park: "M12 2l-6 8h3l-5 7h16l-5-7h3z M12 17v5",
  museum: "M3 8l9-5 9 5z M6 11v6m6-6v6m6-6v6M3 20h18",
  health: "M9 3h6v6h6v6h-6v6H9v-6H3V9h6z",
  bed: "M3 5v14m18 0v-7a3 3 0 0 0-3-3h-6v6 M3 15h18 M9 10a1.6 1.6 0 1 1-3.2 0 1.6 1.6 0 1 1 3.2 0",
  star: "M12 2l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z",
  food: "M5 3v5q0 3 3 3t3-3V3 M8 3v18 M19 21V3q-5 2-4 11h4",
  shop: "M5 8h14l1 13H4z M9 10V6a3 3 0 0 1 6 0v4",
  stadium: "M3 9c0-6 18-6 18 0s-18 6-18 0 M3 9l2 8q7 5 14 0l2-8 M9 14v5m6-5v5",
  city: "M3 21V8h7v13m0-18h9v18M7 12v1m0 3v1m7-10h1m-1 4h1m-1 4h1M2 21h20",
};
export function MapIcon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.85"
    >
      <path d={paths[name]} />
    </svg>
  );
}

const badges = {
  park: "#31a454",
  campus: "#426ed6",
  museum: "#9055ce",
  health: "#e14a61",
  bed: "#815cc7",
  star: "#bb5f9d",
  food: "#e78015",
  shop: "#287dd8",
  stadium: "#26865a",
};

export function exploreBadges(map: CityMap) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 48;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  for (const [key, color] of Object.entries(badges)) {
    const id = "badge-" + key;
    if (map.hasImage(id)) continue;
    ctx.clearRect(0, 0, 48, 48);
    ctx.fillStyle = color;
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(24, 24, 21.5, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();
    ctx.save();
    ctx.translate(8.4, 8.4);
    ctx.scale(1.3, 1.3);
    ctx.lineWidth = 2.3;
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.stroke(new Path2D(paths[key as keyof typeof badges]));
    ctx.restore();
    map.addImage(id, ctx.getImageData(0, 0, 48, 48), { pixelRatio: 2 });
  }
}
