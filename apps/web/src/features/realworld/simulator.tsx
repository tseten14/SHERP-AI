"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import {
  distance,
  type Journey,
  type Place,
} from "@/components/navigation/routes";
import Link from "next/link";
import { useWorkspace } from "@/components/workspace/context";
import { Explorer, type Snapshot } from "./explorer";
import {
  annArbor,
  campus,
  radii,
  type Mode,
  type Radius,
  type Coord,
} from "./geo";
import { initialProfile, saveProfile } from "./render-preference";
import { RealityControls, CameraRigControls } from "./reality-controls";
import { PlaceLabels } from "./place-labels";
import type { ScenePlace, ScreenPlace } from "./places";
import { Minimap } from "./minimap";
import { validationLayers, type ValidationLayer } from "./spatial-diagnostics";
import { VehicleAudio } from "./vehicle-audio";
import { playerVehicles } from "./player-vehicle";
import { defaultLayers, realityProfile, type Quality } from "./render";
import { streetLayers, type StreetLayer } from "./street-inventory";
import { ObjectInspector } from "./object-inspector";
import { nearestSceneObject, type SceneObject } from "./scene-object";
import { SessionTrace, useSessionTrace } from "./session-trace";
import { emptyTransit, subscribeTransit } from "./transit-observations";
import { defaultPopulation } from "./population";
import { PopulationControls } from "./population-controls";
import { LocationSearch } from "./search";
import type { World, WorldMessage } from "./world.worker";

const start: Place = { at: campus, name: "Ann Arbor, Michigan" };
const modes: Mode[] = ["Drive", "Drone", "Overview", "Navigate"];
const modeLabel = (id: Mode) => (id === "Drive" ? "Car" : id);
type ManualMode = "Drone" | "Drive";
const movementRates = [0.5, 1, 1.5, 2];
const guide: Record<Mode, string> = {
  Overview: "Drag to orbit · scroll to zoom · shift-drag to pan",
  Drone:
    "WASD fly · drag to aim · Space climbs · Tab descends · C camera · Shift boost",
  Walk: "WASD to walk · drag to look · Shift to run · Space to jump",
  Drive:
    "W/S to accelerate or reverse · A/D to steer · Space to brake · R to reset",
  Navigate:
    "Choose start and destination, or pick a destination on the minimap",
};
const none: Coord[] = [];
const radiusLabel = (value: number) =>
  value < 1000 ? value + " m" : value / 1000 + " km";
function routeTime(seconds: number) {
  const value = Math.max(0, Math.round(seconds));
  return Math.floor(value / 60) + ":" + String(value % 60).padStart(2, "0");
}
const dataLabel: Record<World["source"], string> = {
  "local-postgis": "Laptop PostGIS",
  "ann-arbor-archive": "Ann Arbor archive",
  openfreemap: "OpenFreeMap",
};

type SceneStart = { location: Place; radius: Radius; attempt?: number };
export default function Simulator() {
  const [boot, setBoot] = useState<SceneStart & { attempt: number }>({
    location: start,
    radius: 500,
    attempt: 0,
  });
  return (
    <SimulationDesk
      key={boot.attempt}
      initial={boot}
      onRecover={(scene) => setBoot({ ...scene, attempt: boot.attempt + 1 })}
    />
  );
}
function FlorenceNotes() {
  const [text, setText] = useState("Loading cached Florence-2 notes…");
  useEffect(() => {
    let cancel = false;
    fetch("/realworld/da3-pilot/florence.json")
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (cancel) return;
        if (!data) {
          setText("No cached Florence-2 observations.");
          return;
        }
        const notes = data.observations ?? [];
        const caption = notes.find(
          (item: { task?: string }) => item.task === "<CAPTION>",
        )?.parsed?.["<CAPTION>"];
        const labels: string[] =
          notes.find((item: { task?: string }) => item.task === "<OD>")?.parsed?.[
            "<OD>"
          ]?.labels ?? [];
        const counts = new Map<string, number>();
        for (const label of labels)
          counts.set(label, (counts.get(label) ?? 0) + 1);
        const inventory = [...counts.entries()]
          .sort((a, b) => b[1] - a[1])
          .map(([label, count]) => `${label} ${count}`)
          .join(", ");
        setText(
          `${caption || "No caption."} Observed boxes: ${inventory || "none"}. These are model outputs from one photograph, not verified map facts.`,
        );
      })
      .catch(() => {
        if (!cancel) setText("No cached Florence-2 observations.");
      });
    return () => {
      cancel = true;
    };
  }, []);
  return (
    <p className="rw-diagnostic">
      <small>{text}</small>
    </p>
  );
}

function SimulationDesk({
  initial,
  onRecover,
}: {
  initial: SceneStart;
  onRecover: (scene: SceneStart) => void;
}) {
  const { activePath, geography } = useWorkspace();
  const active = activePath === "/maps/realworld-simulation";
  const [paused, setPaused] = useState(false);
  const [hour, setHour] = useState(14);
  const audio = useRef<VehicleAudio | null>(null);
  const [audioOn, setAudioOn] = useState(false);
  const [audioIssue, setAudioIssue] = useState("");
  async function toggleAudio(enabled: boolean) {
    setAudioIssue("");
    if (!enabled) {
      audio.current?.close();
      audio.current = null;
      setAudioOn(false);
      return;
    }
    let system: VehicleAudio | null = null;
    try {
      system = new VehicleAudio();
      audio.current = system;
      await system.start();
      if (audio.current === system) setAudioOn(true);
    } catch {
      system?.close();
      audio.current = null;
      setAudioOn(false);
      setAudioIssue("Audio is unavailable on this device.");
    }
  }
  useEffect(
    () => () => {
      audio.current?.close();
      audio.current = null;
    },
    [],
  );
  const [seasonDay, setSeasonDay] = useState(172);
  const [vehicleId, setVehicleId] =
    useState<(typeof playerVehicles)[number]["id"]>("sedan");
  const [daylightCycle, setDaylightCycle] = useState(false);
  const [weather, setWeather] = useState<
    "clear" | "overcast" | "rain" | "snow"
  >("clear");
  const [overlays, setOverlays] = useState(true);
  const [rigHeight, setRigHeight] = useState(4);
  const [rigAngle, setRigAngle] = useState(18);
  const [perception, setPerception] = useState(false);
  const [population, setPopulation] = useState(defaultPopulation);
  const [labelsOn, setLabelsOn] = useState(true);
  const [waypoints, setWaypoints] = useState<Coord[]>([]);
  const [editingPlan, setEditingPlan] = useState(false);
  const [planStarted, setPlanStarted] = useState(false);
  const [object, setObject] = useState<SceneObject>();
  const [inspect, setInspect] = useState(false);
  const pointerStart = useRef<[number, number] | null>(null);
  const session = useSessionTrace();
  const capture = session.capture;
  const [leadStop, setLeadStop] = useState(false);
  const [trajectory, setTrajectory] = useState(false);
  const shell = useRef<HTMLElement>(null),
    canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<Explorer | null>(null),
    worker = useRef<Worker | null>(null),
    sequence = useRef(0);
  const query = useRef<AbortController | null>(null),
    loadStart = useRef(0);
  const stream = useRef({ id: 0, retryAt: 0, replacing: true });
  const [streamStatus, setStreamStatus] = useState("");
  const [inspectorOpen, setInspectorOpen] = useState(
    () => window.innerWidth > 900,
  );
  const [labels, setLabels] = useState<ScreenPlace[]>([]);
  const [selected, setSelected] = useState<ScenePlace>();
  const bindLabel = useCallback((id: string, el: HTMLElement | null) => {
    engine.current?.attachLabel(id, el);
  }, []);
  const pickPlace = useCallback((item: ScenePlace) => {
    setSelected(item);
    setInspectorOpen(true);
  }, []);
  const [world, setWorld] = useState<World>();
  const [validation, setValidation] = useState<ValidationLayer>("Off");
  useEffect(() => {
    engine.current?.showValidation(overlays ? validation : "Off");
  }, [validation, world, overlays]);
  const [location, setLocation] = useState(initial.location),
    [activeName, setActiveName] = useState(initial.location.name);
  const [radius, setRadius] = useState<Radius>(initial.radius),
    [mode, setMode] = useState<Mode>("Drive");
  const [graphics, setGraphics] = useState<Quality>("Balanced"),
    [details, setDetails] = useState(true);
  const [layers, setLayers] = useState(defaultLayers);
  const [experimentalGround, setExperimentalGround] = useState(false);
  const [detailedStreet, setDetailedStreet] = useState(true);
  const [reconstructionView, setReconstructionView] = useState<
    "off" | "depth" | "points" | "confidence" | "semantic" | "florence"
  >("off");
  const [experimentalStatus, setExperimentalStatus] = useState<
    "off" | "withheld" | "missing"
  >("off");
  const [camera, setCamera] = useState("Chase"),
    [hud, setHud] = useState<Snapshot>();
  const [message, setMessage] = useState(
      "Preparing the geographic reconstruction…",
    ),
    [fault, setFault] = useState("");
  const [fatal, setFatal] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [from, setFrom] = useState<Place>(),
    [to, setTo] = useState<Place>();
  const [routes, setRoutes] = useState<Journey[]>([]),
    [choice, setChoice] = useState(0),
    [routeNote, setRouteNote] = useState("");
  const [playing, setPlaying] = useState(false),
    [rate, setRate] = useState(1);
  const [movementSpeed, setMovementSpeed] = useState<
    Record<ManualMode, number>
  >({ Drone: 1, Drive: 1 });
  useEffect(() => {
    const sync = () =>
      audio.current?.setActive(
        audioOn && active && !paused && mode === "Drive" && !document.hidden,
      );
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, [active, audioOn, paused, mode]);
  useEffect(() => {
    if (audioOn && hud?.vehicle)
      audio.current?.update(
        vehicleId,
        hud.kmh,
        hud.vehicle.gear,
        weather === "rain",
      );
  }, [audioOn, hud, vehicleId, weather]);
  const motion = mode === "Drone" || mode === "Drive";
  const movementRate = motion ? movementSpeed[mode] : 1;
  const trip = routes[choice];
  const sceneName = useRef(initial.location.name);

  useEffect(() => {
    let instance: Explorer;
    const element = canvas.current!;
    const reportFailure = (reason: string) =>
      queueMicrotask(() => {
        setFatal(true);
        setMessage("");
        setFault(reason);
      });
    const lost = (e: Event) => {
      e.preventDefault();
      ++sequence.current;
      worker.current?.terminate();
      worker.current = null;
      query.current?.abort();
      engine.current = null;
      instance.setActive(false);
      setPlaying(false);
      reportFailure(
        "The graphics device lost the scene. Rebuild it to resume at this location.",
      );
    };
    try {
      instance = new Explorer(
        element,
        (snapshot) => {
          setHud(snapshot);
          capture(snapshot);
          if (snapshot.progress === 1) setPlaying(false);
        },
        setCamera,
        setLabels,
        (center, radius) => {
          const status = stream.current;
          if (
            !worker.current ||
            status.replacing ||
            status.id ||
            performance.now() < status.retryAt
          )
            return;
          const id = ++sequence.current;
          status.id = id;
          setStreamStatus("Loading next area…");
          worker.current.postMessage({ id, center, radius });
        },
      );
    } catch (error) {
      reportFailure(
        error instanceof Error
          ? error.message
          : "The graphics renderer could not start.",
      );
      return;
    }
    element.addEventListener("webglcontextlost", lost);
    engine.current = instance;
    const preferred = initialProfile(element, Boolean(initial.attempt));
    queueMicrotask(() => {
      if (engine.current === instance) setGraphics(preferred);
    });
    let builder: Worker;
    try {
      builder = new Worker(new URL("./world.worker.ts", import.meta.url));
    } catch {
      instance.close();
      engine.current = null;
      element.removeEventListener("webglcontextlost", lost);
      reportFailure("The world generation worker could not start.");
      return;
    }
    worker.current = builder;
    builder.onmessage = (event: MessageEvent<WorldMessage>) => {
      const packet = event.data;
      if (packet.id !== sequence.current) return;
      const status = stream.current;
      if (status.id === packet.id) {
        if ("progress" in packet) return;
        status.id = 0;
        try {
          if ("error" in packet) throw Error(packet.error);
          if (instance.streamWorld(packet.world)) {
            setWorld(packet.world);
            setObject(undefined);
            setSelected(undefined);
          }
          setStreamStatus("");
        } catch {
          status.retryAt = performance.now() + 3500;
          setStreamStatus("Next area unavailable. Retrying as needed.");
        }
        return;
      }
      if ("progress" in packet) {
        setMessage(packet.progress);
        return;
      }
      status.replacing = false;
      setMessage("");
      if ("error" in packet) {
        setFault(packet.error);
        return;
      }
      try {
        instance.setWorld(packet.world);
        setWorld(packet.world);
        setActiveName(sceneName.current);
        setElapsed(performance.now() - loadStart.current);
      } catch {
        setFault(
          "The scene could not be uploaded to the graphics device. Try a smaller radius.",
        );
      }
    };
    builder.onerror = () => {
      stream.current = { id: 0, retryAt: 0, replacing: false };
      setStreamStatus("");
      setMessage("");
      setFault("World generation stopped. Try a smaller radius.");
    };
    loadStart.current = performance.now();
    builder.postMessage({
      id: ++sequence.current,
      center: initial.location.at,
      radius: initial.radius,
    });
    return () => {
      builder.terminate();
      instance.close();
      query.current?.abort();
      worker.current = null;
      engine.current = null;
      element.removeEventListener("webglcontextlost", lost);
    };
  }, [capture, initial]);

  useEffect(() => {
    engine.current?.setActive(active);
  }, [active]);
  useEffect(() => {
    engine.current?.settings(graphics, details, false);
  }, [graphics, details]);
  useEffect(() => {
    engine.current?.setEnvironment(
      weather,
      hour,
      perception && overlays,
      seasonDay,
    );
  }, [weather, hour, perception, overlays, seasonDay]);
  useEffect(() => {
    engine.current?.setPlayerVehicle(vehicleId);
  }, [vehicleId]);
  useEffect(() => {
    engine.current?.setSceneOverlays(overlays);
  }, [overlays]);
  useEffect(() => {
    engine.current?.setCameraRig(rigHeight, rigAngle);
  }, [rigHeight, rigAngle]);
  useEffect(() => {
    if (!daylightCycle || !active || paused) return;
    let last = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      const elapsed = Math.min(2, (now - last) / 1000);
      last = now;
      if (!document.hidden) setHour((h) => (h + elapsed / 60) % 24);
    }, 1000);
    return () => clearInterval(id);
  }, [daylightCycle, active, paused]);
  const transitInRange =
    !!world && annArbor([...world.center, ...world.center]);
  useEffect(() => {
    if (!population.enabled || !active || !transitInRange) return;
    const instance = engine.current;
    const stop = subscribeTransit((packet) => instance?.setTransit(packet));
    return () => {
      stop();
      instance?.setTransit(emptyTransit("unconfigured"));
    };
  }, [population.enabled, active, transitInRange]);
  useEffect(() => {
    engine.current?.setPopulation(population);
  }, [population]);
  useEffect(() => {
    engine.current?.setPaused(paused);
  }, [paused]);
  useEffect(() => {
    engine.current?.setLayers(layers);
  }, [layers, world]);
  useEffect(() => {
    engine.current?.setExperimentalGround(
      experimentalGround,
      setExperimentalStatus,
    );
  }, [experimentalGround, world]);
  useEffect(() => {
    engine.current?.setStreetDetail(detailedStreet);
  }, [detailedStreet, world]);
  useEffect(() => {
    engine.current?.setMode(mode);
  }, [mode]);
  useEffect(() => {
    engine.current?.setJourney(trip, leadStop);
  }, [trip, leadStop]);
  useEffect(() => {
    engine.current?.setPlayback(playing, rate);
  }, [playing, rate]);
  useEffect(() => {
    engine.current?.setMovementRate(movementRate);
  }, [movementRate]);

  function generate(p: Place, range = radius) {
    if (!worker.current) return;
    stream.current = { id: 0, retryAt: 0, replacing: true };
    setStreamStatus("");
    session.finish();
    session.setReplay(false);
    setWaypoints([]);
    setEditingPlan(false);
    setPlanStarted(false);
    setObject(undefined);
    setLocation(p);
    setSelected(undefined);
    sceneName.current = p.name;
    setRadius(range);
    setMessage("Loading geographic layers…");
    setFault("");
    query.current?.abort();
    setPlaying(false);
    setRoutes([]);
    setChoice(0);
    setRouteNote("");
    setFrom(undefined);
    setTo(undefined);
    loadStart.current = performance.now();
    worker.current.postMessage({
      center: p.at,
      radius: range,
      id: ++sequence.current,
    });
  }

  function chooseCar() {
    if (vehicleId === "truck") setVehicleId("sedan");
    chooseMode("Drive");
  }

  function chooseTruck() {
    setVehicleId("truck");
    chooseMode("Drive");
  }

  function chooseMode(next: Mode) {
    if (next === mode) {
      canvas.current?.focus({ preventScroll: true });
      return;
    }
    session.finish();
    setPlaying(false);
    setEditingPlan(false);
    setWaypoints([]);
    setPlanStarted(false);
    setMode(next);
    if (next === "Navigate") setInspectorOpen(true);
    canvas.current?.focus({ preventScroll: true });
  }

  function changeEndpoint(value: Place, origin: boolean) {
    query.current?.abort();
    if (origin) setFrom(value);
    else setTo(value);
    setRoutes([]);
    setChoice(0);
    setPlaying(false);
    setRouteNote("");
  }

  async function planRoute() {
    const origin = from ?? {
      name: "Current position",
      at: hud?.at ?? world?.center ?? campus,
    };
    if (!to || !world) return;
    const isLocal = [origin.at, to.at].every(([lon, lat]) =>
      annArbor([lon, lat, lon, lat]),
    );
    if (!isLocal) {
      setRouteNote(
        "Route playback currently uses the Ann Arbor routing service.",
      );
      return;
    }
    if (distance(origin.at, to.at) < 15) {
      setRouteNote("Choose a destination at least 15 m away.");
      return;
    }
    query.current?.abort();
    const request = new AbortController();
    query.current = request;
    setPlaying(false);
    setRoutes([]);
    setChoice(0);
    setRouteNote("Calculating routes…");
    try {
      const response = await fetch(
        "/api/map/route?" +
          new URLSearchParams({
            from: origin.at.join(","),
            to: to.at.join(","),
            mode: "auto",
          }),
        {
          signal: AbortSignal.any([request.signal, AbortSignal.timeout(16000)]),
        },
      );
      const data = await response.json();
      if (request.signal.aborted) return;
      if (!response.ok) throw Error(data.error ?? "Routing unavailable.");
      const options = data.routes as Journey[];
      if (!options.length) {
        setRouteNote("The routing service returned no routes.");
        return;
      }
      setRoutes(options);
      setRouteNote("");
    } catch (e) {
      if (!request.signal.aborted)
        setRouteNote(e instanceof Error ? e.message : "Routing unavailable.");
    }
  }

  function touch(
    event: PointerEvent<HTMLButtonElement>,
    code: string,
    enabled: boolean,
  ) {
    if (enabled) event.currentTarget.setPointerCapture(event.pointerId);
    engine.current?.touch(code, enabled);
  }

  const flightRoute = planStarted
    ? waypoints.slice(
        Math.max(0, waypoints.length - (hud?.waypointsRemaining ?? 0)),
      )
    : waypoints;
  const fraction = hud?.progress ?? 0;
  const timeline = hud?.timeline ?? 0;
  const duration = hud?.duration || trip?.seconds || 0;
  const fingerprint = hud && hud.at.map((v) => v.toFixed(5)).join(", ");
  return (
    <section
      className="rw-shell rw-console"
      data-inspector={inspectorOpen}
      data-inspecting={inspect}
      data-render-profile={graphics}
      ref={shell}
      aria-label="RealWorld Simulation"
    >
      <canvas
        className="rw-world"
        ref={canvas}
        tabIndex={0}
        aria-label="Interactive 3D world"
        onPointerDown={(e) => {
          pointerStart.current = [e.clientX, e.clientY];
        }}
        onPointerUp={(e) => {
          const start = pointerStart.current;
          pointerStart.current = null;
          if (
            !inspect ||
            !world ||
            !start ||
            e.button !== 0 ||
            Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 5
          )
            return;
          const hit = engine.current?.pickSurface(e.clientX, e.clientY);
          setSelected(undefined);
          if (hit && "actor" in hit && hit.actor) {
            const actor = hit.actor;
            const [x, height, z] = hit.point;
            const observation = actor.observed;
            setObject({
              id: observation?.id ?? "scenario/" + actor.id,
              name: observation
                ? "U-M bus · " + observation.route
                : (actor.parked ? "Parked " : "Simulated ") +
                  (actor.model ?? actor.kind),
              category: actor.model ?? actor.kind,
              group: "scenario",
              source: observation
                ? "U-M Magic Bus"
                : "SherpAI traffic simulation",
              sourceId: observation?.id ?? "simulation",
              sourceDate: observation
                ? new Date(observation.observedAt).toISOString()
                : null,
              license: observation
                ? "Agency-authorized feed"
                : "Generated locally",
              status: observation
                ? "Reported bus position · interpolated display"
                : "Simulated at selection",
              at: hit.at,
              x,
              z,
              height,
              geometryType: "Point",
              surface: hit.kind,
              minX: x,
              maxX: x,
              minY: z,
              maxY: z,
              attributes: {
                Placement: observation
                  ? "Agency vehicle fix"
                  : actor.parked
                    ? "Inferred parking space"
                    : actor.kind === "pedestrian"
                      ? "Synthetic pedestrian path"
                      : "Inferred lane on mapped road",
                ...(actor.counted
                  ? { "Road count": "MDOT 2025 annual average daily traffic" }
                  : {}),
                "Ground speed":
                  observation?.speedMps === null
                    ? "Unreported"
                    : (actor.speed * 3.6).toFixed(1) + " km/h",
                Heading:
                  observation?.heading === null
                    ? "Unreported"
                    : Math.round(actor.heading) + "°",
              },
            });
          } else {
            setObject(
              hit
                ? nearestSceneObject(
                    world.objects,
                    hit.point[0],
                    hit.point[2],
                    8,
                    hit.kind,
                  )
                : undefined,
            );
          }
          setInspectorOpen(true);
        }}
        data-capture-image={
          realityProfile(graphics) ? hud?.capture?.imagery : undefined
        }
        data-capture-points={
          realityProfile(graphics) ? hud?.capture?.points : undefined
        }
        data-player-model={mode === "Drive" ? hud?.vehicle?.model : undefined}
        data-player-asset={mode === "Drive" ? hud?.vehicle?.asset : undefined}
        data-ready={!!world}
        data-coordinates={fingerprint}
        data-scene-center={world?.center.join(",")}
      />
      <PlaceLabels
        labels={overlays && labelsOn ? labels : []}
        onPick={pickPlace}
        onElement={bindLabel}
      />
      <header className="rw-top">
        <div className="rw-topline">
          <Link
            href="/map"
            className="rw-back"
            aria-label="Original map"
            title="Original map"
          >
            ← <span>Original map</span>
          </Link>
          <h1>Simulation controls</h1>
        </div>
        <nav aria-label="Exploration modes" className="rw-modes">
          {modes.flatMap((id) => {
            const button = (
              <button
                key={id}
                disabled={!world || fatal}
                aria-pressed={
                  id === "Drive"
                    ? mode === "Drive" && vehicleId !== "truck"
                    : mode === id
                }
                onClick={() => (id === "Drive" ? chooseCar() : chooseMode(id))}
              >
                {modeLabel(id)}
              </button>
            );
            if (id !== "Drive") return [button];
            return [
              button,
              <button
                key="truck"
                disabled={!world || fatal}
                aria-pressed={mode === "Drive" && vehicleId === "truck"}
                onClick={chooseTruck}
              >
                Truck
              </button>,
            ];
          })}
        </nav>
        <button
          type="button"
          className="rw-population-toggle"
          aria-pressed={population.enabled}
          onClick={() => setPopulation((p) => ({ ...p, enabled: !p.enabled }))}
        >
          Traffic &amp; Pedestrians
        </button>
        <div className="rw-top-actions">
          <button
            disabled={!world || fatal}
            aria-pressed={paused}
            onClick={() => setPaused(!paused)}
          >
            {paused ? "Resume simulation" : "Pause simulation"}
          </button>
          <button
            disabled={!world || fatal}
            onClick={() => {
              engine.current?.reset();
              setWaypoints([]);
              setEditingPlan(false);
              setPlanStarted(false);
              setPlaying(false);
            }}
          >
            Reset
          </button>
          <button
            type="button"
            aria-controls="scene-inspector"
            aria-expanded={inspectorOpen}
            onClick={() => setInspectorOpen(!inspectorOpen)}
          >
            {inspectorOpen ? "Hide panel" : "Show panel"}
          </button>
          <button
            className="rw-command-recenter"
            type="button"
            onClick={() => engine.current?.recenter()}
          >
            Recenter
          </button>
          <button
            type="button"
            onClick={() => {
              if (document.fullscreenElement)
                void document.exitFullscreen().catch(() => {});
              else void shell.current?.requestFullscreen?.().catch(() => {});
            }}
          >
            Fullscreen
          </button>
        </div>
      </header>

      <aside
        className="rw-rail"
        id="scene-inspector"
        aria-label="Scene inspector"
        hidden={!inspectorOpen}
      >
        {inspect && world && (
          <ObjectInspector
            objects={world.objects}
            selected={object}
            select={setObject}
          />
        )}
        {selected && (
          <section className="rw-card rw-selected" aria-label="Selected place">
            <div className="rw-selected-heading">
              <h2>{selected.name}</h2>
              <button
                type="button"
                aria-label="Close place"
                onClick={() => setSelected(undefined)}
              >
                ×
              </button>
            </div>
            <p>
              {selected.kind === "building" ? "Building · " : ""}
              {selected.category}
            </p>
            {selected.address && <p>{selected.address}</p>}
            <small>
              {selected.source === "osm"
                ? "OpenStreetMap"
                : selected.source === "ann_arbor_parks"
                  ? "City of Ann Arbor Parks"
                  : selected.source}
            </small>
            <button
              className="rw-primary"
              type="button"
              onClick={() => {
                changeEndpoint({ at: selected.at, name: selected.name }, false);
                chooseMode("Navigate");
                setSelected(undefined);
              }}
            >
              Use as destination
            </button>
          </section>
        )}
        <section className="rw-card rw-location" aria-label="Scene location">
          <div className="rw-index">
            <span className="rw-dot" />{" "}
            {fatal || (fault && !world && !message)
              ? "SCENE UNAVAILABLE"
              : world && !message
                ? "SCENE READY"
                : "LOADING SCENE"}
          </div>
          <h2>{activeName}</h2>
          {world && (
            <p
              className="rw-coordinates"
              aria-label="Scene center latitude and longitude"
            >
              {world.center[1].toFixed(5)}°, {world.center[0].toFixed(5)}°
            </p>
          )}
          <RealityControls
            profile={graphics}
            surveyImage={
              hud?.capture?.imagery === "ready" &&
              hud?.capture?.coverage !== "outside" &&
              layers.imagery
            }
            choose={(profile) => {
              setGraphics(profile);
              saveProfile(profile);
            }}
            overlays={overlays}
            toggle={() => setOverlays(!overlays)}
            visit={(p) => generate(p)}
          />
          <div className="rw-playback">
            <button
              aria-pressed={inspect}
              onClick={() => {
                setInspect(!inspect);
                setSelected(undefined);
              }}
            >
              {inspect ? "Exit inspection" : "Inspect objects"}
            </button>
          </div>
          {geography && (
            <button
              onClick={() =>
                generate({ at: geography.center, name: "Explore map center" })
              }
            >
              Use Explore location
            </button>
          )}
          <LocationSearch label="Find a location" onPick={(p) => generate(p)} />
          <label className="rw-select-row">
            Scene radius
            <select
              value={radius}
              onChange={(e) =>
                generate(location, Number(e.target.value) as Radius)
              }
            >
              {radii.map((r) => (
                <option key={r} value={r}>
                  {radiusLabel(r)}
                </option>
              ))}
            </select>
          </label>
          {world && (
            <div className="rw-data-count">
              <span>
                <strong>{world.counts.buildings.toLocaleString()}</strong>{" "}
                buildings
              </span>
              <span>
                <strong>{world.counts.roads.toLocaleString()}</strong> road
                &amp; path segments
              </span>
            </div>
          )}
        </section>

        {world && (
          <details className="rw-card rw-settings rw-scenario" open>
            <summary>Scenario controls</summary>
            <div>
              {mode === "Drive" && (
                <label className="rw-select-row">
                  Vehicle
                  <select
                    aria-label="Player vehicle"
                    value={vehicleId}
                    onChange={(e) =>
                      setVehicleId(e.target.value as typeof vehicleId)
                    }
                  >
                    {playerVehicles.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {mode === "Drive" && (
                <label>
                  <input
                    type="checkbox"
                    checked={audioOn}
                    onChange={(e) => void toggleAudio(e.target.checked)}
                  />{" "}
                  Vehicle audio
                </label>
              )}
              {audioIssue && <small role="status">{audioIssue}</small>}
              <label className="rw-select-row">
                Solar date
                <select
                  aria-label="Solar date"
                  value={seasonDay}
                  onChange={(e) => setSeasonDay(Number(e.target.value))}
                >
                  <option value={79}>March 20</option>
                  <option value={172}>June 21</option>
                  <option value={265}>September 22</option>
                  <option value={355}>December 21</option>
                </select>
              </label>
              <label className="rw-select-row">
                Weather
                <select
                  aria-label="Weather"
                  value={weather}
                  onChange={(e) => setWeather(e.target.value as typeof weather)}
                >
                  {["clear", "overcast", "rain", "snow"].map((k) => (
                    <option key={k} value={k}>
                      {k[0].toUpperCase() + k.slice(1)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="rw-field">
                <span className="rw-timeline-label">
                  <span>Local solar time</span>
                  <output>
                    {String(Math.floor(hour)).padStart(2, "0")}:
                    {String(Math.floor((hour % 1) * 60)).padStart(2, "0")}
                  </output>
                </span>
                <input
                  className="rw-timeline"
                  aria-label="Time of day"
                  type="range"
                  min="0"
                  max="23.99"
                  step="0.01"
                  value={hour}
                  onChange={(e) => setHour(e.target.valueAsNumber)}
                />
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={daylightCycle}
                  onChange={(e) => setDaylightCycle(e.target.checked)}
                />{" "}
                Advance daylight at 60×
              </label>
              <PopulationControls value={population} update={setPopulation} />
              <label>
                <input
                  type="checkbox"
                  checked={perception}
                  disabled={!overlays}
                  onChange={(e) => setPerception(e.target.checked)}
                />{" "}
                Simulated perception
              </label>
              {(mode === "Drive" || mode === "Navigate") &&
                ["Cinematic", "Chase"].includes(camera) && (
                  <CameraRigControls
                    height={rigHeight}
                    angle={rigAngle}
                    setHeight={setRigHeight}
                    setAngle={setRigAngle}
                  />
                )}
              {perception && overlays && (
                <small>
                  Actor boxes show scenario positions. Lines project two seconds
                  of motion. Range returns sample mapped building walls within
                  40 m.
                </small>
              )}
              {mode !== "Walk" && mode !== "Overview" && (
                <label className="rw-select-row">
                  Camera
                  <select
                    aria-label="Camera"
                    value={camera}
                    onChange={(e) => engine.current?.setCamera(e.target.value)}
                  >
                    {(mode === "Drone"
                      ? ["Follow", "Pilot view"]
                      : [
                          "Chase",
                          "Overhead",
                          "Driver view",
                          "Cinematic",
                          "Free orbit",
                        ]
                    ).map((name) => (
                      <option key={name}>{name}</option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          </details>
        )}
        {world && mode === "Drone" && (
          <section className="rw-card rw-flight" aria-label="Flight plan">
            <h2>Flight plan</h2>
            <div className="rw-playback">
              <button onClick={() => engine.current?.takeoffDrone()}>
                Take off
              </button>
              <button onClick={() => engine.current?.landDrone()}>Land</button>
            </div>
            <button
              aria-pressed={editingPlan}
              onClick={() => {
                if (!editingPlan) {
                  engine.current?.setFlightPlan([]);
                  setPlanStarted(false);
                  setWaypoints([]);
                }
                setEditingPlan(!editingPlan);
              }}
            >
              {editingPlan ? "Finish waypoint entry" : "Plot waypoints"}
            </button>
            {editingPlan && (
              <small>
                Click the minimap to add stops, or enter a place or longitude,
                latitude.
              </small>
            )}
            {editingPlan && (
              <LocationSearch
                label="Add flight waypoint"
                onPick={(p) => setWaypoints((points) => [...points, p.at])}
              />
            )}
            {!!waypoints.length && (
              <>
                <small>
                  {planStarted
                    ? (hud?.waypointsRemaining ?? waypoints.length)
                    : waypoints.length}{" "}
                  waypoints {planStarted ? "remaining" : "planned"}
                </small>
                <div className="rw-playback">
                  <button
                    disabled={paused}
                    onClick={() => {
                      engine.current?.setFlightPlan(waypoints);
                      setEditingPlan(false);
                      setPlanStarted(true);
                    }}
                  >
                    Fly plan
                  </button>
                  <button
                    onClick={() => {
                      engine.current?.setFlightPlan([]);
                      setWaypoints([]);
                      setEditingPlan(false);
                      setPlanStarted(false);
                    }}
                  >
                    Clear plan
                  </button>
                </div>
              </>
            )}
          </section>
        )}
        {mode === "Navigate" && (
          <section className="rw-card rw-navigation" aria-label="Route planner">
            <h2>Route planner</h2>
            <LocationSearch
              label="Origin"
              placeholder={from?.name ?? "Current position"}
              onPick={(p) => changeEndpoint(p, true)}
            />
            <LocationSearch
              label="Destination"
              placeholder={to?.name ?? "Search or pick on the minimap"}
              onPick={(p) => changeEndpoint(p, false)}
            />
            {to && <small className="rw-selection">To {to.name}</small>}
            <button
              className="rw-primary"
              type="button"
              disabled={!to || Boolean(message)}
              onClick={() => void planRoute()}
            >
              Calculate route
            </button>
            {routeNote && <small role="status">{routeNote}</small>}
            {trip && (
              <>
                {routes.length > 1 && (
                  <label className="rw-select-row">
                    Route
                    <select
                      value={choice}
                      onChange={(e) => {
                        setPlaying(false);
                        setChoice(Number(e.target.value));
                      }}
                    >
                      {routes.map((r, i) => (
                        <option key={i} value={i}>
                          Route {i + 1} · {r.km.toFixed(1)} km
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {trip.offsets.at(-1)! >= 60 && (
                  <label className="rw-select-row">
                    Scenario
                    <select
                      aria-label="Traffic scenario"
                      value={leadStop ? "lead-stop" : "solo"}
                      onChange={(e) => {
                        setPlaying(false);
                        setLeadStop(e.target.value === "lead-stop");
                      }}
                    >
                      <option value="solo">Solo route</option>
                      <option value="lead-stop">Lead vehicle stop</option>
                    </select>
                  </label>
                )}
                {leadStop && trip.offsets.at(-1)! >= 60 && (
                  <div
                    className="rw-following"
                    aria-label="Simulated traffic scenario"
                    role="group"
                  >
                    <small>
                      Simulated vehicles follow the route centerline. The lead
                      vehicle brakes once and resumes.
                    </small>
                    {hud?.traffic && (
                      <p>
                        Lead vehicle · {hud.traffic.phase}{" "}
                        {hud.traffic.gap !== null && (
                          <span>
                            {" "}
                            · {hud.traffic.gap.toFixed(1)} m center-to-center
                          </span>
                        )}
                      </p>
                    )}
                  </div>
                )}
                {hud?.contact && (
                  <p role="status" className="rw-selection">
                    Route obstructed. Check the mapped geometry or choose
                    another route.
                  </p>
                )}
                <p className="rw-maneuver">
                  {fraction >= 1
                    ? "Arrived"
                    : hud?.maneuver || "Follow the highlighted route"}
                </p>
                <div className="rw-timeline-label">
                  <span>Route time</span>{" "}
                  <span>
                    {routeTime(duration * timeline)} / {routeTime(duration)}
                  </span>
                </div>
                <input
                  className="rw-timeline"
                  aria-label="Route progress"
                  aria-valuetext={
                    routeTime(duration * timeline) +
                    " of " +
                    routeTime(duration)
                  }
                  type="range"
                  min={0}
                  max={1}
                  step={0.001}
                  value={timeline}
                  onChange={(event) => {
                    const next = event.currentTarget.valueAsNumber;
                    setPlaying(false);
                    engine.current?.seekRoute(next);
                    setHud(
                      (current) => current && { ...current, timeline: next },
                    );
                  }}
                />
                <small>
                  {(trip.km * (1 - fraction)).toFixed(2)} km remaining ·{" "}
                  {Math.ceil((duration * (1 - timeline)) / 60)} min
                </small>
                <div className="rw-playback">
                  <button
                    className="rw-primary"
                    onClick={() => {
                      if (fraction >= 1) engine.current?.reset();
                      setPlaying(!playing);
                    }}
                  >
                    {playing
                      ? "Pause"
                      : fraction > 0 && fraction < 1
                        ? "Resume"
                        : "Start route"}
                  </button>
                  <button
                    onClick={() => {
                      engine.current?.reset();
                      setPlaying(false);
                    }}
                  >
                    Restart
                  </button>
                  <select
                    aria-label="Playback speed"
                    value={rate}
                    onChange={(e) => setRate(Number(e.target.value))}
                  >
                    {[1, 2, 4, 8].map((n) => (
                      <option key={n} value={n}>
                        {n}×
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}
          </section>
        )}

        <details className="rw-card rw-settings">
          <summary>Layers &amp; graphics</summary>
          <div>
            {mode === "Drive" && (
              <label>
                <input
                  type="checkbox"
                  checked={trajectory}
                  onChange={(e) => setTrajectory(e.target.checked)}
                />
                Project 3 s of motion on the minimap
                <small>
                  Constant speed and steering. Excludes collisions and other
                  vehicles.
                </small>
              </label>
            )}
            {Object.entries(layers).map(([key, enabled]) => (
              <label key={key}>
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) =>
                    setLayers({ ...layers, [key]: e.target.checked })
                  }
                />{" "}
                {key === "imagery"
                  ? "2022 aerial imagery · central Ann Arbor"
                  : (streetLayers[key as StreetLayer] ?? key)}
                {world && Object.hasOwn(streetLayers, key) && (
                  <small aria-hidden="true">
                    ({world.streetCounts[key as StreetLayer]})
                  </small>
                )}
              </label>
            ))}
            <label>
              <input
                type="checkbox"
                checked={experimentalGround}
                onChange={(e) => setExperimentalGround(e.target.checked)}
              />{" "}
              Experimental depth reconstruction
              <small>
                {experimentalStatus === "withheld"
                  ? "Cached depth and SAM 3 classes stay in Reconstruction view. The relative sheet is not drawn on the mapped road."
                  : experimentalStatus === "missing"
                    ? "No cached Ann Arbor pilot mesh. The original simulation is unchanged."
                    : "Off. The Main Street photograph has relative depth and no compass heading, so its mesh stays out of the road."}
              </small>
            </label>
            <label>
              <input
                type="checkbox"
                checked={detailedStreet}
                onChange={(e) => setDetailedStreet(e.target.checked)}
              />{" "}
              Detailed asphalt
              <small>
                Shows the aggregate texture. Off restores the flatter reference
                pavement. Mapped curbs and gutters stay in either view.
              </small>
            </label>
            <label className="rw-select-row">
              Reconstruction view
              <select
                value={reconstructionView}
                onChange={(e) =>
                  setReconstructionView(
                    e.target.value as
                      | "off"
                      | "depth"
                      | "points"
                      | "confidence"
                      | "semantic"
                      | "florence",
                  )
                }
              >
                <option value="off">Hidden</option>
                <option value="depth">Depth</option>
                <option value="points">Point cloud</option>
                <option value="confidence">Confidence</option>
                <option value="semantic">Semantic classes</option>
                <option value="florence">Florence-2 notes</option>
              </select>
            </label>
            {reconstructionView === "florence" ? (
              <FlorenceNotes />
            ) : reconstructionView !== "off" ? (
              <figure className="rw-diagnostic">
                <img
                  src={`/realworld/da3-pilot/${reconstructionView}.png`}
                  alt={
                    reconstructionView === "depth"
                      ? "Relative depth of the Main Street photograph. Near pavement is darker."
                      : reconstructionView === "points"
                        ? "Point cloud from the same photograph, in the camera frame."
                        : reconstructionView === "semantic"
                          ? "SAM 3 classes for the same photograph. Cars and people are marked for removal from permanent geometry."
                          : "Model confidence for the same photograph."
                  }
                />
                <small>
                  DA3-BASE, one photograph at 42.27964, -83.74851. Relative
                  depth 0.24 to 4.24, median 0.95. Not metres, and not placed
                  on the street. Frame time stays in Data &amp; performance.
                </small>
              </figure>
            ) : null}
            <label>
              <input
                type="checkbox"
                checked={details}
                onChange={(e) => setDetails(e.target.checked)}
              />{" "}
              Facade textures and estimated markings
            </label>
            <label>
              <input
                type="checkbox"
                checked={labelsOn}
                onChange={(e) => setLabelsOn(e.target.checked)}
              />{" "}
              Scene labels
            </label>
          </div>
        </details>
        {world && <SessionTrace session={session} mode={mode} />}
      </aside>

      {(message || fault) && (
        <div
          className="rw-status rw-card"
          role={fault && !message ? "alert" : "status"}
        >
          {message && <span className="rw-spinner" aria-hidden="true" />}
          <div>
            {message || fault}
            {fatal ? (
              <p>
                <button
                  onClick={() =>
                    onRecover({
                      location: {
                        name: activeName,
                        at: world?.center ?? location.at,
                      },
                      radius,
                    })
                  }
                >
                  Rebuild scene
                </button>{" "}
                <a href="/map">Open the original map</a>
              </p>
            ) : (
              fault &&
              !message && (
                <p>
                  <button onClick={() => generate(location)}>
                    Retry scene
                  </button>
                </p>
              )
            )}
          </div>
        </div>
      )}

      {world && overlays && (
        <div className="rw-right">
          {mode !== "Overview" && hud && (
            <div className="rw-card rw-meters">
              <div>
                <strong>{Math.round(hud.kmh)}</strong>
                <span>km/h</span>
              </div>
              {mode === "Drive" && hud.vehicle && (
                <div>
                  <strong>{hud.vehicle.gear}</strong>
                  <span>gear</span>
                </div>
              )}
              {mode === "Drone" && (
                <div>
                  <strong>{Math.round(hud.agl)}</strong>
                  <span>m above ground</span>
                </div>
              )}
              <div>
                <strong>{Math.round(hud.heading) % 360}°</strong>
                <span>heading</span>
              </div>
              <div>
                <strong>{Math.round(hud.distanceM)}</strong>
                <span>m travelled</span>
              </div>
              {mode === "Drive" && hud.vehicle?.speedLimitKmh && (
                <div>
                  <strong>{Math.round(hud.vehicle.speedLimitKmh)}</strong>
                  <span>km/h limit</span>
                </div>
              )}
              {mode === "Drone" && (
                <div>
                  <strong>{hud.verticalSpeed.toFixed(1)}</strong>
                  <span>m/s vertical</span>
                </div>
              )}
              {motion && (
                <label className="rw-movement-speed">
                  Speed
                  <select
                    aria-label={modeLabel(mode) + " speed"}
                    value={movementRate}
                    onChange={(event) => {
                      const value = Number(event.target.value);
                      setMovementSpeed((current) => ({
                        ...current,
                        [mode]: value,
                      }));
                    }}
                  >
                    {movementRates.map((value) => (
                      <option key={value} value={value}>
                        {value}×
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {(mode === "Drive" ||
                mode === "Navigate" ||
                mode === "Drone") && (
                <button
                  onClick={() => engine.current?.cycleCamera()}
                  title="Change camera (C)"
                >
                  {camera}
                </button>
              )}
            </div>
          )}
          {streamStatus && mode !== "Overview" && (
            <div className="rw-card rw-edge" role="status">
              <small>{streamStatus}</small>
            </div>
          )}
          <Minimap
            world={world}
            position={hud}
            trajectory={mode === "Drive" && trajectory}
            route={mode === "Drone" ? flightRoute : (trip?.points ?? none)}
            recording={session.track}
            replayIndex={session.index}
            onPlace={pickPlace}
            recenter={() => engine.current?.recenter()}
            pick={
              mode === "Navigate"
                ? (at) =>
                    changeEndpoint({ at, name: "Minimap destination" }, false)
                : mode === "Drone" && editingPlan
                  ? (at) => setWaypoints((points) => [...points, at])
                  : undefined
            }
          />
        </div>
      )}

      {world && motion && (
        <div className="rw-touch" aria-label="Touch movement controls">
          {(mode === "Drone"
            ? [
                ["KeyW", "↑"],
                ["KeyA", "←"],
                ["KeyS", "↓"],
                ["KeyD", "→"],
                ["Space", "Climb"],
                ["Tab", "Descend"],
              ]
            : [
                ["KeyW", "↑"],
                ["KeyA", "←"],
                ["KeyS", "↓"],
                ["KeyD", "→"],
                ["Space", "Brake"],
              ]
          ).map(([code, text]) => (
            <button
              key={code}
              onPointerDown={(e) => touch(e, code, true)}
              onPointerUp={(e) => touch(e, code, false)}
              onPointerCancel={(e) => touch(e, code, false)}
              onLostPointerCapture={(e) => touch(e, code, false)}
            >
              {text}
            </button>
          ))}
        </div>
      )}

      <div className="rw-bottom">
        <span className="rw-run-state">
          {paused ? "Paused" : mode === "Drone" ? hud?.flightStatus : mode}
        </span>
        {hud && (
          <span className="rw-readout-coords">
            {hud.at[1].toFixed(5)}°, {hud.at[0].toFixed(5)}°
          </span>
        )}
        {hud && (
          <span
            className="rw-population-readout"
            aria-label="Ambient population"
            title="Simulated vehicles include parked vehicles. All pedestrians are simulated."
            data-observed={hud.population.observed}
            data-vehicles={hud.population.vehicles + hud.population.observed}
            data-pedestrians={hud.population.pedestrians}
            data-parked={hud.population.parked}
            data-historical={hud.population.historical}
          >
            {population.enabled
              ? `${hud.population.observed ? "Mixed" : "Simulated"} · ${hud.population.vehicles + hud.population.observed} vehicles · ${hud.population.pedestrians} pedestrians`
              : "Traffic off"}
          </span>
        )}
        <p className="rw-guide">{guide[mode]}</p>
      </div>

      <details className="rw-card rw-credits">
        <summary>Data &amp; performance</summary>
        <div>
          {world && (
            <label className="rw-select-row">
              Spatial validation
              <select
                aria-label="Spatial validation"
                disabled={!overlays}
                value={validation}
                onChange={(e) =>
                  setValidation(e.target.value as ValidationLayer)
                }
              >
                {validationLayers.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            </label>
          )}
          {world && validation === "Surveyed bridge profiles" && (
            <p>
              {world.roads.filter((r) => r.deckProfile).length} surveyed bridge
              spans in this window. USGS Washtenaw 2016 lidar, with estimated
              approaches.
            </p>
          )}
          {world && hud && (
            <p aria-label="Population data source">
              {population.enabled
                ? hud.population.observed
                  ? "Mixed coverage · U-M Magic Bus and simulated traffic"
                  : hud.population.historical
                    ? "Historical traffic counts · synthetic positions"
                    : "Synthetic traffic"
                : "Ambient traffic off"}
              {" · "}
              {hud.population.vehicles} simulated vehicles (
              {hud.population.parked} parked)
              {" · "}
              {hud.population.pedestrians} synthetic pedestrians ·{" "}
              {hud.population.observed} observed buses.
              {hud.population.feed === "unavailable" &&
                " Bus feed unavailable."}
              {hud.population.lastUpdate !== null &&
                ` Last successful bus update ${new Date(hud.population.lastUpdate).toLocaleTimeString()} (${hud.population.age} s ago).`}
              {hud.population.historical > 0 &&
                " Road weights use MDOT 2025 annual daily counts, retrieved Nov 29, 2026."}{" "}
              <a href="/realworld/mobility/SOURCES.md">
                Actor models and licenses
              </a>
            </p>
          )}
          {world && (
            <p>
              {dataLabel[world.source]} ·{" "}
              {world.elevationSource ??
                (world.originElevation === null
                  ? "Flat ground fallback"
                  : "Terrain Tiles elevation")}
              {world.truncated ? " · Inventory capped" : ""}
              {world.missing ? " · Some map tiles unavailable" : ""}
              {world.quality.rejected > 0 &&
                ` · ${world.quality.rejected} invalid records excluded`}
              {world.quality.duplicates > 0 &&
                ` · ${world.quality.duplicates} duplicate records removed`}
            </p>
          )}
          {world && (
            <p>
              {world.signs.length} mapped façade names ·{" "}
              {world.counts.pavedJunctions} paved junctions ·{" "}
              {world.counts.mappedHeights} tagged heights ·{" "}
              {world.counts.lidarHeights} lidar-derived ·{" "}
              {world.counts.estimatedHeights} estimated or unspecified
            </p>
          )}
          {realityProfile(graphics) && hud?.capture && (
            <div className="rw-capture-info">
              <strong>Historical survey coverage</strong>
              <p>
                <a href="/realworld/REALITY_ASSETS.md">
                  Rendering assets and licenses
                </a>
              </p>
              {hud.capture.coverage === "outside" ? (
                <p>
                  This scene is outside the Ann Arbor capture. Buildings and
                  vegetation use mapped geometry and illustrative materials.
                </p>
              ) : (
                <>
                  <p>
                    {hud.capture.coverage === "partial"
                      ? "Partial scene coverage"
                      : "Within the capture footprint"}{" "}
                    · USDA aerial imagery {hud.capture.imagery} · USGS roof
                    slopes {hud.capture.slope}
                  </p>
                  <p>
                    {hud.capture.points.toLocaleString()} canopy samples on{" "}
                    {hud.capture.trees.toLocaleString()} matched trees. Other
                    trees use illustrative crowns.
                  </p>
                  {hud.capture.imagery === "unavailable" && (
                    <small>
                      The aerial image could not load. Switch rendering profiles
                      to retry.
                    </small>
                  )}
                </>
              )}
            </div>
          )}
          {hud && (
            <p>
              {Math.round(hud.fps)} fps · p95 {hud.p95.toFixed(1)} ms · median{" "}
              {hud.medianMs.toFixed(1)} ms · p99 {hud.p99.toFixed(1)} ms · 1%
              low {hud.lowFps.toFixed(1)} fps · {hud.stepMs.toFixed(2)} ms
              dynamics per drawn frame · {hud.drawCalls} draws ·{" "}
              {hud.triangles.toLocaleString()} triangles · {hud.objects} GPU
              geometries · {hud.textures} GPU textures
              {graphics === "Reality+" &&
                ` · ${hud.skyline.buildings} distant buildings in ${hud.skyline.loaded} chunks · ${hud.skyline.pending} requests · ${hud.skyline.cached} cached`}
              {hud.vehicle &&
                ` · ${hud.vehicle.model} model ${hud.vehicle.asset} · ${hud.vehicle.surface} · grade ${hud.vehicle.gradePercent.toFixed(1)}%`}
              {hud.vehicle?.trailerAngle != null &&
                ` · articulation ${Math.round(hud.vehicle.trailerAngle)}°`}
            </p>
          )}
          {world && (
            <p>
              {world.places
                .filter((item) => item.kind !== "street")
                .length.toLocaleString()}{" "}
              named places and buildings ·{" "}
              {world.places.filter((item) => item.kind === "street").length}{" "}
              street label anchors
            </p>
          )}
          {world && (
            <p>
              {Math.round(elapsed)} ms scene ready ·{" "}
              {Math.round(world.acquireMs)} ms data · {Math.round(world.meshMs)}{" "}
              ms worker mesh
            </p>
          )}
          <p>
            <a href="https://www.openstreetmap.org/copyright">
              OpenStreetMap contributors
            </a>{" "}
            · <a href="https://openfreemap.org/">OpenFreeMap</a> ·{" "}
            <a href="https://openmaptiles.org/">OpenMapTiles</a> ·{" "}
            <a href="https://registry.opendata.aws/terrain-tiles/">
              AWS Terrain Tiles
            </a>
          </p>
          {world?.source !== "openfreemap" && (
            <p>
              <a href="https://data.a2gov.org/city-of-ann-arbor/street-trees">
                Ann Arbor trees
              </a>{" "}
              ·{" "}
              <a href="https://www.usgs.gov/3d-elevation-program">USGS 3DEP</a>
            </p>
          )}
          <p>
            <a href="/realworld/capture/campus-facades-license.txt">
              Campus façade photography · w_lemay, CC BY-SA 2.0
            </a>
            . Weather, daylight, road users, signal timing and perception
            overlays are simulated.{" "}
            <a href="https://polyhaven.com/a/asphalt_04">Poly Haven asphalt</a>{" "}
            (CC0). Central Ann Arbor imagery is a historical{" "}
            <a href="https://imagery.geoplatform.gov/iipp/rest/services/NAIP/NAIP2022_CONUS/ImageServer">
              USDA NAIP 2022
            </a>{" "}
            aerial photograph.
          </p>
          <p>
            Façades, sign designs and street markings are illustrative. Signs
            use mapped names. Mapped objects use recorded locations.{" "}
            <a href="/realworld/OPEN_GEO_WORLD_LICENSE.txt">
              OpenGeoWorld license
            </a>
          </p>
        </div>
      </details>
      <div className="rw-attribution">
        <a href="https://www.openstreetmap.org/copyright">
          © OpenStreetMap contributors
        </a>
      </div>
    </section>
  );
}
