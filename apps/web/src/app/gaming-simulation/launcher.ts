import { useCallback, useEffect, useRef, useState } from "react";

export const worlds = {
  roam: "Ann Arbor Free Roam",
  city: "Ann Arbor fly-through",
  track: "Physics test track",
};
export type World = keyof typeof worlds;
export type Preferences = {
  vehicle?: "sedan" | "suv" | "pickup";
  graphics?: "auto" | "low" | "medium" | "high" | "ultra";
};
type Command = "check" | "launch" | "cancel";
type Report = Preferences & {
  available: boolean;
  running: World | null;
  error?: string;
  stage?:
    | "engine"
    | "vehicle"
    | "world"
    | "playable"
    | "paused"
    | "exiting"
    | "failed";
};

const loading = {
  engine: "Starting the native engine…",
  vehicle: "Preparing your vehicle…",
  world: "Loading nearby streets…",
};

function isStarting(stage: Report["stage"]): stage is keyof typeof loading {
  return stage === "engine" || stage === "vehicle" || stage === "world";
}

function statusMessage(report?: Report) {
  if (!report) return "Checking local runtime…";
  if (report.error) return report.error;
  if (report.stage === "failed")
    return "The game stopped during startup. Try launching again.";
  if (report.running) {
    const world = worlds[report.running];
    const stage = report.stage;
    if (isStarting(stage)) return loading[stage];
    if (stage === "exiting") return "Returning to SherpAI…";
    if (stage === "paused")
      return world + " is paused. Resume in the game window.";
    return (
      world +
      (report.running === "roam"
        ? " is running. Press Esc in the game to pause or exit to SherpAI."
        : " is running. Press Esc in the game to return to SherpAI.")
    );
  }
  return report.available
    ? "Ready to launch on this Mac."
    : "Prepare the local engine and world files to launch.";
}

export function useLauncher(local: boolean, mounted: boolean) {
  const [mode, setMode] = useState<World>("roam");
  const [report, setReport] = useState<Report>();
  const [failure, setFailure] = useState("");
  const [pending, setPending] = useState<"launch" | "cancel">();
  // Untouched choices belong to the native settings file. An in-game menu
  // change can therefore survive a later launch from this same browser tab.
  const [overrides, setOverrides] = useState<Preferences>({});
  const inflight = useRef<{
    controller: AbortController;
    command: Command;
  } | null>(null);
  const path = mounted
    ? "/local-games/gaming-simulation" +
      (mode === "roam" ? "/free-roam" : mode === "city" ? "/ann-arbor" : "")
    : "/api/gaming-simulation/" + mode;

  const request = useCallback(
    async (command: Command = "check", choices?: Preferences) => {
      if (!local) return;
      if (inflight.current) {
        if (command === "check" || inflight.current.command !== "check") return;
        inflight.current.controller.abort();
      }
      const controller = new AbortController();
      inflight.current = { controller, command };
      const timeout = window.setTimeout(() => controller.abort(), 6000);
      const headers = new Headers({ Accept: "application/json" });
      if (command !== "check") setPending(command);
      if (command === "cancel") headers.set("X-Game-Action", "cancel");
      if (command === "launch" && mode === "roam") {
        if (choices?.vehicle) headers.set("X-Game-Vehicle", choices.vehicle);
        if (choices?.graphics) headers.set("X-Game-Graphics", choices.graphics);
      }
      try {
        const result = await fetch(path, {
          method: command === "check" ? "GET" : "POST",
          headers,
          cache: "no-store",
          signal: controller.signal,
        });
        const data = result.headers
          .get("content-type")
          ?.includes("application/json")
          ? await result.json()
          : null;
        if (inflight.current?.controller !== controller) return;
        if (typeof data?.available === "boolean") {
          setReport(data);
          if (data.running && Object.hasOwn(worlds, data.running))
            setMode(data.running);
        } else if (command === "check") setReport(undefined);
        if (!result.ok || typeof data?.available !== "boolean") {
          setFailure(
            data?.error ||
              "Local launcher unavailable. Check that SherpAI is running on this Mac.",
          );
        } else if (command === "launch" && !data.running) {
          setFailure(data.error || "The native process did not start.");
        } else {
          if (
            data.running === "roam" &&
            (!data.stage ||
              data.stage === "playable" ||
              data.stage === "paused")
          )
            setOverrides({});
          setFailure("");
        }
      } catch {
        if (inflight.current?.controller !== controller) return;
        setReport(undefined);
        setFailure(
          "Couldn’t reach the game launcher. Check that SherpAI is running on this Mac.",
        );
      } finally {
        window.clearTimeout(timeout);
        if (inflight.current?.controller === controller) {
          inflight.current = null;
          if (command !== "check") setPending(undefined);
        }
      }
    },
    [local, mode, path],
  );

  useEffect(() => {
    if (!local) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Status is read from the local launcher when the world changes.
    void request();
    const refresh = () => {
      if (!document.hidden) void request();
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
      inflight.current?.controller.abort();
      inflight.current = null;
    };
  }, [local, request]);

  const running = !!report?.running;
  const stage = report?.stage;
  const preparing = running && isStarting(stage);
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(
      () => {
        if (!document.hidden) void request();
      },
      preparing || stage === "exiting" ? 350 : 2500,
    );
    return () => window.clearInterval(timer);
  }, [running, preparing, stage, request]);

  let message = failure || statusMessage(report);
  if (!local)
    message = "Play on a Mac with Apple Silicon and the local game installed.";
  if (pending === "launch") message = "Opening the native game window…";
  if (pending === "cancel") message = "Cancelling launch…";
  return {
    mode,
    message,
    running,
    preferences: {
      vehicle: overrides.vehicle ?? report?.vehicle ?? "sedan",
      graphics: overrides.graphics ?? report?.graphics ?? "auto",
    },
    setOverrides,
    locked: !!pending || running,
    canLaunch: local && report?.available && !pending && !running,
    canRetry:
      local && !running && !report?.available && (!!report || !!failure),
    canCancel: preparing && !pending,
    starting: preparing || pending === "launch",
    progress: preparing ? Object.keys(loading).indexOf(stage) : undefined,
    chooseWorld: (world: World) => {
      setMode(world);
      setReport(undefined);
      setFailure("");
    },
    retry: () => request(),
    launch: () => request("launch", overrides),
    cancel: () => request("cancel"),
  };
}
