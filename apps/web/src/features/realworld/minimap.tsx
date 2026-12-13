import { useEffect, useMemo, useRef, useState } from "react";
import { frame, type Coord } from "./geo";
import { PlaceLabels } from "./place-labels";
import {
  declutter, labelHalfHeight, labelHalfWidth, type ScenePlace, type ScreenPlace,
} from "./places";
import type { TraceSample } from "./session-trace";
import type { Snapshot } from "./explorer";
import type { World } from "./world.worker";
import type { Snapshot as MapSnapshot } from "@/features/mapping/data";
import { overlayPaths } from "./geodata-overlay";

const pixels = 700;

export function Minimap({
  world,
  position,
  route,
  recording,
  replayIndex,
  geodataOverlay,
  recenter,
  pick,
  onPlace,
}: {
  world: World;
  position?: Snapshot;
  route: Coord[];
  recording: TraceSample[];
  replayIndex: number;
  geodataOverlay?: MapSnapshot;
  recenter: () => void;
  pick?: (at: Coord) => void;
  onPlace: (item: ScenePlace) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(182);
  useEffect(() => {
    const node = canvas.current!;
    const observer = new ResizeObserver(([entry]) =>
      setWidth(entry.contentRect.width),
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const [zoom, setZoom] = useState(1);
  const [headingUp, setHeadingUp] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const project = useMemo(() => frame(world.center), [world]);
  const versionPaths = useMemo(
    () =>
      geodataOverlay ? overlayPaths(geodataOverlay, project.toLocal) : null,
    [geodataOverlay, project],
  );
  const track = useMemo(() => route.map(project.toLocal), [route, project]);
  const recorded = useMemo(
    () => recording.map((s) => project.toLocal(s.at)),
    [recording, project],
  );
  const base = useMemo(() => {
    const base = document.createElement("canvas");
    base.width = base.height = pixels;
    const c = base.getContext("2d")!;
    c.fillStyle = "#243b38";
    c.fillRect(0, 0, pixels, pixels);
    const scale = pixels / (world.radius * 2);
    c.translate(pixels / 2, pixels / 2);
    c.scale(scale, scale);
    for (const drive of [false, true]) {
      c.beginPath();
      for (const road of world.roads) {
        if (road.drive !== drive) continue;
        road.points.forEach(([x, z], i) =>
          i ? c.lineTo(x, z) : c.moveTo(x, z),
        );
      }
      c.lineWidth = Math.max((drive ? 1.85 : 0.8) / scale, drive ? 5 : 1.6);
      c.strokeStyle = drive ? "#829391" : "#456159";
      c.stroke();
    }
    return base;
  }, [world]);
  const [x, z] = position ? project.toLocal(position.at) : [0, 0];
  const bearing = ((position?.heading ?? 0) * Math.PI) / 180;
  const theta = headingUp ? -bearing : 0;
  const scale = (pixels * zoom) / (world.radius * 2);
  const backingPixels = Math.max(
    1,
    Math.min(pixels, Math.ceil(width * (globalThis.devicePixelRatio || 1))),
  );

  useEffect(() => {
    const c = canvas.current?.getContext("2d");
    if (!c) return;
    const ratio = backingPixels / pixels;
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.save();
    c.fillStyle = "#152926";
    c.fillRect(0, 0, pixels, pixels);
    c.translate(pixels / 2, pixels / 2);
    c.rotate(theta);
    c.scale(scale, scale);
    c.translate(-x, -z);
    c.drawImage(
      base,
      -world.radius,
      -world.radius,
      world.radius * 2,
      world.radius * 2,
    );
    if (versionPaths) {
      c.strokeStyle = "#ffae68";
      c.lineWidth = 4 / scale;
      c.stroke(versionPaths.lines);
      c.beginPath();
      for (const [u, v] of versionPaths.points) {
        c.moveTo(u + 6 / scale, v);
        c.arc(u, v, 6 / scale, 0, Math.PI * 2);
      }
      c.fillStyle = "#ffae68";
      c.fill();
    }
    if (track.length) {
      c.beginPath();
      track.forEach(([u, v], i) => (i ? c.lineTo(u, v) : c.moveTo(u, v)));
      c.strokeStyle = "#d2f572";
      c.lineWidth = 7 / scale;
      c.lineJoin = c.lineCap = "round";
      c.stroke();
      c.beginPath();
      c.arc(track.at(-1)![0], track.at(-1)![1], 12 / scale, 0, Math.PI * 2);
      c.fillStyle = "#fbdf9a";
      c.fill();
    }
    if (recorded.length) {
      c.strokeStyle = "#63dbea";
      c.fillStyle = "#63dbea";
      c.lineWidth = 6 / scale;
      c.beginPath();
      recorded.forEach(([u, v], i) => (i ? c.lineTo(u, v) : c.moveTo(u, v)));
      c.stroke();
      const sample = recorded[replayIndex];
      if (sample) {
        c.beginPath();
        c.arc(...sample, 12 / scale, 0, Math.PI * 2);
        c.fill();
      }
    }
    c.translate(x, z);
    c.rotate(bearing);
    c.beginPath();
    c.moveTo(0, -18 / scale);
    c.lineTo(12 / scale, 13 / scale);
    c.lineTo(0, 7 / scale);
    c.lineTo(-12 / scale, 13 / scale);
    c.closePath();
    c.fillStyle = "#daf978";
    c.fill();
    c.lineWidth = 3 / scale;
    c.strokeStyle = "#152521";
    c.stroke();
    c.restore();
  }, [
    base,
    backingPixels,
    bearing,
    scale,
    theta,
    track,
    versionPaths,
    world.radius,
    x,
    z,
    recorded,
    replayIndex,
  ]);

  const labels = useMemo(() => {
    const mid = width / 2;
    const compassHeight = 31;
    const cos = Math.cos(theta) * scale * width / pixels;
    const sin = Math.sin(theta) * scale * width / pixels;
    const candidates: ScreenPlace[] = [];
    // Reject labels outside the canvas or under the compass before allocating
    // and sorting candidates. A 5 km pack can have over 13,000 places.
    for (const item of world.places) {
      if (item.kind === "street" || (!expanded && item.rank < 28)) continue;
      const dx = item.x - x, dz = item.z - z;
      const py = mid + dx * sin + dz * cos;
      if (py < compassHeight + labelHalfHeight || py > width - labelHalfHeight) continue;
      const px = mid + dx * cos - dz * sin;
      const half = labelHalfWidth(item);
      if (px < half || px > width - half) continue;
      candidates.push({ item, x: px, y: py, distance: Math.sqrt(dx * dx + dz * dz) });
    }
    candidates.sort((a, b) =>
      b.item.rank - b.distance / 10 - (a.item.rank - a.distance / 10),
    );
    return declutter(
      candidates, width, width, expanded ? 10 : 4,
      [
        { l: 0, t: 0, r: width, b: compassHeight },
        { l: width - 88, t: width - 31, r: width, b: width },
        { l: mid - 8, t: mid - 8, r: mid + 8, b: mid + 8 },
      ],
      track.map(([u, v]) => [
        mid + (u - x) * cos - (v - z) * sin,
        mid + (u - x) * sin + (v - z) * cos,
      ]),
    );
  }, [world.places, width, theta, scale, expanded, x, z, track]);
  return (
    <aside
      className={"rw-minimap" + (expanded ? " rw-minimap-expanded" : "")}
      aria-label="Location minimap"
    >
      <div className="rw-minimap-top">
        <span>
          <i style={{ transform: "rotate(" + theta + "rad)" }}>▲</i> N
        </span>
        <button
          aria-label={headingUp ? "Switch to north up" : "Switch to heading up"}
          onClick={() => setHeadingUp(!headingUp)}
        >
          {headingUp ? "North up" : "Heading up"}
        </button>
        <button
          aria-label={expanded ? "Shrink minimap" : "Expand minimap"}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "↙" : "↗"}
        </button>
      </div>
      <canvas
        width={backingPixels}
        height={backingPixels}
        ref={canvas}
        aria-label={
          geodataOverlay
            ? "Roads, GeoData overlay, and your current position"
            : "Roads and your current position"
        }
        data-geodata-version={geodataOverlay?.version_id}
        title={pick ? "Click to set a geographic point" : undefined}
        onClick={(event) => {
          if (!pick) return;
          const bounds = event.currentTarget.getBoundingClientRect();
          const dx =
            (((event.clientX - bounds.left) / bounds.width - 0.5) * pixels) /
            scale;
          const dz =
            (((event.clientY - bounds.top) / bounds.height - 0.5) * pixels) /
            scale;
          const tx = x + dx * Math.cos(theta) + dz * Math.sin(theta);
          const tz = z - dx * Math.sin(theta) + dz * Math.cos(theta);
          if (Math.max(Math.abs(tx), Math.abs(tz)) <= world.radius)
            pick(project.toGeo(tx, tz));
        }}
      />
      <PlaceLabels labels={labels} onPick={onPlace} mini />
      <div className="rw-minimap-bottom">
        <button aria-label="Recenter scene" onClick={recenter}>
          ⌖
        </button>
        <button
          aria-label="Zoom out minimap"
          disabled={zoom <= 1}
          onClick={() => setZoom(Math.max(1, zoom / 1.4))}
        >
          −
        </button>
        <button
          aria-label="Zoom in minimap"
          disabled={zoom >= 4}
          onClick={() => setZoom(Math.min(4, zoom * 1.4))}
        >
          +
        </button>
      </div>
    </aside>
  );
}
