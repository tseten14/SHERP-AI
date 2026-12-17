import { useEffect, useState, useRef } from "react";
import L from "leaflet";
import { fetchDatedTile, FIRST_MODIS_DATE, MODIS_PRODUCT_URL, utcDate, validComparisonDates } from "@/lib/datedImagery";

type TileState = "pending" | "visible" | "missing";

class CompositeLayer extends L.GridLayer {
  constructor(private date: string, private tiles: WeakMap<HTMLElement, AbortController>) {
    super({ minZoom: 0, maxZoom: 9, keepBuffer: 0, attribution: "NASA GIBS / Terra MODIS" });
  }

  createTile(coords: L.Coords, done: L.DoneCallback) {
    const tile = document.createElement("canvas");
    tile.width = tile.height = 256;
    tile.dataset.tile = `${coords.z}/${coords.x}/${coords.y}`;
    tile.dataset.coverage = "pending" satisfies TileState;
    const controller = new AbortController();
    this.tiles.set(tile, controller);
    void fetchDatedTile(this.date, coords.z, coords.x, coords.y, controller.signal)
      .then(bitmap => {
        try {
          if (controller.signal.aborted) return;
          const ctx = tile.getContext("2d", { willReadFrequently: true });
          if (!ctx) throw new Error("Image canvas unavailable");
          ctx.drawImage(bitmap, 0, 0);
          const pixels = ctx.getImageData(0, 0, 256, 256).data;
          // GIBS also returns black JPEG tiles in places without a daylight observation.
          const hasImagery = pixels.some((value, index) => index % 4 !== 3 && value !== 0);
          tile.dataset.coverage = hasImagery ? "visible" : "missing";
          done(undefined, tile);
        } finally {
          bitmap.close();
        }
      }).catch(() => {
        if (controller.signal.aborted) return;
        tile.dataset.coverage = "missing";
        done(new Error("No imagery available for this tile"), tile);
      });
    return tile;
  }
}

export function DatedImagery({ map }: { map: L.Map }) {
  const imagery = useRef<CompositeLayer | null>(null);
  const [opacity, setOpacity] = useState(100);
  const [before, setBefore] = useState(() => utcDate(8));
  const [after, setAfter] = useState(() => utcDate(1));
  const [active, setActive] = useState<"before" | "after">("before");
  const [status, setStatus] = useState({ date: "", message: "" });
  const valid = validComparisonDates(before, after);
  const date = active === "before" ? before : after;

  useEffect(() => {
    const previousMax = map.options.maxZoom;
    const previousZoom = map.getZoom();
    const limitZoom = () => {
      if (map.getZoom() > 9) map.setZoom(9, { animate: false });
    };
    // Leaflet can ignore a zoom change until an active zoom animation finishes.
    map.on("zoomend", limitZoom);
    limitZoom();
    map.setMaxZoom(9);
    return () => {
      map.off("zoomend", limitZoom);
      map.setMaxZoom(previousMax ?? 21);
      map.setZoom(previousZoom, { animate: false });
    };
  }, [map]);

  useEffect(() => {
    if (!valid) return;
    const setCoverage = (message: string) => setStatus({ date, message });
    setCoverage("Loading dated imagery…");
    const tiles = new WeakMap<HTMLElement, AbortController>();
    const layer = new CompositeLayer(date, tiles);
    imagery.current = layer;
    const report = () => {
      const container = layer.getContainer();
      if (!container) return;
      const viewport = map.getContainer().getBoundingClientRect();
      const states = Array.from(container.querySelectorAll<HTMLElement>("[data-coverage]")).filter(tile => {
        const bounds = tile.getBoundingClientRect();
        return bounds.right > viewport.left && bounds.left < viewport.right &&
          bounds.bottom > viewport.top && bounds.top < viewport.bottom;
      }).map(tile => tile.dataset.coverage);
      if (!states.length || states.includes("pending")) setCoverage("Loading dated imagery…");
      else if (!states.includes("visible")) setCoverage("Imagery unavailable for this date and area.");
      else setCoverage(states.includes("missing") ? "Partial coverage in this view." : "Dated imagery loaded.");
    };
    layer.on("tileunload", event => tiles.get(event.tile)?.abort());
    layer.on("load", report);
    layer.on("loading", () => setCoverage("Loading dated imagery…"));
    layer.addTo(map);
    map.on("moveend", report);
    return () => { imagery.current = null; map.off("moveend", report); layer.remove(); layer.off(); };
  }, [map, date, valid]);

  // Opacity changes reuse decoded tiles, avoiding a new request per slider step.
  useEffect(() => { imagery.current?.setOpacity(opacity / 100); }, [opacity, date, valid, map]);

  return <section aria-label="Imagery comparison" className="space-y-2 border-t border-border pt-2 text-xs">
    <div className="flex flex-wrap items-end gap-2">
      {([["before", "Before", before, setBefore], ["after", "After", after, setAfter]] as const).map(
        ([key, label, value, setValue]) => <label key={key} className="grid gap-1">
          {label} date (UTC)
          <input type="date" value={value} min={FIRST_MODIS_DATE} max={utcDate()} onChange={event => setValue(event.target.value)}
            className="min-w-0 rounded border border-border bg-background px-1 py-1" />
        </label>)}
      <div className="flex gap-1" role="group" aria-label="Visible acquisition">
        {(["before", "after"] as const).map(key => <button key={key} type="button" aria-pressed={active === key}
          onClick={() => setActive(key)} className="rounded border border-border px-2 py-1.5 aria-pressed:bg-primary aria-pressed:text-primary-foreground">
          {key === "before" ? "Show before" : "Show after"}
        </button>)}
      </div>
    </div>
    <label className="flex items-center gap-2">
      Imagery opacity
      <input type="range" className="w-32 accent-primary" value={opacity} disabled={!valid}
        min="0" max="100" step="5" onChange={event => setOpacity(Number(event.target.value))} />
      <span className="font-mono">{opacity}%</span>
    </label>
    <p><a href={MODIS_PRODUCT_URL} className="underline">NASA GIBS · Terra MODIS true color</a> · Daily composite · 250 m display pixels at the equator. Building footprints are below this scale.</p>
    <p role="status">{valid ? `${date} · ${status.date === date ? status.message : "Loading dated imagery…"}` : "Choose two valid dates with Before earlier than After."}</p>
  </section>;
}
