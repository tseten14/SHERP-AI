import { useCallback, useEffect, useRef, useState } from "react";

export const worlds = {
  roam: "Ann Arbor Free Roam",
  city: "Ann Arbor fly-through",
  track: "Physics test track",
};
export type World = keyof typeof worlds;
export type Preferences = {
  vehicle?: "sedan" | "suv" | "pickup";
  graphics?: "auto" | "low" | "medium" | "high" | "ultra" | "cinematic";
};
type Command = "check" | "launch" | "play" | "cancel";
const playerKey = "sherpai.ann-arbor.player";
type Report = Preferences & {
  available: boolean;
  embedded?: boolean;
  supportsPlayer?: boolean;
  muted?: boolean;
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
    if (report.embedded)
      return "Free Roam is open in SherpAI. Return to the tab where you started the drive.";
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
  const [pending, setPending] = useState<Exclude<Command, "check">>();
  const [token, setToken] = useState("");
  const closePlayer = useCallback(() => {
    setToken("");
    try {
      sessionStorage.removeItem(playerKey);
    } catch {
      /* Private browsing. */
    }
  }, []);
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
      const timeout = window.setTimeout(
        () => controller.abort(),
        command === "play" ? 18000 : 6000,
      );
      const headers = new Headers({ Accept: "application/json" });
      if (command !== "check") setPending(command);
      if (command === "cancel") headers.set("X-Game-Action", "cancel");
      if (command === "play") {
        headers.set("X-Game-Action", "play");
        headers.set(
          "X-Game-Theme",
          document.documentElement.classList.contains("dark")
            ? "dark"
            : "light",
        );
      }
      if ((command === "launch" || command === "play") && mode === "roam") {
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
          if (result.ok) {
            // Refresh can rejoin this tab's drive. Status checks never issue credentials.
            if (data.embedded && data.running === "roam") {
              if (data.playerToken) setToken(data.playerToken);
              try {
                if (data.playerToken)
                  sessionStorage.setItem(playerKey, data.playerToken);
                else {
                  const saved = sessionStorage.getItem(playerKey);
                  if (saved) setToken(saved);
                }
              } catch {
                /* Storage is optional for a live session. */
              }
            } else {
              closePlayer();
            }
          }
          if (data.running && Object.hasOwn(worlds, data.running))
            setMode(data.running);
        } else if (command === "check") setReport(undefined);
        if (!result.ok || typeof data?.available !== "boolean") {
          setFailure(
            data?.error ||
              "Local launcher unavailable. Check that SherpAI is running on this Mac.",
          );
        } else if (command === "play" && !data.playerToken) {
          setFailure(
            "This launcher can’t open a game here. Check the running game or restart the local SherpAI server.",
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
        setReport((last) => (last?.embedded ? last : undefined));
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
    [local, mode, path, closePlayer],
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
      preparing || stage === "exiting" ? 350 : token ? 800 : 2500,
    );
    return () => window.clearInterval(timer);
  }, [running, preparing, stage, request, token]);

  let message = failure || statusMessage(report);
  if (!local)
    message = "Play on a Mac with Apple Silicon and the local game installed.";
  if (pending === "launch") message = "Opening the native game window…";
  if (pending === "play") message = "Checking the installed game files…";
  if (pending === "cancel") message = "Cancelling launch…";
  if (
    !pending &&
    !running &&
    mode === "roam" &&
    report?.available &&
    !failure &&
    !report.error
  )
    message = report.supportsPlayer
      ? "Installed on this Mac. Play here or launch in a separate window."
      : "Restart the local SherpAI launcher to play in this tab.";
  return {
    mode,
    message,
    running,
    player:
      token && mode === "roam"
        ? { token, path, stage, muted: !!report?.muted }
        : null,
    closePlayer,
    supportsPlayer: !!report?.supportsPlayer,
    installed: !!report?.available,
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
    refresh: request,
    launch: () => request("launch", overrides),
    play: () => request("play", overrides),
    opening: pending === "play",
    cancel: () => request("cancel"),
  };
}
