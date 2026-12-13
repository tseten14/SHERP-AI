"use client";

import { useSyncExternalStore } from "react";

const storageKey = "theme";
const changeEvent = "sherpai-theme";

function darkNow() {
  return document.documentElement.classList.contains("dark");
}

function subscribe(onStoreChange: () => void) {
  window.addEventListener(changeEvent, onStoreChange);
  return () => window.removeEventListener(changeEvent, onStoreChange);
}

function applyTheme(dark: boolean) {
  document.documentElement.classList.toggle("dark", dark);
  try {
    localStorage.setItem(storageKey, dark ? "dark" : "light");
  } catch {
    // Storage can be disabled. Keep the active document and button in sync.
  }
  window.dispatchEvent(new Event(changeEvent));
}

/** Light and dark switch, matching the NDC control: one button, remembered choice. */
export function ThemeToggle() {
  const dark = useSyncExternalStore(subscribe, darkNow, () => false);
  const label = dark ? "Switch to light mode" : "Switch to dark mode";

  return (
    <button
      type="button"
      className="theme-toggle"
      aria-pressed={dark}
      aria-label={label}
      title={label}
      onClick={() => {
        const next = !darkNow();
        const reduced = window.matchMedia(
          "(prefers-reduced-motion: reduce)",
        ).matches;
        const doc = document as Document & {
          startViewTransition?: (update: () => void) => void;
        };
        if (doc.startViewTransition && !reduced && !document.querySelector(".instrument-shell"))
          doc.startViewTransition(() => applyTheme(next));
        else applyTheme(next);
      }}
    >
      {dark ? (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            d="M21 14.5A8.5 8.5 0 1 1 9.5 3 7 7 0 0 0 21 14.5Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle
            cx="12"
            cy="12"
            r="4"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
          />
          <path
            d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5 5l1.6 1.6M17.4 17.4 19 19M19 5l-1.6 1.6M6.6 17.4 5 19"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      )}
    </button>
  );
}
