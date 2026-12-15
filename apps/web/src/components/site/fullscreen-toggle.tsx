"use client";

import { useState, useSyncExternalStore } from "react";
import { StudioIcon } from "../studio-icon";

function subscribe(onChange: () => void) {
  document.addEventListener("fullscreenchange", onChange);
  return () => document.removeEventListener("fullscreenchange", onChange);
}

function getFullscreenState() {
  if (document.fullscreenElement === document.documentElement) return "full";
  return document.fullscreenEnabled ? "windowed" : "unavailable";
}

const serverState = () => "unavailable";

export function FullscreenToggle() {
  const state = useSyncExternalStore(
    subscribe,
    getFullscreenState,
    serverState,
  );
  const [error, setError] = useState(false);
  if (state === "unavailable") return null;

  const label =
    state === "full" ? "Exit website fullscreen" : "Enter website fullscreen";

  async function toggleFullscreen() {
    setError(false);
    try {
      if (document.fullscreenElement === document.documentElement) {
        await document.exitFullscreen();
      } else {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      setError(true);
    }
  }

  return (
    <>
      <button
        className="site-fullscreen"
        type="button"
        aria-label={label}
        title={label}
        onClick={() => void toggleFullscreen()}
      >
        <StudioIcon name={state === "full" ? "fullscreenExit" : "fullscreen"} />
      </button>
      {error && (
        <span className="site-fullscreen-error" role="status">
          Your browser blocked website fullscreen.
        </span>
      )}
    </>
  );
}
