"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { GameActions, Icon, openDialog } from "./actions";
import s from "./showcase.module.css";

const galleryScenes = [
  {
    id: "hero",
    title: "Downtown at golden hour",
    alt: "A silver sports sedan outside sunlit brick storefronts in downtown Ann Arbor.",
  },
  {
    id: "night",
    title: "City after dark",
    alt: "Headlights illuminate a downtown street framed by warm shop windows at night.",
  },
  {
    id: "cockpit",
    title: "In the driver’s seat",
    alt: "A driver’s-eye view over the wheel and instrument panel toward the downtown street.",
  },
  {
    id: "rain",
    title: "After the rain",
    alt: "A car on a rain-soaked street with lights reflected in wet pavement.",
  },
  {
    id: "campus",
    title: "Central Campus",
    alt: "Leafy streets and University of Michigan campus architecture in daylight.",
  },
  {
    id: "aerial",
    title: "Ann Arbor from above",
    alt: "An aerial interpretation of the city’s street grid, tree canopy and campus.",
  },
  {
    id: "ann-arbor",
    title: "Main Street at Liberty",
    actual: true,
    alt: "Native build at Main and Liberty showing the downtown storefronts and marked intersection.",
  },
  {
    id: "free-roam-drive",
    title: "Downtown Free Roam",
    actual: true,
    alt: "The player’s sedan driving on South Main Street in the native Ann Arbor game.",
  },
  {
    id: "free-roam-cabin",
    title: "Inside the sedan",
    actual: true,
    alt: "The Free Roam cockpit with its steering wheel, gauges and live rearview mirror.",
  },
  {
    id: "test-track",
    title: "Physics test track",
    actual: true,
    alt: "The native driving prototype on its prepared simulation track.",
  },
];
type Scene = (typeof galleryScenes)[number];
function Still({
  scene,
  sizes,
  priority = false,
}: {
  scene: Scene;
  sizes: string;
  priority?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  // A local file can fail before React attaches the error listener to the server-rendered image.
  const checkImage = useCallback((image: HTMLImageElement | null) => {
    if (image?.complete && image.naturalWidth === 0) setFailed(true);
  }, []);
  const folder =
    scene.actual && scene.id !== "test-track"
      ? "/api/gaming-simulation/captures/"
      : "/gaming-preview/";
  const base = folder + scene.id;
  if (failed)
    return (
      <span className={s.fallback} role="img" aria-label={scene.alt}>
        {scene.title} · Image unavailable
      </span>
    );
  // Serve the city captures through the session-aware local route.
  return (
    // eslint-disable-next-line @next/next/no-img-element -- Responsive WebPs are encoded ahead of time for direct local delivery.
    <img
      ref={checkImage}
      src={base + (scene.actual ? ".webp" : "-960.webp")}
      srcSet={
        scene.actual
          ? undefined
          : [480, 960, 1536]
              .map((w) => base + "-" + w + ".webp " + w + "w")
              .join(", ")
      }
      sizes={sizes}
      width={scene.actual ? 800 : 1536}
      height={scene.actual ? 450 : 864}
      alt={scene.alt}
      loading={priority ? "eager" : "lazy"}
      fetchPriority={priority ? "high" : undefined}
      onError={() => setFailed(true)}
    />
  );
}

export function GameShowcase({
  local,
  mounted,
  navigation,
  cityCaptures,
}: {
  local: boolean;
  mounted: boolean;
  navigation?: React.ReactNode;
  cityCaptures: boolean;
}) {
  const scenes = cityCaptures
    ? galleryScenes
    : galleryScenes.filter(
        (scene) => !scene.actual || scene.id === "test-track",
      );
  const [index, setIndex] = useState<number | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const gallery = useRef<HTMLElement>(null);
  const open = (i: number, trigger: HTMLButtonElement) => {
    setIndex(i);
    openDialog(trigger, dialog.current);
  };
  const move = (step: number) =>
    setIndex((i) => ((i ?? 0) + step + scenes.length) % scenes.length);
  useEffect(() => {
    if (!gallery.current || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        gallery.current?.classList.add(s.enter);
        observer.disconnect();
      }
    });
    observer.observe(gallery.current);
    return () => observer.disconnect();
  }, []);
  const scene = scenes[index ?? 0];
  const tile = (item: Scene) => (
    <button
      key={item.id}
      className={s.tile}
      onClick={(event) => open(scenes.indexOf(item), event.currentTarget)}
      aria-label={"View " + item.title}
    >
      <span className={s.photo}>
        <Still
          scene={item}
          sizes={
            item.actual || item.id === "aerial"
              ? "(max-width: 640px) 91vw, (max-width: 1400px) 45vw, 640px"
              : "(max-width: 1400px) 45vw, 640px"
          }
        />
      </span>
      <span className={s.caption}>
        {item.title}
        <Icon name="expand" />
      </span>
    </button>
  );
  return (
    <article className={s.page}>
      <section className={s.hero} aria-labelledby="gaming-title">
        <div className={s.heroArt}>
          <Still scene={scenes[0]} priority sizes="100vw" />
        </div>
        {navigation && <div className={s.navigation}>{navigation}</div>}
        <button
          className={s.artTag}
          onClick={(event) => open(0, event.currentTarget)}
        >
          <Icon name="expand" />
          Concept visualization
        </button>
        <div className={s.heroContent}>
          <p className={s.location}>Ann Arbor, Michigan</p>
          <h1 id="gaming-title">Gaming Simulation</h1>
          <p className={s.tagline}>
            Explore Ann Arbor. Experience a new level of realistic driving.
          </p>
          <GameActions local={local} mounted={mounted} />
        </div>
      </section>
      <div className={s.body}>
        <section
          className={s.gallery}
          ref={gallery}
          aria-labelledby="concept-heading"
        >
          <div className={s.sectionHead}>
            <div>
              <p className={s.eyebrow}>Concept gallery</p>
              <h2 id="concept-heading">Explore the vision</h2>
            </div>
            <p>Original concept artwork for the future driving experience.</p>
          </div>
          <div className={s.grid}>{scenes.slice(1, 6).map(tile)}</div>
        </section>
        <section className={s.build} aria-labelledby="build-heading">
          <div className={s.sectionHead}>
            <div>
              <p className={s.eyebrow}>Gameplay screenshots</p>
              <h2 id="build-heading">Inside the current build</h2>
            </div>
            <p>Captured in the native macOS prototype.</p>
          </div>
          <div className={s.pair}>{scenes.slice(6).map(tile)}</div>
          {cityCaptures && (
            <p className={s.credits}>
              Map data ©{" "}
              <a href="https://www.openstreetmap.org/copyright">
                OpenStreetMap contributors
              </a>
              . Additional data from the City of Ann Arbor, USGS and USDA NAIP.
            </p>
          )}
          <dl className={s.specs}>
            <div>
              <dt>Real-world Ann Arbor</dt>
              <dd>
                Drive downtown and around Central Campus on roads built from
                local street, building and elevation data.
              </dd>
            </div>
            <div>
              <dt>Vehicle physics</dt>
              <dd>
                Drive the sedan, SUV or pickup in Free Roam with simulated
                traffic and pedestrians, or select the separate physics test
                track.
              </dd>
            </div>
            <div>
              <dt>Native performance</dt>
              <dd>
                Godot renders through Metal on Apple Silicon and streams nearby
                world chunks from the SSD.
              </dd>
            </div>
            <div>
              <dt>Offline exploration</dt>
              <dd>
                Prepared geometry, textures and audio stay on the Mac during
                play.
              </dd>
            </div>
          </dl>
        </section>
      </div>
      <dialog
        className={s.viewer}
        ref={dialog}
        aria-labelledby="scene-name"
        onClose={() => setIndex(null)}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
            e.preventDefault();
            move(e.key === "ArrowRight" ? 1 : -1);
          }
        }}
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current?.close();
        }}
      >
        <div>
          <button
            className={s.dismiss}
            aria-label="Close image viewer"
            onClick={() => dialog.current?.close()}
          >
            <Icon name="close" />
          </button>
          {index !== null && (
            <Still key={scene.id} scene={scene} sizes="95vw" priority />
          )}
          <div className={s.viewerBar}>
            <div aria-live="polite">
              <p className={s.eyebrow}>
                {scene.actual ? "Gameplay screenshot" : "Concept visualization"}
              </p>
              <h2 id="scene-name">{scene.title}</h2>
            </div>
            <div>
              <button aria-label="Previous image" onClick={() => move(-1)}>
                <Icon name="previous" />
              </button>
              <button aria-label="Next image" onClick={() => move(1)}>
                <Icon name="next" />
              </button>
            </div>
          </div>
        </div>
      </dialog>
    </article>
  );
}
