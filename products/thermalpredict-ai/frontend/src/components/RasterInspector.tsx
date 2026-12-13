import { useEffect, useState } from "react";
import type { PredictOutput } from "@/api/predict";

type Raster = NonNullable<PredictOutput["raster"]>;

export function RasterInspector({ raster, encoded }: { raster: Raster; encoded: string }) {
  const [context, setContext] = useState<CanvasRenderingContext2D | null>(null);
  const [x, setX] = useState(0);
  const [y, setY] = useState(0);
  useEffect(() => {
    let active = true;
    setContext(null);
    setX(0);
    setY(0);
    const image = new Image();
    image.onload = () => {
      if (!active || image.width !== raster.width || image.height !== raster.height) return;
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx?.drawImage(image, 0, 0);
      setContext(ctx);
    };
    image.src = `data:image/png;base64,${encoded}`;
    return () => { active = false; };
  }, [encoded, raster.width, raster.height]);
  const value = context?.getImageData(x, y, 1, 1).data[0];
  function selectPeak() {
    if (!context) return;
    // Scan rows only on demand. A full RGBA copy can dwarf the PNG for large scenes.
    let peak = -1;
    let column = 0;
    let row = 0;
    for (let j = 0; j < raster.height && peak < 255; j++) {
      const data = context.getImageData(0, j, raster.width, 1).data;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] > peak) {
          peak = data[i];
          column = i / 4;
          row = j;
        }
      }
    }
    setX(column);
    setY(row);
  }
  return (
    <section aria-label="Inspect predicted intensity" className="mt-3 space-y-2 border-t border-border pt-3 text-sm">
      <h3 className="font-semibold">Inspect predicted intensity</h3>
      <div className="flex flex-wrap items-end gap-3">
        {([["Column", x, raster.width, setX], ["Row", y, raster.height, setY]] as const).map(
          ([label, coordinate, dimension, setCoordinate]) => (
            <label key={label} className="grid gap-1">{label}
              <input type="number" min={0} max={dimension - 1} value={coordinate}
                onChange={event => setCoordinate(Math.max(0, Math.min(dimension - 1, Math.trunc(Number(event.target.value) || 0))))}
                className="w-20 rounded border border-border bg-background p-1 font-mono" />
            </label>
          ))}
        <output aria-live="polite" className="py-1 font-mono">
          {value == null ? "Intensity unavailable" : `${value} / 255`}
        </output>
        <button type="button" className="min-h-9 rounded border border-border px-2 text-primary disabled:opacity-50"
          onClick={selectPeak} disabled={!context}>Locate peak</button>
      </div>
      {value != null && <div className="flex max-w-64 items-center gap-2 font-mono text-xs text-muted-foreground">
        <span>0</span><meter className="w-full" min={0} max={255} value={value} aria-label="Selected predicted intensity, 0 to 255" /><span>255</span>
      </div>}
      <p className="text-xs text-muted-foreground">
        {raster.width} × {raster.height} px · {raster.model} · {raster.grid_size} × {raster.grid_size} model input.
        {" "}Color rendering uses {raster.colormap} ({raster.display_stretch}). The inspector reads the underlying 8-bit prediction.
      </p>
    </section>
  );
}
