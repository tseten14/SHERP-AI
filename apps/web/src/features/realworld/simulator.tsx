"use client";

import {
  startTransition,
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  distance,
  type Journey,
  type Place,
} from "@/components/navigation/routes";
import { cellAt } from "./city-scenes";
import { detailRadii, detailRadius, insideDetail, isDetailRadius } from "./detail-scene";
import { OfflinePack } from "./offline-pack";
import { insidePack, type OfflineNetwork } from "./offline-network";
import { avoidsPoint } from "./traffic-advisories";
import { unmappedRouteStart } from "./route-coverage";
import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { StudioIcon } from "@/components/studio-icon";
import { useWorkspaceGeography, useWorkspacePath } from "@/components/workspace/context";
import { Explorer, type Snapshot } from "./explorer";
import {
  annArbor,
  campus,
  radii,
  type Radius,
  type Coord,
} from "./geo";
import { defaultProfile, initialProfile, saveProfile } from "./render-preference";
import { RealityControls, CameraRigControls } from "./reality-controls";
import { PlaceLabels } from "./place-labels";
import { defaultRoutePlaces, type ScenePlace, type ScreenPlace } from "./places";
import { Minimap } from "./minimap";
import { overlayLocation, useGeoDataOverlay } from "./geodata-overlay";
import { validationLayers, type ValidationLayer } from "./spatial-diagnostics";
import { VehicleAudio } from "./vehicle-audio";
import {
  loadedSemitrailer,
  playerChoiceClass,
  playerVehicles,
  type PlayerChoice,
} from "./player-vehicle";
import {
  defaultLayers,
  defaultReconstructionView,
  realityProfile,
  type Quality,
  type ReconstructionView,
} from "./render";
import { streetLayers, type StreetLayer } from "./street-inventory";
import { ObjectInspector } from "./object-inspector";
import { nearestSceneObject, type SceneObject } from "./scene-object";
import { SessionTrace, useSessionTrace } from "./session-trace";
import { emptyTransit, subscribeTransit } from "./transit-observations";
import { defaultPopulation } from "./population";
import { PopulationControls } from "./population-controls";
import { LocationSearch } from "./search";
import type { World, WorldMessage } from "./world.worker";

const [start, destination] = defaultRoutePlaces;
const compass = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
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
  const query = useSearchParams();
  const [network, setNetwork] = useState<OfflineNetwork>();
  const offline = query.get("driving") === "offline";
  const prepared = !offline
    ? null
    : query.get("scenes") === "local"
      ? "local"
      : "detail";
  const requestedRadius = Number(query.get("radius"));
  const savedRadius = isDetailRadius(requestedRadius) ? requestedRadius : detailRadius;
  const [boot, setBoot] = useState<SceneStart & { attempt: number }>(() => {
    const at = overlayLocation(query);
    return { location: at ? { at, name: "GeoData map coverage" } : start, radius: 2000, attempt: 0 };
  });
  const initial = useMemo<SceneStart>(
    () =>
      offline && !boot.attempt
        ? {
            ...boot,
            location: start,
            radius: prepared === "detail" ? savedRadius : 1000,
          }
        : boot,
    [offline, prepared, savedRadius, boot],
  );
  return (
    <SimulationDesk
      key={`${boot.attempt}-${prepared}-${initial.radius}`}
      offline={offline}
      prepared={prepared}
      network={network}
      changeMode={(nextOffline, radius) => {
        const next = new URL(window.location.href);
        if (nextOffline) next.searchParams.set("driving", "offline");
        else next.searchParams.delete("driving");
        next.searchParams.delete("scenes");
        if (nextOffline && isDetailRadius(radius) && radius !== detailRadius)
          next.searchParams.set("radius", String(radius));
        else next.searchParams.delete("radius");
        if (nextOffline !== offline) setNetwork(undefined);
        setBoot({ location: start, radius: detailRadius, attempt: 0 });
        window.history.replaceState(null, "", next);
      }}
      changeNetwork={setNetwork}
      initial={initial}
      onRecover={(scene) => setBoot({ ...scene, attempt: boot.attempt + 1 })}
    />
  );
}
const diagnostics = {
  depth: {
    width: 504,
    height: 378,
    alt: "Relative depth of the Main Street photograph. Near pavement is darker.",
  },
  points: {
    width: 480,
    height: 360,
    alt: "Point cloud from the same photograph, in the camera frame.",
  },
  semantic: {
    width: 384,
    height: 288,
    alt: "SAM 3 classes for the same photograph. Cars and people are marked for removal from permanent geometry.",
  },
  confidence: {
    width: 504,
    height: 378,
    alt: "Model confidence for the same photograph.",
  },
};

function ReconstructionPreview({ view }: { view: keyof typeof diagnostics }) {
  const [missing, setMissing] = useState(false);
  const { width, height, alt } = diagnostics[view];
  if (missing)
    return (
      <p className="rw-diagnostic">
        This installation has no saved reconstruction preview.
      </p>
    );
  return (
    <figure className="rw-diagnostic">
      <Image
        src={`/realworld/da3-pilot/${view}.png`}
        width={width}
        height={height}
        alt={alt}
        unoptimized
        loading="eager"
        onError={() => setMissing(true)}
      />
      <small>
        DA3-BASE, one photograph at 42.27964, -83.74851. Relative depth 0.24
        to 4.24, median 0.95. Values are unitless. Frame time stays in Data
        &amp; performance.
      </small>
    </figure>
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

function ExploreLocationShortcut({ onPick }: { onPick: (at: Coord) => void }) {
  const geography = useWorkspaceGeography();
  return geography ? (
    <button type="button" onClick={() => onPick(geography.center)}>
      Use Explore location
    </button>
  ) : null;
}

function SimulationDesk({
  offline,
  prepared,
  network,
  changeMode,
  changeNetwork,
  initial,
  onRecover,
}: {
  offline: boolean;
  prepared: "local" | "detail" | null;
  network?: OfflineNetwork;
  changeMode: (offline: boolean, radius: Radius) => void;
  changeNetwork: (network: OfflineNetwork) => void;
  initial: SceneStart;
  onRecover: (scene: SceneStart) => void;
}) {
  const activePath = useWorkspacePath();
  const active = activePath === "/maps/realworld-simulation";
  const overlayQuery = useSearchParams();
  const approvedLayer = useGeoDataOverlay(overlayQuery, active);
  const overlayCenter = overlayLocation(overlayQuery);
  const [paused, setPaused] = useState(false);
  const [hour, setHour] = useState(14);
  const audio = useRef<VehicleAudio | null>(null);
  const [audioState, setAudioState] = useState<"off" | "starting" | "on">("off");
  const [audioIssue, setAudioIssue] = useState("");
  async function toggleAudio(enabled: boolean) {
    setAudioIssue("");
    if (!enabled) {
      audio.current?.close();
      audio.current = null;
      setAudioState("off");
      return;
    }
    if (audio.current) return;
    setAudioState("starting");
    let system: VehicleAudio | null = null;
    try {
      system = new VehicleAudio();
      audio.current = system;
      await system.start();
      if (audio.current === system) setAudioState("on");
    } catch {
      if (audio.current !== system) return;
      system?.close();
      audio.current = null;
      setAudioState("off");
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
  const seasonDay = 172;
  const [vehicleId, setVehicleId] = useState<PlayerChoice>("car");
  const [daylightCycle, setDaylightCycle] = useState(false);
  const [weather, setWeather] = useState<
    "clear" | "overcast" | "rain" | "snow"
  >("clear");
  const [overlays, setOverlays] = useState(true);
  const [rigHeight, setRigHeight] = useState(4);
  const [rigAngle, setRigAngle] = useState(18);
  const [perception, setPerception] = useState(false);
  const [population, setPopulation] = useState(() =>
    prepared === "detail" && !initial.attempt
      ? { ...defaultPopulation, animation: "full" as const }
      : defaultPopulation,
  );
  const [labelsOn, setLabelsOn] = useState(true);
  const [object, setObject] = useState<SceneObject>();
  const [inspect, setInspect] = useState(false);
  const session = useSessionTrace();
  const capture = session.capture;
  const [scenario, setScenario] = useState("solo");
  const leadStop = scenario === "lead-stop";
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
  const [fullscreen, setFullscreen] = useState(false);
  const [fullscreenError, setFullscreenError] = useState("");
  useEffect(() => {
    const update = () => {
      setFullscreen(document.fullscreenElement === shell.current);
      setFullscreenError("");
    };
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, []);
  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (shell.current?.requestFullscreen) await shell.current.requestFullscreen();
      else setFullscreenError("Fullscreen is unavailable in this browser.");
    } catch {
      setFullscreenError("Fullscreen was blocked. Check your browser settings.");
    }
  }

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
  const [radius, setRadius] = useState<Radius>(initial.radius);
  const [selectedProfile, setGraphics] = useState<Quality | null>(null);
  const graphics = selectedProfile ?? defaultProfile;
  const [details, setDetails] = useState(true);
  const [layers, setLayers] = useState(defaultLayers);
  const [experimentalGround, setExperimentalGround] = useState(false);
  const [detailedStreet, setDetailedStreet] = useState(true);
  const [reconstructionView, setReconstructionView] =
    useState<ReconstructionView>(defaultReconstructionView);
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
  const [from, setFrom] = useState<Place | undefined>(
      initial.location === start ? start : undefined,
    ),
    [to, setTo] = useState<Place | undefined>(
      initial.location === start ? destination : undefined,
    );
  const [routes, setRoutes] = useState<Journey[]>([]),
    [choice, setChoice] = useState(0),
    [routeNote, setRouteNote] = useState("");
  const [playing, setPlaying] = useState(false),
    [rate, setRate] = useState(1);
  const resetSimulation = useCallback(() => {
    engine.current?.reset();
    setPlaying(false);
  }, []);
  const [graphicsPanelOpen, setGraphicsPanelOpen] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  useEffect(() => {
    if (audioState !== "on") return;
    const sync = () =>
      audio.current?.setActive(active && !paused && !fatal && !document.hidden);
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, [active, audioState, fatal, paused]);
  useEffect(() => {
    if (audioState === "on" && hud?.vehicle)
      audio.current?.update(
        playerChoiceClass(vehicleId),
        hud.kmh,
        hud.vehicle.gear,
        weather === "rain",
      );
  }, [audioState, hud, vehicleId, weather]);
  const trip = routes[choice];
  const detour = useRef<{ installed?: Journey; tried: boolean; abort?: AbortController }>({ tried: false });
  const truckArrivalOffset =
    vehicleId === "truck" && trip && to
      ? Math.round(distance(trip.points.at(-1)!, to.at))
      : 0;
  const sceneName = useRef(initial.location.name);
  const daylightAt = useRef<number | null>(null);
  const advanceDaylight = useEffectEvent((seconds: number) => {
    const last = daylightAt.current;
    if (!daylightCycle || last === null || seconds < last) {
      daylightAt.current = seconds;
      return;
    }
    // Refresh lighting once per simulated second, retaining fractional time.
    const delta = seconds - last;
    if (delta < 1) return;
    daylightAt.current = seconds;
    setHour((hour) => (hour + delta / 60) % 24);
  });

  useEffect(() => {
    let currentCell = -1;
    let instance: Explorer;
    let arrived = false;
    const element = canvas.current!;
    const reportFailure = (reason: string) =>
      queueMicrotask(() => {
        setFatal(true);
        setMessage("");
        setFault(reason);
      });
    const stopScene = (reason: string) => {
      if (engine.current !== instance) return;
      ++sequence.current;
      worker.current?.terminate();
      worker.current = null;
      query.current?.abort();
      engine.current = null;
      instance.setActive(false);
      setPlaying(false);
      setStreamStatus("");
      reportFailure(reason);
    };
    const lost = (e: Event) => {
      e.preventDefault();
      stopScene(
        "The graphics device lost the scene. Rebuild it to resume at this location.",
      );
    };
    try {
      instance = new Explorer(
        element,
        (snapshot) => {
          const atDestination = snapshot.progress === 1;
          if (atDestination && !arrived) {
            // Commit arrival with the stopped playback state in the same batch.
            setHud(snapshot);
            setPlaying(false);
          } else {
            startTransition(() => setHud(snapshot));
          }
          arrived = atDestination;
          capture(snapshot);
          advanceDaylight(snapshot.simulationSeconds);
        },
        setCamera,
        setLabels,
        resetSimulation,
        (center, radius) => {
          if (
            prepared === "detail" ||
            (prepared && currentCell === cellAt(center))
          )
            return;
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
          worker.current.postMessage({ id, center, radius, offline, prepared });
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
    const preferred =
      prepared === "detail" && !initial.attempt
        ? "Reality+"
        : initialProfile(Boolean(initial.attempt));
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
            currentCell = cellAt(packet.world.center);
            setWorld(packet.world);
            setObject(undefined);
            setSelected(undefined);
          }
          setStreamStatus("");
        } catch {
          status.retryAt = performance.now() + 3500;
          setStreamStatus(
            prepared
              ? "The saved scene is unavailable here. Choose another location."
              : "Next area unavailable. Retrying as needed.",
          );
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
        instance.setWorld(packet.world, prepared === "detail");
        if (prepared === "detail")
          setHud((current) => current && { ...current, preparedReady: false });
        currentCell = cellAt(packet.world.center);
        setWorld(packet.world);
        setActiveName(sceneName.current);
        setElapsed(performance.now() - loadStart.current);
      } catch {
        setFault(
          "The scene could not be uploaded to the graphics device. Try a smaller radius.",
        );
      }
    };
    builder.onerror = () =>
      stopScene(
        "The world generation worker stopped. Rebuild the scene to try again.",
      );
    loadStart.current = performance.now();
    builder.postMessage({
      id: ++sequence.current,
      offline,
      prepared,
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
  }, [capture, initial, offline, prepared, resetSimulation]);

  useEffect(() => {
    engine.current?.setActive(active);
  }, [active]);
  useEffect(() => {
    if (selectedProfile) engine.current?.settings(selectedProfile, details);
  }, [selectedProfile, details]);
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
    engine.current?.setLabelsEnabled(labelsOn && overlays);
  }, [labelsOn, overlays]);
  useEffect(() => {
    engine.current?.setCameraRig(rigHeight, rigAngle);
  }, [rigHeight, rigAngle]);
  const transitInRange =
    !offline && !!world && annArbor([...world.center, ...world.center]);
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
    if (trip && detour.current.installed === trip) {
      detour.current.installed = undefined;
    } else {
      detour.current = { tried: false };
      engine.current?.setJourney(trip, leadStop, !offline, scenario === "roadworks");
    }
    const session = detour.current;
    return () => session.abort?.abort();
  }, [trip, leadStop, offline, scenario]);

  useEffect(() => {
    engine.current?.setPlayback(playing, rate);
  }, [playing, rate]);

  // A persistent mapped obstacle gets at most one automatic search per
  // journey. Moving traffic, bus stops and pedestrians never call the API.
  const obstruction = hud?.obstruction;
  useEffect(() => {
    const session = detour.current, driver = engine.current;
    if (!trip || !world || !playing || paused || !driver || !obstruction ||
        !driver.hasObstruction || leadStop || session.tried) return;
    session.tried = true;
    const request = new AbortController();
    session.abort = request;
    const origin = trip.points[0], destination = trip.points.at(-1)!;
    setRouteNote("Checking for a route around a mapped obstruction…");
    const usable = (candidate: Journey) =>
      avoidsPoint(candidate.points, obstruction) &&
      (prepared !== "detail" || candidate.points.every((at) => insideDetail(at, world.radius))) &&
      (offline || unmappedRouteStart(candidate, world) === undefined);
    const install = (candidate: Journey) => {
      if (request.signal.aborted || driver !== engine.current ||
          !usable(candidate) || !driver.tryDetour(candidate)) return false;
      session.installed = candidate;
      setChoice(0);
      setRoutes([candidate]);
      setRouteNote("Rerouted around a mapped obstruction.");
      return true;
    };
    async function search() {
      if (routes.some(candidate => candidate !== trip && install(candidate))) return;
      if (offline) {
        if (network && vehicleId === "car" && install(network.route(origin, destination, obstruction))) return;
      } else {
        const params = new URLSearchParams({
          from: origin.join(","), to: destination.join(","), mode: "auto",
          vehicle: vehicleId, avoid: obstruction!.join(","),
        });
        const response = await fetch("/api/map/route?" + params, {
          signal: AbortSignal.any([request.signal, AbortSignal.timeout(16000)]),
        });
        if (!response.ok) throw Error("Route service unavailable");
        const result = await response.json();
        if (result.routes?.some(install)) return;
      }
      if (!request.signal.aborted) setRouteNote("No compatible detour. The original route is still selected.");
    }
    void search().catch(() => {
      if (!request.signal.aborted) setRouteNote("Detour unavailable. The original route is still selected.");
    });
  }, [trip, world, playing, paused, obstruction, leadStop, routes, offline, network, vehicleId, prepared]);
  function selectMapSource(nextOffline: boolean, nextRadius = radius) {
    if (nextOffline === offline && nextRadius === radius) return;
    // Stop the outgoing scene before the URL changes. React unmounts it later.
    ++sequence.current;
    worker.current?.terminate();
    worker.current = null;
    query.current?.abort();
    engine.current?.setActive(false);
    changeMode(nextOffline, nextRadius);
  }

  function generate(p: Place, range = radius) {
    if (!worker.current) return;
    if (prepared === "detail" && p !== start) {
      setFault(
        `Choose a route within the saved ${radiusLabel(radius)} scene, or switch to Online.`,
      );
      return;
    }
    if (offline && !insidePack(p.at)) {
      setFault("Outside local coverage. Choose Ann Arbor or return to Online.");
      return;
    }
    stream.current = { id: 0, retryAt: 0, replacing: true };
    setStreamStatus("");
    session.finish();
    session.setReplay(false);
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
    setFrom(p === start ? start : undefined);
    setTo(p === start ? destination : undefined);
    loadStart.current = performance.now();
    worker.current.postMessage({
      offline,
      prepared,
      center: p.at,
      radius: range,
      id: ++sequence.current,
    });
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

  function reverseTrip() {
    if (!to) return;
    // A return trip needs fresh one-way, clearance and vehicle restriction checks.
    const returnTo = from ?? {
      at: hud?.at ?? world?.center ?? campus,
      name: "Previous position",
    };
    changeEndpoint(to, true);
    setTo(returnTo);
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
    if (!offline && !isLocal) {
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
      if (offline) {
        if (!network) throw Error("Prepare local streets first.");
        if (vehicleId === "truck")
          throw Error(
            "Return to Online for truck access and clearance routing.",
          );
        const route = network.route(origin.at, to.at);
        if (
          prepared === "detail" &&
          ![origin.at, to.at, ...route.points].every((at) => insideDetail(at, radius))
        )
          throw Error(
            `This route leaves the saved ${radiusLabel(radius)} scene. Choose a closer route or switch to Online.`,
          );
        setRoutes([route]);
        setRouteNote(
          "Simulated car route · snaps within 125 m. Uses mapped turns and one-way streets.",
        );
        return;
      }
      const response = await fetch(
        "/api/map/route?" +
          new URLSearchParams({
            from: origin.at.join(","),
            to: to.at.join(","),
            mode: "auto",
            vehicle: vehicleId,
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
      const mapped = options.filter(
        (route) => unmappedRouteStart(route, world) === undefined,
      );
      if (!mapped.length) {
        setRouteNote(
          "The routing service returned roads missing from this map. Choose another destination or try a different route.",
        );
        return;
      }
      setRoutes(mapped);
      setRouteNote(
        mapped.length !== options.length
          ? "Showing routes supported by the loaded map."
          : vehicleId === "truck"
            ? "Truck route uses mapped access, clearance and weight limits."
            : "",
      );
    } catch (e) {
      if (!request.signal.aborted)
        setRouteNote(e instanceof Error ? e.message : "Routing unavailable.");
    }
  }

  const sceneReady = !!world;
  const preparingGpu = prepared === "detail" && !!world && !hud?.preparedReady;
  const scenarioControls = useMemo(
    () => sceneReady && (
      <details className="rw-card rw-settings rw-scenario" open>
        <summary>Scenario controls</summary>
        <div>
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
            Advance daylight at 60× simulation time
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
          {["Cinematic", "Chase"].includes(camera) && (
            <CameraRigControls
              height={rigHeight}
              angle={rigAngle}
              setHeight={setRigHeight}
              setAngle={setRigAngle}
            />
          )}
          {perception && overlays && (
            <small>
              Boxes use simulation data. Lines project two seconds of motion.
              The amber outline shows the stopping distance on your route.
              Range returns sample mapped walls within 40 m.
            </small>
          )}
          <label className="rw-select-row">
            Camera
            <select
              aria-label="Camera"
              value={camera}
              onChange={(e) => engine.current?.setCamera(e.target.value)}
            >
              {["Chase", "Overhead", "Driver view", "Cinematic", "Free orbit"].map(
                (name) => <option key={name}>{name}</option>,
              )}
            </select>
          </label>
        </div>
      </details>
    ),
    [
      sceneReady,
      weather,
      hour,
      daylightCycle,
      population,
      perception,
      overlays,
      camera,
      rigHeight,
      rigAngle,
    ],
  );
  function seekTimeline(next: number) {
    setPlaying(false);
    const timeline = engine.current?.seekRoute(next) ?? next;
    setHud((current) => current && { ...current, timeline });
  }

  const fraction = hud?.progress ?? 0;
  const timeline = hud?.timeline ?? 0;
  const duration = hud?.duration || trip?.seconds || 0;
  const heading = Math.round(hud?.heading ?? 0) % 360;
  const speedLimit = hud?.vehicle?.speedLimitKmh;
  const playback = trip && (
    <div className="rw-playback">
      <button
        className="rw-primary"
        disabled={preparingGpu}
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
      {preparingGpu && (
        <small role="status">
          Loading the saved roads, lane markings, and objects into graphics memory.
        </small>
      )}
      <button onClick={resetSimulation}>Restart</button>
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
  );
  const fingerprint = hud && hud.at.map((v) => v.toFixed(5)).join(", ");
  return (
    <section
      className="rw-shell rw-console"
      data-inspector={inspectorOpen}
      data-inspecting={inspect}
      data-render-profile={graphics}
      data-prepared-ready={
        prepared === "detail" ? sceneReady && !preparingGpu : undefined
      }
      ref={shell}
      aria-label="Driving Simulation"
    >
      <canvas
        className="rw-world"
        ref={canvas}
        tabIndex={0}
        aria-label="Interactive 3D world"
        aria-description="Drag to look around. Recenter resets the camera angle."
        title="Drag to look around"
        onClick={(e) => {
          if (!inspect || !world) return;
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
        data-player-model={hud?.vehicle?.model}
        data-player-asset={hud?.vehicle?.asset}
        data-tripo-static={hud?.generatedStreetInstances ?? 0}
        data-step-ms={hud?.stepMs}
        data-simulation-seconds={hud?.simulationSeconds}
        data-acquire-ms={world?.acquireMs}
        data-mesh-ms={world?.meshMs}
        data-guidance-arrows={hud?.guidanceArrows ?? 0}
        data-ready={!!world}
        data-coordinates={fingerprint}
        data-scene-center={world?.center.join(",")}
        data-scene-radius={world?.radius}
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
          <h1>Driving</h1>
        </div>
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
            onClick={resetSimulation}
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
          <button type="button" aria-pressed={fullscreen} onClick={toggleFullscreen}>
            {fullscreen ? "Exit fullscreen" : "Fullscreen"}
          </button>
        </div>
      </header>
      {fullscreenError && (
        <div className="rw-card rw-fullscreen-error" role="alert">
          {fullscreenError}
          <button type="button" onClick={() => setFullscreenError("")}>Dismiss</button>
        </div>
      )}

      <aside
        className="rw-rail"
        id="scene-inspector"
        aria-label="Scene inspector"
        hidden={!inspectorOpen}
      >
        <section className="rw-card rw-source" aria-label="Driving map source">
          <OfflinePack
            offline={offline}
            select={selectMapSource}
            change={changeNetwork}
          />
        </section>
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
                setInspectorOpen(true);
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
                ? offline
                  ? prepared === "detail"
                    ? preparingGpu
                      ? "PRELOADING SAVED SCENE"
                      : "SAVED ANN ARBOR SCENE"
                    : "LOCAL SCENE · STREAMING"
                  : "SCENE READY"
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
          <ExploreLocationShortcut
            onPick={(at) => generate({ at, name: "Explore map center" })}
          />
          <LocationSearch
            offline={offline}
            label="Find a location"
            onPick={(p) => generate(p)}
          />
          <label className="rw-select-row">
            Scene radius
            <select
              disabled={prepared === "local"}
              value={radius}
              onChange={(e) => {
                const next = Number(e.target.value) as Radius;
                if (prepared === "detail") selectMapSource(true, next);
                else generate(location, next);
              }}
            >
              {(prepared === "detail" ? detailRadii : radii).map((r) => (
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

        {scenarioControls}
        <section
          className="rw-card rw-navigation"
          aria-label="Route planner"
          aria-busy={!world && !fatal}
          inert={!world || fatal}
        >
          <div className="rw-plan-heading">
            <h2 className="studio-heading">
              <StudioIcon name="route" tone="blue" />
              Route planner
            </h2>
            <button
              type="button"
              onClick={reverseTrip}
              disabled={!to}
              aria-label="Swap origin and destination"
              title="Swap origin and destination"
            >
              <svg aria-hidden="true" viewBox="0 0 18 18" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6">
                <path d="M2 6 5.5 2.5 9 6M5.5 3v12M9 12l3.5 3.5L16 12m-3.5 3V3" />
              </svg>
              Swap
            </button>
          </div>
          <label className="rw-select-row">
            Vehicle
            <select
              aria-label="Player vehicle"
              value={vehicleId}
              disabled={!world || fatal}
              onChange={(e) => {
                query.current?.abort();
                setVehicleId(e.target.value as PlayerChoice);
                setPlaying(false);
                setRoutes([]);
                setChoice(0);
                setRouteNote("");
              }}
            >
              {playerVehicles.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
          </label>
          {vehicleId === "truck" && (
            <small>
              Loaded semitrailer · {loadedSemitrailer.length} m long ·{" "}
              {loadedSemitrailer.height} m high ·{" "}
              {loadedSemitrailer.grossTonnes.toFixed(1)} t
            </small>
          )}
          <label>
            <input
              type="checkbox"
              checked={audioState !== "off"}
              onChange={(e) => void toggleAudio(e.target.checked)}
            />{" "}
            Vehicle audio
          </label>
          {audioIssue && <small role="status">{audioIssue}</small>}
          <LocationSearch
            key={"origin-" + from?.at.join(",")}
            offline={offline}
            label="Origin"
            placeholder={from?.name ?? "Current position"}
            onPick={(p) => changeEndpoint(p, true)}
          />
          <LocationSearch
            key={"destination-" + to?.at.join(",")}
            offline={offline}
            label="Destination"
            placeholder={to?.name ?? "Search or pick on the minimap"}
            onPick={(p) => changeEndpoint(p, false)}
          />
          {to && <small className="rw-selection">To {to.name}</small>}
          <button
            className="rw-primary"
            type="button"
            disabled={!to || Boolean(message) || (offline && !network)}
            onClick={() => void planRoute()}
          >
            Calculate route
          </button>
          {routeNote && <small role="status">{routeNote}</small>}
          {truckArrivalOffset > 20 && (
            <small>
              Truck route ends {truckArrivalOffset} m from the destination on
              a mapped road.
            </small>
          )}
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
                    value={scenario}
                    onChange={(e) => {
                      setPlaying(false);
                      setScenario(e.target.value);
                    }}
                  >
                    <option value="solo">Solo route</option>
                    <option value="lead-stop">Lead vehicle stop</option>
                    <option value="roadworks">Road closure</option>
                  </select>
                </label>
              )}
              {scenario === "roadworks" && (
                <small role="status">{hud?.obstruction
                  ? "Simulated roadworks · checks for a detour during playback."
                  : "No clear space to place roadworks in this scene."}</small>
              )}
              {leadStop && trip.offsets.at(-1)! >= 60 && (
                <div
                  className="rw-following"
                  aria-label="Simulated traffic scenario"
                  role="group"
                >
                  <small>
                    Simulated vehicles follow the route. The lead vehicle brakes
                    once and resumes.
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
              {hud?.routeMissingRoad && (
                <p role="status" className="rw-selection">
                  A road on this route is missing from the loaded map.
                </p>
              )}
              {hud?.yieldingToTraffic && (
                <p role="status" className="rw-selection">
                  {hud.stoppingAtSign ? "Stop sign. Waiting for a clear exit." : "Yielding to traffic."}
                </p>
              )}
              <p className="rw-maneuver">
                {fraction >= 1
                  ? "Arrived"
                  : hud?.maneuver || "See the route on the minimap"}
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
                onChange={(event) => seekTimeline(event.currentTarget.valueAsNumber)}
                onKeyDown={(event) => {
                  // The HUD can lag the simulation by one snapshot. A range
                  // already showing an endpoint emits no native change there.
                  if (event.key !== "Home" && event.key !== "End") return;
                  event.preventDefault();
                  seekTimeline(event.key === "Home" ? 0 : 1);
                }}
              />
              <small>
                {(trip.km * (1 - fraction)).toFixed(2)} km remaining ·{" "}
                {Math.ceil((duration * (1 - timeline)) / 60)} min
              </small>
              {(inspectorOpen || !overlays || !world || !hud) && playback}
            </>
          )}
        </section>

        <details
          className="rw-card rw-settings"
          onToggle={(e) => setGraphicsPanelOpen(e.currentTarget.open)}
        >
          <summary className="studio-heading">
            <StudioIcon name="layers" tone="mint" />
            Layers &amp; graphics
          </summary>
          {graphicsPanelOpen && (
            <div>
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
                    ? "2024 aerial imagery · central Ann Arbor"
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
                <ReconstructionPreview
                  key={reconstructionView}
                  view={reconstructionView}
                />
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
          )}
        </details>
        {world && <SessionTrace session={session} mode="Navigate" />}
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
                        at: world?.requestedCenter ?? world?.center ?? location.at,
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
          {approvedLayer.requested && (
            <section className="rw-card rw-edge" aria-label="GeoData map overlay">
              <small role="status">
                {approvedLayer.error ?? (approvedLayer.data
                  ? `GeoData overlay · ${approvedLayer.data.features.length} features`
                  : "Loading GeoData map version…")}
              </small>
              {overlayCenter && (
                <button type="button" onClick={() => generate({ at: overlayCenter, name: "GeoData map coverage" })}>
                  Center on overlay
                </button>
              )}
            </section>
          )}
          {trip && hud && (
            <div
              className="rw-card rw-next"
              aria-label="Route guidance"
              data-attention={hud.contact || hud.routeMissingRoad ? "blocked" : hud.yieldingToTraffic ? "wait" : "route"}
            >
              <strong>
                {fraction >= 1
                  ? "Destination reached"
                  : hud.routeMissingRoad
                    ? "Road unavailable · choose another route"
                    : paused || !playing
                    ? fraction
                      ? "Route paused"
                      : "Route preview"
                    : hud.contact
                      ? "Blocked · choose another route"
                      : hud.yieldingToTraffic
                        ? hud.stoppingAtSign
                          ? "Stop sign · resumes automatically"
                          : "Yielding · resumes automatically"
                        : hud.turnMetres != null
                          ? `In ${hud.turnMetres} m`
                          : `${Math.round(trip.km * 1000 * (1 - fraction))} m remaining`}
              </strong>
              {fraction < 1 && (
                <span>{hud.maneuver || "Continue to destination"}</span>
              )}
              {perception && hud.decision && fraction < 1 && (
                <div className="rw-decision" role="group" aria-label="Simulated driving decisions">
                  <b>{hud.decision.behavior}</b>
                  {hud.decision.signal && <span>Signal · {hud.decision.signal}</span>}
                  {hud.decision.object && <span>{hud.decision.object} · {hud.decision.gap?.toFixed(1)} m to stop point</span>}
                  {hud.decision.ttc !== undefined && (
                    <span>Projected contact · {hud.decision.ttc.toFixed(1)} s</span>
                  )}
                  <span>Target {Math.round(hud.decision.target * 3.6)} km/h · Stop {hud.decision.stopping.toFixed(1)} m</span>
                  <span>Braking {hud.decision.braking.toFixed(1)} m/s²</span>
                </div>
              )}
              {!inspectorOpen && (
                <>
                  <div className="rw-trip-summary">
                    <span>{(trip.km * (1 - fraction)).toFixed(2)} km left</span>
                    <span>{routeTime(duration * timeline)} / {routeTime(duration)}</span>
                  </div>
                  <progress value={fraction} max={1} aria-label="Distance completed" />
                  {playback}
                </>
              )}
            </div>
          )}
          {hud && (
            <div className="rw-card rw-meters" role="group" aria-label="Vehicle instruments">
              <div className="rw-speed">
                <strong>{Math.round(hud.kmh)}</strong>
                <span>km/h{hud.vehicle?.gear && " · " + hud.vehicle.gear}</span>
              </div>
              {speedLimit !== undefined && (
                <div className="rw-limit" data-over={hud.kmh > speedLimit} title="Mapped speed limit in km/h">
                  <strong>{Math.round(speedLimit)}</strong>
                  <span>{hud.kmh > speedLimit ? "over limit" : "limit"}</span>
                </div>
              )}
              <div>
                <strong>{heading}°</strong>
                <span>heading {compass[Math.round(heading / 45) % 8]}</span>
              </div>
              <div>
                <strong>{Math.round(hud.distanceM)}</strong>
                <span>m travelled</span>
              </div>
              <button
                onClick={() => engine.current?.cycleCamera()}
                title="Change camera (C)"
              >
                {camera}
              </button>
            </div>
          )}
          {streamStatus && (
            <div className="rw-card rw-edge" role="status">
              <small>{streamStatus}</small>
            </div>
          )}
          <Minimap
            world={world}
            position={hud}
            route={trip?.points ?? none}
            recording={session.track}
            replayIndex={session.index}
            geodataOverlay={approvedLayer.data}
            onPlace={pickPlace}
            recenter={() => engine.current?.recenter()}
            pick={(at) =>
              changeEndpoint({ at, name: "Minimap destination" }, false)
            }
          />
        </div>
      )}

      <div className="rw-bottom">
        <span className="rw-run-state">
          {paused
            ? "Paused"
            : !world
              ? "Loading"
              : !trip
                ? "Exploring"
                : fraction >= 1
                  ? "Complete"
                  : !playing
                    ? fraction
                      ? "Paused"
                      : "Preview"
                    : hud?.contact
                      ? "Blocked"
                      : hud?.yieldingToTraffic
                        ? hud.stoppingAtSign ? "Stop sign" : "Yielding"
                        : "Driving"}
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
        <p className="rw-guide">
          {inspect ? "Select a mapped object to inspect it." :
            trip ? "Drag to look around · C changes camera" : "Pick a destination on the minimap."}
        </p>
      </div>

      <details
        className="rw-card rw-credits"
        onToggle={(e) => setDiagnosticsOpen(e.currentTarget.open)}
      >
        <summary>Data &amp; performance</summary>
        {diagnosticsOpen && (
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
                {hud.generatedStreetInstances > 0 &&
                  ` · ${hud.generatedStreetInstances} detailed street objects`}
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
              (CC0). Central Ann Arbor imagery comes from{" "}
              <a href="https://apps.geo.fpac.usda.gov/geo-imagery/rest/services/naip/conus_naip/ImageServer">
                USDA NAIP
              </a>{" "}
              flights on October 2–3, 2024.
            </p>
            <p>
              Façades, sign designs and street markings are illustrative. Signs
              use mapped names. Mapped objects use recorded locations.{" "}
              <a href="/realworld/OPEN_GEO_WORLD_LICENSE.txt">
                OpenGeoWorld license
              </a>
            </p>
          </div>
        )}
      </details>
      <div className="rw-attribution">
        <a href="https://www.openstreetmap.org/copyright">
          © OpenStreetMap contributors
        </a>
      </div>
    </section>
  );
}
