"use client";

import { useRef } from "react";
import { StudioIcon } from "../studio-icon";
import styles from "./launch-film.module.css";

const movie = "/film/physical-world.mp4";
const title = "Intelligence for the physical world";

export function LaunchFilm() {
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);

  return (
    <>
      <a
        href={movie}
        className={styles.preview}
        aria-haspopup="dialog"
        onClick={(event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
            return;
          const player = video.current;
          if (!player || !dialog.current?.showModal) return;
          event.preventDefault();
          dialog.current.showModal();
          // Start the request within the user's gesture, including on iOS.
          player.poster = "/film/physical-world.webp";
          player.src = movie;
          void player.play().catch(() => {
            // Native controls remain available when playback needs another tap.
          });
        }}
      >
        <svg aria-hidden="true" width="38" height="38" viewBox="0 0 38 38">
          <circle cx="19" cy="19" r="19" fill="currentColor" />
          <path d="M15 11.5v15L27 19z" fill="var(--color-on-accent)" />
        </svg>
        <span>
          Watch the film
          <time dateTime="PT2M">2:00</time>
        </span>
      </a>
      <dialog
        ref={dialog}
        className={styles.theater}
        aria-label={title}
        onClick={(event) => {
          if (event.target === event.currentTarget) dialog.current?.close();
        }}
        onClose={() => {
          const player = video.current;
          if (!player) return;
          // Closing the dialog leaves the video mounted. Reset the media
          // element to stop buffering and release the current download.
          player.pause();
          player.removeAttribute("src");
          player.load();
        }}
      >
        <div className={styles.toolbar}>
          <strong>{title}</strong>
          <button
            type="button"
            onClick={() => dialog.current?.close()}
            aria-label="Close film"
          >
            <StudioIcon name="close" />
          </button>
        </div>
        <video
          ref={video}
          controls
          playsInline
          preload="none"
          aria-label={title}
        >
          <track
            kind="captions"
            label="English"
            srcLang="en"
            src="/film/physical-world.vtt"
          />
          <a href={movie}>Open the film</a>
        </video>
      </dialog>
    </>
  );
}
