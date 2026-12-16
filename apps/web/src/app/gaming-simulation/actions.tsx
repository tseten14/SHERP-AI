"use client";
import { useRef, useState } from "react";
import { useLauncher, worlds, type Preferences, type World } from "./launcher";
import s from "./showcase.module.css";

const packageUrl = "/api/gaming-simulation/download";

export function Icon({
  name,
}: {
  name:
    | "play"
    | "download"
    | "expand"
    | "close"
    | "next"
    | "previous"
    | "keyboard"
    | "down";
}) {
  const paths = {
    play: "M8 4.5v15l12-7.5z",
    download: "M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4",
    expand: "M14 4h6v6m0-6-7 7M10 20H4v-6m0 6 7-7",
    close: "m6 6 12 12M18 6 6 18",
    next: "m9 5 7 7-7 7",
    previous: "m15 5-7 7 7 7",
    keyboard:
      "M3 5h18v14H3z M6 9h.5 M10 9h.5 M14 9h.5 M18 9h.5 M6 12h.5 M10 12h.5 M14 12h.5 M18 12h.5 M8 15h8",
    down: "m6 9 6 6 6-6",
  };
  return (
    <svg
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill={name === "play" ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}

const keys = {
  roam: [
    ["Accelerate", "W or ↑"],
    ["Brake or reverse", "S or ↓"],
    ["Steer", "A / D or ← / →"],
    ["Handbrake", "Space"],
    ["Horn", "H"],
    ["Headlights", "L"],
    ["Turn signals", "[ / ]"],
    ["Camera", "C"],
    ["Map", "M"],
    ["Weather", "F"],
    ["Recover vehicle", "R"],
    ["Fullscreen", "F11"],
    ["Pause or exit to SherpAI", "Esc"],
  ],
  city: [
    ["Fly", "W A S D"],
    ["Look around", "Arrow keys"],
    ["Descend or ascend", "Q / E"],
    ["Fly faster", "Shift"],
    ["Next street", "Tab"],
    ["Return to SherpAI", "Esc"],
  ],
  track: [
    ["Drive and steer", "Arrow keys"],
    ["Camera", "V"],
    ["Return to SherpAI", "Esc"],
  ],
};

// Safari doesn't focus clicked buttons automatically. Keep a return
// target for the dialog's native focus restoration on Escape or close.
export function openDialog(
  trigger: HTMLButtonElement,
  dialog: HTMLDialogElement | null,
) {
  trigger.focus({ preventScroll: true });
  dialog?.showModal();
}

function Controls({ mode }: { mode: World }) {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button
        className={s.help}
        onClick={(event) => openDialog(event.currentTarget, dialog.current)}
      >
        <Icon name="keyboard" />
        Controls
      </button>
      <dialog
        ref={dialog}
        className={s.release}
        aria-labelledby="game-controls-heading"
        onClick={(event) => {
          if (event.target === dialog.current) dialog.current?.close();
        }}
      >
        <div>
          <button
            className={s.dismiss}
            aria-label="Close controls"
            onClick={() => dialog.current?.close()}
          >
            <Icon name="close" />
          </button>
          <p className={s.eyebrow}>{worlds[mode]}</p>
          <h2 id="game-controls-heading">Default controls</h2>
          <dl className={s.keys}>
            {keys[mode].map(([action, key]) => (
              <div key={action}>
                <dt>{action}</dt>
                <dd>
                  <kbd>{key}</kbd>
                </dd>
              </div>
            ))}
          </dl>
          {mode === "roam" && (
            <p>
              On a controller, steer with the left stick and use the triggers
              for the pedals. Press Start to pause.
            </p>
          )}
        </div>
      </dialog>
    </>
  );
}

export function GameActions({
  local,
  mounted,
}: {
  local: boolean;
  mounted: boolean;
}) {
  const game = useLauncher(local, mounted);
  const download = useRef<HTMLDialogElement>(null);
  const [bytes, setBytes] = useState<number | null>(null);
  const request = useRef<AbortController | null>(null);
  async function showDownload(button: HTMLButtonElement) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBytes(local ? null : 0);
    openDialog(button, download.current);
    if (!local) return;
    const response = await fetch(packageUrl, {
      method: "HEAD",
      cache: "no-store",
      redirect: "error",
      signal: controller.signal,
    }).catch(() => null);
    if (controller.signal.aborted) return;
    const size = Number(response?.headers.get("x-package-bytes"));
    setBytes(
      response?.ok &&
        response.headers.get("content-type") === "application/zip" &&
        Number.isSafeInteger(size) &&
        size > 0
        ? size
        : 0,
    );
  }
  const { vehicle, graphics } = game.preferences;
  const canReset =
    game.mode === "roam" &&
    !game.locked &&
    (vehicle !== "sedan" || graphics !== "auto");
  return (
    <>
      <div className={s.setup}>
        <label>
          Game world
          <select
            value={game.mode}
            disabled={game.locked}
            onChange={(event) => game.chooseWorld(event.target.value as World)}
          >
            {Object.entries(worlds).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
          <Icon name="down" />
        </label>
        {game.mode === "roam" && (
          <>
            <label>
              Vehicle
              <select
                disabled={game.locked || !local}
                value={vehicle}
                onChange={(event) => {
                  const selected = event.target.value as Preferences["vehicle"];
                  game.setOverrides((current) => ({
                    ...current,
                    vehicle: selected,
                  }));
                }}
              >
                <option value="sedan">Sedan</option>
                <option value="suv">SUV</option>
                <option value="pickup">Pickup</option>
              </select>
              <Icon name="down" />
            </label>
            <label>
              Graphics quality
              <select
                disabled={game.locked || !local}
                value={graphics}
                onChange={(event) => {
                  const selected = event.target
                    .value as Preferences["graphics"];
                  game.setOverrides((current) => ({
                    ...current,
                    graphics: selected,
                  }));
                }}
              >
                <option value="auto">Automatic</option>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="ultra">Ultra</option>
              </select>
              <Icon name="down" />
            </label>
          </>
        )}
      </div>
      <div className={s.buttons}>
        <button
          className={s.launch}
          disabled={!game.canLaunch}
          onClick={game.launch}
        >
          <Icon name="play" />
          {game.starting
            ? "Launching…"
            : game.running
              ? "Game running"
              : "Launch Game"}
        </button>
        <button
          className={s.download}
          onClick={(event) => void showDownload(event.currentTarget)}
        >
          <Icon name="download" />
          Download Game
        </button>
        <Controls mode={game.mode} />
      </div>
      <div className={s.status}>
        <span role="status">{game.message}</span>
        {game.canCancel && <button onClick={game.cancel}>Cancel launch</button>}
        {game.canRetry && <button onClick={game.retry}>Retry</button>}
        {canReset && (
          <button
            onClick={() =>
              game.setOverrides({ vehicle: "sedan", graphics: "auto" })
            }
          >
            Reset to defaults
          </button>
        )}
        {game.starting && (
          <progress
            aria-label="Game startup"
            aria-valuetext={game.message}
            max={3}
            value={game.progress}
          />
        )}
      </div>
      <dialog
        ref={download}
        onClose={() => request.current?.abort()}
        className={s.release}
        aria-labelledby="download-heading"
        onClick={(e) => {
          if (e.target === download.current) download.current?.close();
        }}
      >
        <div>
          <button
            className={s.dismiss}
            aria-label="Close download details"
            onClick={() => download.current?.close()}
          >
            <Icon name="close" />
          </button>
          <p className={s.eyebrow}>macOS · Apple Silicon</p>
          <h2 id="download-heading">Download Game</h2>
          {bytes === null ? (
            <p role="status">Checking for the local Mac package…</p>
          ) : bytes ? (
            <>
              <p>
                Unzip the folder on this Mac, then double-click{" "}
                <b>Play Ann Arbor.command</b> inside it. Keep the folder
                together to play offline.
              </p>
              <strong>
                <a href={packageUrl} download="Ann Arbor.zip">
                  Download Ann Arbor.zip ·{" "}
                  {bytes < 100_000 ? "<0.1" : (bytes / 1_000_000).toFixed(1)} MB
                </a>
              </strong>
            </>
          ) : (
            <>
              <p>
                The Mac package isn’t available here. On the prepared Mac,
                choose a world and use Launch Game to play locally.
              </p>
              <strong>Download unavailable</strong>
            </>
          )}
        </div>
      </dialog>
    </>
  );
}
