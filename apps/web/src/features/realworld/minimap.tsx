import { useEffect, useMemo, useRef, useState } from "react";
import { frame, type Coord } from "./geo";
import type { Snapshot } from "./explorer";
import type { World } from "./world.worker";

const pixels = 700;

export function Minimap({
  world,
  position,
  route,
  recenter,
  pick,
}: {
  world: World;
  position?: Snapshot;
  route: Coord[];
  recenter: () => void;
  pick?: (at: Coord) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [zoom, setZoom] = useState(1);
  const [headingUp, setHeadingUp] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const project = useMemo(() => frame(world.center), [world]);
  const track = useMemo(() => route.map(project.toLocal), [route, project]);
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
  const x = position?.x ?? 0,
    z = position?.z ?? 0,
    bearing = ((position?.heading ?? 0) * Math.PI) / 180;
  const theta = headingUp ? -bearing : 0;
  const scale = (pixels * zoom) / (world.radius * 2);

  useEffect(() => {
    const c = canvas.current?.getContext("2d");
    if (!c) return;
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
  }, [base, bearing, scale, theta, track, world.radius, x, z]);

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
          {headingUp ? "Heading up" : "North up"}
        </button>
        <button
          aria-label={expanded ? "Shrink minimap" : "Expand minimap"}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "↙" : "↗"}
        </button>
      </div>
      <canvas
        width={pixels}
        height={pixels}
        ref={canvas}
        aria-label="Roads and your current position"
        title={pick ? "Click to choose a destination" : undefined}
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
