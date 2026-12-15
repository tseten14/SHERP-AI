"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { WorldFeature } from "../realworld/geo";
import { makeSite, siteParts, type Site } from "./site-plan";
import { propertyTitle, type Detail } from "./model";
import { apartmentPlans } from "./apartment";
import { walkthrough } from "./walkthrough";

type Props = {
  detail: Detail;
  inside: boolean;
  onInside: (v: boolean) => void;
  command: { action: string } | null;
  onMap: () => void;
};

export default function PropertyScene(props: Props) {
  const { detail } = props;
  const parts = useMemo(() => siteParts(detail), [detail]);
  const [part, setPart] = useState(0);
  const [inventory, setInventory] = useState<WorldFeature[] | null>(null);
  const current = parts[part] ?? parts[0];
  const center = detail.property.coordinate.join(",");
  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/realworld/world?radius=100&center=" + center, {
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(4500)]),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!controller.signal.aborted) setInventory(data?.features ?? []);
      })
      .catch(() => {
        if (!controller.signal.aborted) setInventory([]);
      });
    return () => controller.abort();
  }, [center]);
  const site = useMemo(
    () => (current && inventory ? makeSite(current, detail, inventory) : null),
    [current, inventory, detail],
  );
  if (!inventory)
    return (
      <div className="re-opening" role="status">
        Preparing the neighborhood…
      </div>
    );
  if (!site)
    return (
      <div className="re-opening" role="status">
        This outline is too small for a walkthrough.{" "}
        <button type="button" onClick={props.onMap}>
          View map
        </button>
      </div>
    );
  return (
    <div className="re-scene">
      <Scene key={current.key} {...props} site={site} />
      {parts.length > 1 && !props.inside && (
        <select
          className="re-structures"
          value={part}
          aria-label="Building on this parcel"
          onChange={(e) => setPart(Number(e.target.value))}
        >
          {parts.map((p, i) => (
            <option key={p.key} value={i}>
              {p.name || (p.garage ? "Garage" : "Building " + (i + 1))} ·{" "}
              {Math.round(p.size)} m²
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

function Scene({
  site,
  inside,
  onInside,
  detail,
  command,
  onMap,
}: Props & { site: Site }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<ReturnType<typeof walkthrough> | null>(null);
  const pin = useRef<SVGGElement>(null);
  const [shot, setShot] = useState<string | null>(null);
  const [problem, setProblem] = useState(false);
  const [level, setLevel] = useState(0);
  const [room, setRoom] = useState(0);
  const apartments = useMemo(() => apartmentPlans(site), [site]);
  const [unit, setUnit] = useState(0);
  const [entryCommand, setEntryCommand] = useState<Props["command"]>();
  const atDoor = entryCommand === command;
  const plan = apartments[unit];
  const rooms = plan?.rooms ?? site.rooms;
  const layout = plan ?? site;
  const year = detail.property.year;
  const { width, depth } = plan ?? site.bounds;
  const { left, far } = plan ? { left: 0, far: 0 } : site.bounds;
  const dot = Math.max(width, depth) / 23;
  const title = propertyTitle(detail.property);
  useEffect(() => {
    if (!canvas.current) return;
    let ended = false;
    const failed = () =>
      queueMicrotask(() => {
        if (!ended) setProblem(true);
      });
    try {
      engine.current = walkthrough(
        canvas.current,
        site,
        year,
        ([x, z], heading) => {
          pin.current?.setAttribute(
            "transform",
            "translate(" +
              x +
              " " +
              z +
              ") rotate(" +
              (heading * 180) / Math.PI +
              ")",
          );
        },
        failed,
        setShot,
      );
    } catch {
      failed();
    }
    return () => {
      ended = true;
      engine.current?.dispose();
      engine.current = null;
    };
  }, [site, year]);
  useEffect(() => {
    engine.current?.switchView(
      inside,
      inside ? level : 0,
      inside ? room : 0,
      plan,
    );
    if (inside) canvas.current?.focus({ preventScroll: true });
  }, [inside, level, room, site, plan]);
  useEffect(() => {
    engine.current?.arrive();
  }, [site]);
  useEffect(() => {
    if (
      command &&
      ["orbit-left", "orbit-right", "exterior"].includes(command.action)
    ) {
      engine.current?.cameraControl(command.action);
    }
  }, [command]);
  function goIn(enter: boolean) {
    setUnit(0);
    setLevel(0);
    setRoom(0);
    onInside(enter);
    canvas.current?.focus({ preventScroll: true });
  }
  if (problem)
    return (
      <p className="re-opening" role="alert">
        3D needs WebGL.{" "}
        <button type="button" onClick={onMap}>
          Use property map
        </button>
      </p>
    );
  const floorPath = layout.rings
    .map((r) => "M" + r.map((p) => p.join(" ")).join("L") + "Z")
    .join(" ");
  const canEnter = !!apartments.length || site.run > 1.15;
  if (inside && !canEnter)
    return (
      <div className="re-opening" role="status">
        This footprint has no walkable entrance.
        <button type="button" onClick={() => goIn(false)}>
          Return outside
        </button>
      </div>
    );
  function jump(next: number) {
    if (next !== room) setRoom(next);
    else {
      engine.current?.switchView(true, level, next, plan);
      canvas.current?.focus({ preventScroll: true });
    }
  }
  return (
    <div
      className="re-stage"
      onKeyDown={(e) => {
        if (e.key === "Escape" && shot) {
          e.stopPropagation();
          engine.current?.stopShot();
          return;
        }
        if (e.key === "Escape" && inside) {
          e.stopPropagation();
          goIn(false);
        }
      }}
    >
      <canvas
        ref={canvas}
        tabIndex={0}
        aria-label={(inside ? "Walk inside " : "Exterior model of ") + title}
        aria-describedby="re-help"
      />
      {inside ? (
        <div className="re-inside-nav">
          <button type="button" onClick={() => goIn(false)}>
            Exit building
          </button>
          <button
            type="button"
            onClick={() =>
              shot
                ? engine.current?.stopShot()
                : engine.current?.play("Interior walkthrough")
            }
          >
            {shot ? "Stop camera" : "Interior walkthrough"}
          </button>
          {apartments.length > 0 && (
            <select
              value={unit}
              aria-label="Simulated space"
              onChange={(e) => {
                setUnit(Number(e.target.value));
                setRoom(0);
              }}
            >
              {apartments.map((ap, i) => (
                <option key={i} value={i}>
                  {ap.separate ? "1 bedroom" : "Studio"} · View {i + 1}
                </option>
              ))}
              {site.run > 1.15 && <option value={-1}>Whole floor</option>}
            </select>
          )}
          {site.floors > 1 && (
            <select
              value={level}
              aria-label="Simulated floor"
              onChange={(e) => {
                setLevel(Number(e.target.value));
                setRoom(0);
              }}
            >
              {Array.from({ length: site.floors }, (_, i) => (
                <option key={i} value={i}>
                  Floor {i + 1}
                </option>
              ))}
            </select>
          )}
          {rooms.length > 1 && (
            <select
              aria-label="Jump to room"
              value=""
              onChange={(e) => {
                jump(Number(e.target.value));
              }}
            >
              <option value="" disabled>
                Jump to room
              </option>
              {rooms.map((room, i) => (
                <option key={i} value={i}>
                  {room.name}
                </option>
              ))}
            </select>
          )}
        </div>
      ) : (
        <div className="re-closeup">
          <select
            aria-label="Camera preset"
            value=""
            onChange={(e) => {
              setEntryCommand(undefined);
              engine.current?.play(e.target.value);
            }}
          >
            <option value="" disabled>
              Camera moves
            </option>
            {[
              "Fly-in",
              "Building orbit",
              "Street approach",
              "Drone reveal",
              "Slow push-in",
              "Vertical crane",
              "Exterior walkthrough",
              "Wide architectural view",
            ].map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
          {shot && (
            <button
              type="button"
              className="re-entrance"
              onClick={() => engine.current?.stopShot()}
            >
              Stop camera
            </button>
          )}
          <button
            type="button"
            className="re-entrance"
            aria-pressed={atDoor}
            onClick={() => {
              engine.current?.cameraControl(atDoor ? "exterior" : "entry");
              setEntryCommand(atDoor ? undefined : command);
              canvas.current?.focus({ preventScroll: true });
            }}
          >
            {atDoor ? "Orbit" : "Front door"}
          </button>
          <button
            type="button"
            aria-label="Zoom closer"
            onClick={() => engine.current?.cameraControl("zoom-in")}
          >
            +
          </button>
          <button
            type="button"
            aria-label="Zoom out of exterior"
            onClick={() => engine.current?.cameraControl("zoom-out")}
          >
            −
          </button>
        </div>
      )}
      {inside && (
        <>
          <svg
            className="re-room-plan"
            viewBox={[
              left - dot * 2,
              far - dot * 2,
              width + dot * 4,
              depth + dot * 4,
            ].join(" ")}
            role="img"
            aria-label="Estimated floor plan and walking position"
          >
            <path
              d={floorPath}
              fill="#f9f6e9"
              fillRule="evenodd"
              stroke="#d3e4dc"
              strokeWidth={dot * 0.48}
            />
            {layout.walls.map(([a, b, c, d], i) => (
              <rect
                key={i}
                x={a}
                y={b}
                width={Math.max(c - a, dot * 0.36)}
                height={Math.max(d - b, dot * 0.36)}
                fill="#476357"
              />
            ))}
            <g ref={pin}>
              <path
                d={`M0 ${-dot * 2.2}L${dot * 1.4} ${dot}L0 ${dot * 0.6}L${-dot * 1.4} ${dot}Z`}
                stroke="white"
                strokeWidth={dot * 0.3}
                fill="#007269"
              />
            </g>
          </svg>
          <div className="re-move" role="group" aria-label="Walking controls">
            {[
              ["KeyW", "Walk forward", "↑"],
              ["KeyA", "Step left", "←"],
              ["KeyS", "Walk backward", "↓"],
              ["KeyD", "Step right", "→"],
            ].map(([key, label, icon]) => (
              <button
                key={key}
                type="button"
                aria-label={label}
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  engine.current?.hold(key, true);
                }}
                onLostPointerCapture={() => engine.current?.hold(key, false)}
                onPointerUp={() => engine.current?.hold(key, false)}
                onPointerCancel={() => engine.current?.hold(key, false)}
                onClick={(e) => {
                  if (e.detail === 0) {
                    engine.current?.hold(key, true);
                    setTimeout(() => engine.current?.hold(key, false), 150);
                  }
                }}
              >
                {icon}
              </button>
            ))}
          </div>
        </>
      )}
      <div className="re-scene-caption">
        <div>
          <strong>
            {inside
              ? title
              : atDoor
                ? "Front entrance"
                : shot && !shot.startsWith("orbit-")
                  ? shot
                  : "3D exterior"}
          </strong>
          <p>
            {inside
              ? plan
                ? `Simulated interior · ${Math.round(plan.width * plan.depth * 10.764)} sq ft example. Layout and furnishings are estimated.`
                : "Simulated interior. Layout and furnishings are estimated."
              : "City footprint with simulated finishes" +
                (site.part.height ? " and roof." : ", height and roof.")}
          </p>
          <span id="re-help">
            {inside
              ? "Drag to look. Walk with WASD or the arrows."
              : atDoor
                ? "Drag to look around. Scroll to approach."
                : "Drag to orbit. Scroll to zoom."}
          </span>
        </div>
        {!inside && (
          <div className="re-scene-actions">
            {canEnter ? (
              <button
                className="re-primary"
                type="button"
                onClick={() => goIn(true)}
              >
                Enter building
              </button>
            ) : (
              <span>Limited interior space</span>
            )}
            <a href={site.streetURL} target="_blank" rel="noreferrer">
              Google Street View ↗
            </a>
          </div>
        )}
      </div>
      <div className="re-scene-credit">
        {site.portico && (
          <>
            <a
              href="/realworld/capture/campus-facades-license.txt"
              target="_blank"
              rel="noreferrer"
            >
              Photo by w_lemay, CC BY-SA 2.0
            </a>{" "}
            ·{" "}
          </>
        )}
        City of Ann Arbor ·{" "}
        <a href="/map-licenses/credits.html" target="_blank" rel="noreferrer">
          © OpenStreetMap contributors
        </a>
      </div>
    </div>
  );
}
