import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import {
  cellCenter,
  qualityLabel,
  readCell,
  snapshot,
  type Layer,
} from "@/data/observed-temperature";
import "./observed-thermal.css";

const absolute = {
  cuts: [23, 26, 29, 32],
  colors: ["#eee8cf", "#e8c284", "#d89555", "#ac613c", "#733e36"],
  labels: ["<23", "23–<26", "26–<29", "29–<32", "≥32"],
};
const change = {
  cuts: [-3, -1, 1, 3],
  colors: ["#356a83", "#84afbd", "#ece8d8", "#d29c70", "#a25137"],
  labels: ["<−3", "−3–<−1", "−1–<1", "1–<3", "≥3"],
};
const layers: { key: Layer; title: string }[] = [
  { key: "first", title: "Earlier" },
  { key: "second", title: "Later" },
  { key: "difference", title: "Change" },
];
const show = (value: number | null, signed = false) =>
  value === null
    ? "Masked"
    : (signed && value > 0 ? "+" : "") + value.toFixed(1) + " °C";
const dateRange = (s: (typeof snapshot.composites)[number]) =>
  s.start + " – " + s.end;
const { ncols, nrows } = snapshot.grid;

export function ObservedThermal() {
  const [earlier, setEarlier] = useState(0),
    [later, setLater] = useState(1);
  const [layer, setLayer] = useState<Layer>("first");
  const [includeOther, setIncludeOther] = useState(false);
  const first = snapshot.composites[earlier],
    second = snapshot.composites[later];
  const cells = useMemo(() => first.LST_Day_1km.map((_, i) => readCell(first, second, i, includeOther)), [first, second, includeOther]);
  const [selected, setSelected] = useState(() =>
    Math.max(
      0,
      first.QC_Day.findIndex((q, i) => q === 0 && second.QC_Day[i] === 0),
    ),
  );
  const buttons = useRef<HTMLDivElement>(null);
  const point = cellCenter(selected),
    row = Math.floor(selected / ncols),
    col = selected % ncols;
  const scale = layer === "difference" ? change : absolute;
  function move(event: KeyboardEvent<HTMLButtonElement>, i: number) {
    const column = i % ncols,
      line = Math.floor(i / ncols);
    let next = i;
    switch (event.key) {
      case "ArrowUp":
        next = Math.max(0, line - 1) * ncols + column;
        break;
      case "ArrowDown":
        next = Math.min(nrows - 1, line + 1) * ncols + column;
        break;
      case "ArrowLeft":
        next = line * ncols + Math.max(0, column - 1);
        break;
      case "ArrowRight":
        next = line * ncols + Math.min(ncols - 1, column + 1);
        break;
      case "Home":
        next = event.ctrlKey ? 0 : line * ncols;
        break;
      case "End":
        next = event.ctrlKey ? cells.length - 1 : line * ncols + ncols - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    setSelected(next);
    buttons.current?.querySelectorAll("button")[next]?.focus();
  }
  return (
    <section
      className="observed-thermal"
      aria-labelledby="observed-scene-title"
    >
      <header className="obs-title">
        <div>
          <h2 id="observed-scene-title">
            Ann Arbor · daytime surface temperature
          </h2>
          <p>
            Terra MODIS · eight-day satellite composites · nominal 1 km pixels
          </p>
        </div>
        <span className="obs-source-id">Tile h11v04</span>
      </header>
      <div className="obs-controls">
        <label>
          Earlier composite
          <select
            value={earlier}
            onChange={(e) => setEarlier(Number(e.target.value))}
          >
            {snapshot.composites.map((s, i) => (
              <option key={s.start} value={i} disabled={i >= later}>
                {dateRange(s)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Later composite
          <select
            value={later}
            onChange={(e) => setLater(Number(e.target.value))}
          >
            {snapshot.composites.map((s, i) => (
              <option key={s.start} value={i} disabled={i <= earlier}>
                {dateRange(s)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Quality filter
          <select
            value={includeOther ? "produced" : "good"}
            onChange={(e) => setIncludeOther(e.target.value === "produced")}
          >
            <option value="good">Good retrievals</option>
            <option value="produced">All produced retrievals</option>
          </select>
        </label>
      </div>
      <div className="obs-workbench">
        <div>
          <div className="obs-views" role="group" aria-label="Displayed raster">
            {layers.map((item) => (
              <button
                type="button"
                key={item.key}
                aria-pressed={item.key === layer}
                onClick={() => setLayer(item.key)}
              >
                {item.title}
              </button>
            ))}
          </div>
          <div
            className="obs-grid"
            ref={buttons}
            role="group"
            aria-label="MODIS raster cells"
            aria-describedby="raster-instructions"
          >
            {cells.map((cell, i) => {
              const value = cell[layer];
              const bucket =
                value === null
                  ? 0
                  : scale.cuts.filter((v) => value >= v).length;
              return (
                <button
                  type="button"
                  key={i}
                  tabIndex={i === selected ? 0 : -1}
                  aria-pressed={i === selected}
                  aria-label={`Row ${Math.floor(i / ncols) + 1}, column ${(i % ncols) + 1}, ${show(value)}`}
                  className={value === null ? "obs-masked" : undefined}
                  style={
                    value === null
                      ? undefined
                      : { backgroundColor: scale.colors[bucket] }
                  }
                  onKeyDown={(e) => move(e, i)}
                  onClick={() => setSelected(i)}
                />
              );
            })}
          </div>
          <p id="raster-instructions">
            Select a cell or use the arrow keys. Rows run north to south on the
            native grid.
          </p>
          <div
            className="obs-legend"
            aria-label="Temperature legend"
            role="group"
          >
            <strong>
              {layer === "difference"
                ? "Later minus earlier (°C)"
                : "Surface temperature (°C)"}
            </strong>
            {scale.colors.map((color, i) => (
              <span className="obs-legend-bin" key={color}>
                <i style={{ background: color }} />
                {scale.labels[i]}
              </span>
            ))}
            <span className="obs-legend-bin">
              <i className="obs-masked" />
              Masked
            </span>
          </div>
        </div>
        <aside aria-label="Observed cell details" className="obs-inspector">
          <h3>
            Cell {row + 1}, {col + 1}
          </h3>
          <p>
            Center · {point.lat.toFixed(4)}°, {point.lon.toFixed(4)}°
          </p>
          <dl>
            {[first, second].map((s, i) => (
              <div key={s.start}>
                <dt>{dateRange(s)}</dt>
                <dd>
                  {show(i ? cells[selected].second : cells[selected].first)}
                </dd>
                <dd className="obs-qc"><small>
                  QC {s.QC_Day[selected]} · {qualityLabel(s.QC_Day[selected])}
                </small></dd>
              </div>
            ))}
            <div>
              <dt>Change</dt>
              <dd>{show(cells[selected].difference, true)}</dd>
            </div>
          </dl>
          <p>
            {cells.filter((cell) => cell[layer] !== null).length} of{" "}
            {cells.length} cells pass the current display filter.
          </p>
        </aside>
      </div>
      <details className="obs-source">
        <summary>Observation sources and quality</summary>
        <p>
          MOD11A2 averages daytime satellite surface-temperature retrievals
          within each eight-day period. These values describe land surfaces. Air
          temperature and calibrated per-cell uncertainty are unavailable.
        </p>
        <p>
          Good retrievals require bits 0–3 of QC_Day to be zero. All produced
          retrievals include mandatory quality codes 0 and 1. Both modes exclude
          fill values. Change requires valid samples on both dates. Product
          error classes are categorical quality indicators.
        </p>
        <p>
          MODIS Sinusoidal grid · {snapshot.grid.cellsize.toFixed(2)} m native
          spacing. Digital numbers × 0.02 yield kelvin. Subtract 273.15 for °C.
        </p>
        <p>
          Archived {snapshot.retrievedAt.slice(0, 10)} UTC ·{" "}
          <a href={snapshot.documentation}>NASA product documentation</a> ·{" "}
          <a href={snapshot.bandMetadata}>ORNL band metadata</a>
        </p>
        <p>Granule processing dates · {first.processedAt.slice(0,10)} and {second.processedAt.slice(0,10)} UTC.</p>
        {snapshot.sources.map((source) => (
          <p key={source.band}>
            <a href={source.url}>{source.band} source</a> ·{" "}
            <a
              download
              href={
                import.meta.env.BASE_URL + "observations/mod11a2/" + source.file
              }
            >
              Archived JSON
            </a>
            <small>SHA-256 {source.sha256}</small>
          </p>
        ))}
      </details>
    </section>
  );
}
