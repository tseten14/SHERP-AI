"use client";
import { useRef, useState } from "react";
import { useLauncher, worlds, type Preferences, type World } from "./launcher";
import { Player } from "./player";
import playerStyles from "./player.module.css";
import s from "./showcase.module.css";

const packageUrl = "/api/gaming-simulation/download";

export function Icon({
  name,
}: {
  name:
    | "play"
    | "window"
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
    window: "M3 4h18v16H3z M3 9h18 M6 6.5h.5m2 0H9",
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
    ["Credits", "F1"],
    ["Pause or resume", "Esc"],
  ],
  city: [
    ["Fly", "W A S D"],
    ["Look around", "Arrow keys"],
    ["Descend or ascend", "Q / E"],
    ["Fly faster", "Shift"],
    ["Next street", "Tab"],
    ["Credits", "C"],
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
              To leave, pause and choose Exit to SherpAI, or use Exit game in
              the browser toolbar. On a controller, steer with the left stick
              and use the triggers for the pedals. Press Y to change camera,
              Back to recover and Start to pause.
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
            <label className={playerStyles.graphics}>
              Graphics quality
              <select
                aria-describedby={local ? "graphics-hint" : undefined}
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
                <option value="low">Performance</option>
                <option value="medium">Balanced</option>
                <option value="high">Quality</option>
                <option value="ultra">Ultra</option>
                <option value="cinematic">Cinematic</option>
              </select>
              <Icon name="down" />
            </label>
          </>
        )}
      </div>
      {game.mode === "roam" && local && (
        <small id="graphics-hint" className={playerStyles.hint}>
          Performance and Balanced lower resolution and shadow detail.
        </small>
      )}
      <div className={s.buttons}>
        {game.mode === "roam" && local && (
          <button
            className={s.launch}
            disabled={!game.canLaunch || !game.supportsPlayer}
            onClick={game.play}
          >
            <Icon name="play" />
            {game.opening ? "Opening…" : "Play here"}
          </button>
        )}
        <button
          className={game.mode === "roam" && local ? s.download : s.launch}
          title="Open in a separate Mac window"
          disabled={!game.canLaunch}
          onClick={game.launch}
        >
          <Icon name="window" />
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
      {game.player && (
        <Player
          path={game.player.path}
          token={game.player.token}
          initiallyMuted={game.player.muted}
          closePlayer={game.closePlayer}
          paused={game.player.stage === "paused"}
          loading={game.starting ? game.message : "Preparing your drive…"}
          refresh={game.refresh}
        />
      )}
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
          {game.mode === "roam" && game.installed && game.supportsPlayer && (
            <p>
              Ann Arbor is already installed on this Mac. Choose{" "}
              <b>Play here</b> to drive in SherpAI without another download.
            </p>
          )}
          {bytes === null ? (
            <p role="status">Checking for the local Mac package…</p>
          ) : bytes ? (
            <>
              {(!game.installed || game.mode !== "roam") && (
                <p>
                  Unzip the download and double-click{" "}
                  <b>Install in SherpAI.command</b> once. Restart local SherpAI
                  and select <b>Play here</b> in Free Roam.
                </p>
              )}
              <p>
                For a standalone copy, unzip the folder on this Mac, then
                double-click <b>Play Ann Arbor.command</b> inside it. Keep the
                folder together to play offline.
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
