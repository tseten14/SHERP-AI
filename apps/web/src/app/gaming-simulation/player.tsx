"use client";

import { useEffect, useRef, useState } from "react";
import { attachPlayer } from "./player-transport";
import s from "./player.module.css";

const paths = {
  Pause: "M8 5v14m8-14v14",
  Resume: "M7 4v16l13-8Z",
  Mute: "M4 9h4l5-5v16l-5-5H4z M16 8q4 4 0 8m3-11q7 7 0 14",
  Unmute: "M4 9h4l5-5v16l-5-5H4z M16 9l6 6m-6 0 6-6",
  Fullscreen: "M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5",
  "Exit fullscreen": "M4 9h5V4m6 0v5h5M4 15h5v5m6 0v-5h5",
  "Exit game": "M10 4H4v16h6M9 12h12m-5-5 5 5-5 5",
};

export function Player({
  path,
  token,
  paused,
  initiallyMuted,
  closePlayer,
  loading,
  refresh,
}: {
  path: string;
  token: string;
  paused: boolean;
  initiallyMuted: boolean;
  closePlayer: () => void;
  loading: string;
  refresh: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const counter = useRef<HTMLSpanElement>(null);
  const connection = useRef<ReturnType<typeof attachPlayer> | null>(null);
  const [ready, setReady] = useState(false);
  const [muted, setMuted] = useState(initiallyMuted);
  const [full, setFull] = useState(false);
  const [lost, setLost] = useState(false);
  const [retry, setRetry] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const driving = ready && !paused && !lost && !leaving;
  useEffect(() => {
    const modal = dialog.current!;
    const screen = canvas.current!;
    modal.showModal();
    screen.focus();
    const update = () =>
      setFull(document.fullscreenElement === surface.current);
    document.addEventListener("fullscreenchange", update);
    const client = attachPlayer(
      screen,
      path,
      token,
      () => setReady(true),
      () => setLost(true),
      closePlayer,
    );
    connection.current = client;
    return () => {
      document.removeEventListener("fullscreenchange", update);
      client.close();
      modal.close();
    };
  }, [path, token, retry, closePlayer]);
  useEffect(() => {
    const client = connection.current;
    const label = counter.current;
    if (!driving || !client || !label) return;
    let start = performance.now();
    let frames = client.frames;
    // This counter measures frames painted in the browser. Godot renders
    // and steps physics separately. A wall-clock sample lets a stall read zero.
    const timer = window.setInterval(() => {
      const end = performance.now();
      const fps = (1000 * (client.frames - frames)) / (end - start);
      label.textContent = Math.round(fps) + " FPS";
      start = end;
      frames = client.frames;
    }, 1000);
    return () => window.clearInterval(timer);
  }, [driving, path, token, retry, closePlayer]);
  useEffect(() => {
    if (lost) refresh();
  }, [lost, refresh]);
  function run(name: keyof typeof paths) {
    const client = connection.current;
    switch (name) {
      case "Pause":
        client?.send(["pause"]);
        break;
      case "Resume":
        client?.send(["key", "Escape", true]);
        client?.send(["key", "Escape", false]);
        break;
      case "Mute":
      case "Unmute":
        client?.send(["mute", !muted]);
        setMuted(!muted);
        break;
      case "Exit game":
        if (lost) return closePlayer();
        setLeaving(true);
        client?.send(["exit"]);
        break;
      case "Exit fullscreen":
      case "Fullscreen":
        toggleFull();
    }
    canvas.current?.focus();
  }
  function action(name: keyof typeof paths) {
    return (
      <button
        type="button"
        title={name}
        aria-label={name}
        disabled={leaving || (name !== "Exit game" && (!ready || lost))}
        onClick={() => run(name)}
      >
        <svg
          aria-hidden="true"
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={name === "Pause" ? 3 : 1.7}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d={paths[name]} />
        </svg>
        <span>{name}</span>
      </button>
    );
  }
  const toggleFull = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void surface.current?.requestFullscreen().catch(() => setFull(false));
  };
  return (
    <dialog
      ref={dialog}
      className={s.player}
      aria-label="Gaming Simulation"
      onCancel={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (e.key === "F11") {
          e.preventDefault();
          toggleFull();
        }
      }}
    >
      <div ref={surface} className={s.surface}>
        <header>
          <strong>
            Ann Arbor <span>Free Roam</span>
          </strong>
          {action(paused ? "Resume" : "Pause")}
          {action(muted ? "Unmute" : "Mute")}
          {action(full ? "Exit fullscreen" : "Fullscreen")}
          {action("Exit game")}
        </header>
        <div className={s.stage}>
          <canvas
            ref={canvas}
            role="img"
            aria-label="Ann Arbor Free Roam"
            width={1280}
            height={720}
            tabIndex={0}
          />
          {driving && (
            <span className={s.fps} ref={counter} aria-live="off">
              – FPS
            </span>
          )}
          {(!ready || lost || leaving) && (
            <div className={s.progress} role="status">
              <strong>
                {leaving
                  ? "Returning to SherpAI…"
                  : lost
                    ? "Drive disconnected"
                    : loading}
              </strong>
              {lost && !leaving && (
                <button
                  onClick={() => {
                    setLost(false);
                    setReady(false);
                    setRetry((n) => n + 1);
                  }}
                >
                  Reconnect
                </button>
              )}
            </div>
          )}
        </div>
        <footer>
          <span>
            <kbd>W A S D</kbd> Drive
          </span>
          <span>
            <kbd>Space</kbd> Handbrake
          </span>
          <span>
            <kbd>C</kbd> Camera
          </span>
          <span>
            <kbd>M</kbd> Map
          </span>
          <span>
            <kbd>Esc</kbd> Menu
          </span>
        </footer>
      </div>
    </dialog>
  );
}
