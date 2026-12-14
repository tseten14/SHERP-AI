/* Project source lights and their click targets using the same map camera. */
import type { CustomLayerInterface, Map as GLMap, MercatorCoordinate } from "maplibre-gl";
import type { MapSourcePoint } from "@/lib/api";

const colors: Record<string, string> = {
  power: "#ff755e", transportation: "#43d4ff", agriculture: "#c4ed63",
  "forestry-and-land-use": "#44e3a6", manufacturing: "#b09aff",
  "fossil-fuel-operations": "#ffbe46", buildings: "#ff92d2",
  waste: "#66a1ff", "mineral-extraction": "#ff9853", "fluorinated-gases": "#81edea",
};

export const sectorLight = (sector: string) => colors[sector] ?? "#bcd2e6";

// A fixed scale across years, countries and filters. The logarithm keeps
// small sources legible next to large regional estimates.
export function beaconSize(mt: number | null) {
  return mt == null || mt <= 0 ? 0 : Math.log1p(mt * 10);
}

export function netEmissions(points: MapSourcePoint[]) {
  if (!points.length || points.some(p => p.mtco2e == null)) return null;
  return points.reduce((sum, p) => sum + p.mtco2e, 0);
}

export function label(value: string) {
  return value.replace(/[-_]+/g, " ").replace(/^./, c => c.toUpperCase());
}

export function amount(mt: number | null) {
  if (mt == null) return "Unavailable";
  const magnitude = Math.abs(mt);
  if (magnitude >= 1) return mt.toLocaleString("en-US", { maximumFractionDigits: 2 }) + " Mt";
  if (magnitude >= 0.001) return (mt * 1000).toFixed(1) + " kt";
  return (mt * 1e6).toFixed(0) + " t";
}

type Hit = { x: number; y: number; top: number; radius: number; point: MapSourcePoint };

export function pickSource(hits: Hit[], x: number, y: number) {
  let best: Hit | undefined;
  let distance = Infinity;
  for (const hit of hits) {
    const d = Math.hypot(hit.x - x, Math.max(hit.top - y, y - hit.y, 0));
    if (d <= Math.max(6, hit.radius) && d <= distance) {
      best = hit;
      distance = d;
    }
  }
  return best?.point ?? null;
}

export interface BeaconState {
  points: MapSourcePoint[];
  selected: MapSourcePoint | null;
  highlight: string | null;
}

// A MapLibre custom layer supplies the exact camera transform. Drawing into
// a transparent overlay keeps the labels and light trails above terrain.
export function createBeacons(map: GLMap, canvas: HTMLCanvasElement, mercator: typeof MercatorCoordinate) {
  const ctx = canvas.getContext("2d")!;
  const hits: Hit[] = [];
  let records: { point: MapSourcePoint; coordinate: MercatorCoordinate; size: number }[] = [];
  let state: BeaconState = { points: [], selected: null, highlight: null };
  const layer: CustomLayerInterface = {
    id: "emission-lights", type: "custom", renderingMode: "3d",
    render(_, { defaultProjectionData }) {
      const m = defaultProjectionData.mainMatrix;
      const { clientWidth: w, clientHeight: h } = canvas;
      const ratio = map.getPixelRatio();
      if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
        canvas.width = Math.round(w * ratio);
        canvas.height = Math.round(h * ratio);
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      }
      ctx.clearRect(0, 0, w, h);
      hits.length = 0;
      const world = 512 * 2 ** map.getZoom();
      const center = (map.getCenter().lng + 180) / 360;
      const flat = map.getPitch() < 2;
      const scale = Math.min(1, w / 820, h / 600);
      const thickness = Math.max(0.62, scale);
      for (const { point, coordinate, size } of records) {
        const x = coordinate.x + Math.round(center - coordinate.x);
        const y = coordinate.y;
        const depth = m[3] * x + m[7] * y + m[15];
        const horizontal = m[0] * x + m[4] * y + m[12];
        const vertical = m[1] * x + m[5] * y + m[13];
        if (depth <= 0 || Math.abs(horizontal) > depth * 1.15 || Math.abs(vertical) > depth * 1.8) continue;
        const z = map.getZoom() < 6 ? 0 :
          (map.queryTerrainElevation([point.lng, point.lat]) ?? 0) * coordinate.meterInMercatorCoordinateUnits();
        const height = !flat && size ? (5 + 24 * size) * scale / world : 0;
        const screenY = (alt: number) => (1 - (vertical + m[9] * alt) / (depth + m[11] * alt)) * h / 2;
        const px = (1 + (horizontal + m[8] * z) / (depth + m[11] * z)) * w / 2;
        const py = screenY(z);
        const top = screenY(z + height);
        if (py < -20 || top > h + 20) continue;
        const radius = (flat ? 3 + size * 1.7 : 2 + size * 0.42) * thickness;
        hits.push({ x: px, y: py, top, radius, point });
      }
      for (const hit of hits) {
        const { point, x, y, top, radius: r } = hit;
        const selected = point === state.selected;
        const color = sectorLight(point.sector);
        const dim = !selected && (state.selected || (state.highlight && state.highlight !== point.sector));
        ctx.globalAlpha = dim ? 0.1 : 0.85;
        ctx.fillStyle = ctx.strokeStyle = color;
        if (y - top > 1) {
          ctx.globalAlpha = dim ? 0.04 : 0.15;
          ctx.fillRect(x - r, top, 2 * r, y - top);
          ctx.beginPath();
          ctx.ellipse(x, y, r * 2, r, 0, 0, 2 * Math.PI);
          ctx.fill();
          ctx.globalAlpha = dim ? 0.1 : 0.9;
          ctx.fillRect(x - 0.85 * thickness, top, 1.7 * thickness, y - top);
        }
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        if (point.mtco2e == null) ctx.rect(x - 3, y - 3, 6, 6);
        else ctx.arc(x, top, r, 0, Math.PI * 2);
        if (point.mtco2e == null || point.mtco2e < 0) ctx.stroke();
        else {
          ctx.fill();
          if (!flat && !dim && r > 3) {
            ctx.fillStyle = "#fff";
            ctx.fillRect(x - 1, top - 1, 2, 2);
          }
        }
        if (selected) {
          ctx.strokeStyle = "#fff";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(x, top, r + 5, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    },
  };
  return {
    layer,
    pick: (p: { x: number; y: number }) => pickSource(hits, p.x, p.y),
    update(next: BeaconState) {
      if (state.points !== next.points) {
        records = next.points.map(point => ({
          point, coordinate: mercator.fromLngLat([point.lng, point.lat]), size: beaconSize(point.mtco2e),
        }));
        hits.length = 0;
      }
      state = next;
      map.triggerRepaint();
    },
  };
}
