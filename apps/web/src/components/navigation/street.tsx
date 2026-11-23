import { useEffect, useEffectEvent, useRef, useState, useMemo } from "react";
import { Marker, type Map as CityMap } from "maplibre-gl";
import type { Viewer } from "mapillary-js";
import { distance, type Coord, type Journey } from "./routes";
import { locateOnRoute, type StreetContext } from "./street-camera";
import { nearbyKarta, type KartaPhoto } from "./karta-view";
type Photo = { id: string; at: Coord; karta?: KartaPhoto };
type Capture = Photo & { date: number; pano: boolean; creator: string };
const token = process.env.NEXT_PUBLIC_MAPILLARY_TOKEN;
const cache = new Map<string, { time: number; rows: Photo[] }>();
async function nearby(at: Coord, signal: AbortSignal) {
  const key = at.map((n) => n.toFixed(4)).join(",");
  const hit = cache.get(key);
  if (hit && Date.now() - hit.time < 300000) return hit.rows;
  const [x, y] = at,
    params = new URLSearchParams({
      fields: "id,geometry",
      bbox: [x - 0.003, y - 0.003, x + 0.003, y + 0.003].join(","),
      limit: "50",
    });
  const res = await fetch("https://graph.mapillary.com/images?" + params, {
    headers: { Authorization: "OAuth " + token },
    signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
  });
  if (!res.ok)
    throw Error(
      res.status === 401 || res.status === 403
        ? "Mapillary denied imagery access."
        : "The imagery service is unavailable.",
    );
  const data = await res.json(),
    rows: Photo[] = data.data
      .flatMap((f: { id: string; geometry?: { coordinates: Coord } }) => {
        const p = f.geometry?.coordinates;
        return p?.length === 2 && p.every(Number.isFinite)
          ? [{ id: f.id, at: p }]
          : [];
      })
      .sort((a: Photo, b: Photo) => distance(at, a.at) - distance(at, b.at));
  if (cache.size >= 24) cache.clear();
  cache.set(key, { time: Date.now(), rows });
  return rows;
}
export function Street({
  context,
  map,
  route,
  onMarkers,
  onPose,
  onPhotoVisible,
  onExit,
  onDirections,
  onGround,
  expand,
  expanded,
}: {
  context: StreetContext;
  map: CityMap | null;
  route?: Journey;
  onMarkers: (rows: Photo[]) => void;
  onPose: (at: Coord, heading: number) => void;
  onPhotoVisible: (visible: boolean) => void;
  onExit: () => void;
  onDirections: () => void;
  onGround: () => void;
  expand: () => void;
  expanded: boolean;
}) {
  const host = useRef<HTMLDivElement>(null),
    frameWindow = useRef<HTMLDivElement>(null),
    viewer = useRef<Viewer | null>(null),
    failedImages = useRef(new Set<string>()),
    pose = useRef({ at: context.at, heading: context.heading ?? 0 }),
    hasCapture = useRef(false);
  const [rows, setRows] = useState<Photo[]>([]),
    [capture, setCapture] = useState<Capture | null>(null),
    [status, setStatus] = useState("Finding nearby photos…"),
    [useKarta, setUseKarta] = useState(
      !token || !!context.id?.startsWith("karta:"),
    ),
    [zoomed, setZoomed] = useState(false),
    [triedFullImage, setTriedFullImage] = useState(false),
    [retry, setRetry] = useState(0),
    [target, setTarget] = useState(context.id ?? ""),
    [selection, repeatSelection] = useState(0),
    [busy, setBusy] = useState(Boolean(!useKarta && context.id)),
    [edges, setEdges] = useState({ prev: "", next: "" });
  function selectImage(id: string) {
    setBusy(true);
    setTriedFullImage(false);
    setZoomed(false);
    frameWindow.current?.scrollTo(0, 0);
    setTarget(id);
    repeatSelection((n) => n + 1);
  }
  const arrow = useRef<Marker | null>(null);
  const syncMap = useEffectEvent(() => {
    if (!map?.getLayer("paper") || !arrow.current || !hasCapture.current)
      return;
    const { at, heading } = pose.current;
    arrow.current.setLngLat(at).setRotation(heading).addTo(map);
    map.setCenter(at);
  });
  useEffect(() => {
    onPhotoVisible(Boolean(capture));
    if (capture) syncMap();
  }, [capture, context, onPhotoVisible]);
  useEffect(() => {
    if (!map?.getLayer("paper")) return;
    const pins: Marker[] = [];
    function pin(at: Coord, text: string) {
      const el = document.createElement("span");
      el.className = "street-pin";
      el.textContent = text;
      pins.push(new Marker({ element: el }).setLngLat(at).addTo(map!));
    }
    if (context.raw) pin(context.raw, "GPS");
    pin(context.matched ?? context.at, context.matched ? "Match" : "Selected");
    map.jumpTo({
      center: context.at,
      zoom: 16.5,
      pitch: 0,
      bearing: 0,
      padding: { top: 0, left: 0, right: 0, bottom: 0 },
    });
    const el = document.createElement("span");
    el.className = "photo-heading";
    el.title = "Photograph position and viewing direction";
    el.textContent = "▲";
    arrow.current = new Marker({ element: el, rotationAlignment: "map" });
    syncMap();
    return () => {
      pins.forEach((p) => p.remove());
      arrow.current?.remove();
      arrow.current = null;
    };
  }, [map, context]);
  useEffect(() => {
    if (map) onMarkers(rows.slice(0, 35));
  }, [map, rows, onMarkers]);
  useEffect(() => {
    const ctrl = new AbortController();
    const lookup: Promise<Photo[]> = useKarta
      ? nearbyKarta(context.at, ctrl.signal).then((items) =>
          items.map((karta) => ({ id: karta.id, at: karta.at, karta })),
        )
      : nearby(context.at, ctrl.signal);
    lookup
      .then((list) => {
        if (ctrl.signal.aborted) return;
        setRows(list);
        if (!useKarta && context.id) return;
        if (!useKarta && !list.length) {
          setUseKarta(true);
          return;
        }
        const id =
          (useKarta && list.find((p) => p.id === context.id)?.id) ||
          list[0]?.id ||
          "";
        setTarget(id);
        setBusy(Boolean(id));
        setStatus(id ? "" : "No street photos found within 500 m.");
      })
      .catch(() => {
        if (ctrl.signal.aborted) return;
        if (!useKarta && !context.id) setUseKarta(true);
        else if (useKarta)
          setStatus(
            "Street photos couldn’t load. Try again or use the 3D ground view.",
          );
      });
    return () => ctrl.abort();
  }, [context, retry, useKarta]);
  useEffect(() => {
    if (useKarta || !target || !host.current || !token) return;
    let cancelled = false;
    async function open() {
      const { Viewer, NavigationDirection } = await import("mapillary-js");
      if (cancelled || !host.current || !token) return;
      if (!viewer.current) {
        const v = new Viewer({
          container: host.current,
          accessToken: token,
          component: { cover: false },
        });
        viewer.current = v;
        v.on("image", ({ image }) => {
          if (viewer.current !== v) return;
          const pano =
            image.cameraType === "spherical" ||
            image.cameraType === "equirectangular";
          const first = !hasCapture.current;
          hasCapture.current = true;
          const at: Coord = [image.lngLat.lng, image.lngLat.lat];
          const compass = image.compassAngle;
          pose.current = {
            at,
            heading: Number.isFinite(compass) ? compass : pose.current.heading,
          };
          onPose(at, pose.current.heading);
          setCapture({
            id: image.id,
            at,
            date: image.capturedAt,
            pano,
            creator: image.creatorUsername,
          });
          if (
            first &&
            pano &&
            context.heading !== undefined &&
            Number.isFinite(compass)
          ) {
            const x = (((0.5 + (context.heading - compass) / 360) % 1) + 1) % 1;
            v.setCenter([x, 0.5]);
          }
          setStatus("");
        });
        v.on("bearing", ({ bearing }) => {
          if (viewer.current !== v) return;
          pose.current.heading = bearing;
          arrow.current?.setRotation(bearing);
          onPose(pose.current.at, bearing);
        });
        v.on("sequenceedges", ({ status }) => {
          if (viewer.current !== v) return;
          setEdges({
            prev:
              status.edges.find(
                (e) => e.data.direction === NavigationDirection.Prev,
              )?.target ?? "",
            next:
              status.edges.find(
                (e) => e.data.direction === NavigationDirection.Next,
              )?.target ?? "",
          });
        });
      }
      await viewer.current.moveTo(target);
    }
    open()
      .catch(() => {
        if (cancelled) return;
        if (!hasCapture.current) {
          setTarget("");
          setStatus("Finding nearby photos…");
          setUseKarta(true);
        } else {
          setStatus(
            "This photograph could not be opened. Choose another image or retry.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [target, selection, onPose, context.heading, useKarta]);
  useEffect(
    () => () => {
      const active = viewer.current;
      viewer.current = null;
      active?.remove();
    },
    [useKarta],
  );
  const kartaTarget = useKarta
    ? rows.find((p) => p.id === target)?.karta
    : undefined;
  const kartaCapture = useKarta ? capture?.karta : undefined;
  const kartaImage = triedFullImage
    ? kartaTarget?.fullImage
    : kartaTarget?.image;
  const adjacent = (direction: number) =>
    kartaCapture
      ? (rows.find(
          ({ karta }) =>
            karta?.sequence === kartaCapture.sequence &&
            karta.index === kartaCapture.index + direction,
        )?.id ?? "")
      : "";
  const previous = useKarta ? adjacent(-1) : edges.prev;
  const next = useKarta ? adjacent(1) : edges.next;
  const options = rows.slice(0, 25);
  function showKarta(photo: KartaPhoto) {
    const heading = photo.heading ?? context.heading ?? 0;
    pose.current = { at: photo.at, heading };
    onPose(photo.at, heading);
    hasCapture.current = true;
    setCapture({ ...photo, karta: photo, pano: false });
    setBusy(false);
    setStatus("");
  }
  function failedKarta(photo: KartaPhoto) {
    if (!triedFullImage && photo.fullImage && photo.image !== photo.fullImage) {
      setTriedFullImage(true);
      return;
    }
    failedImages.current.add(photo.id);
    if (!capture && failedImages.current.size < 5) {
      const alternative = options.find((p) => !failedImages.current.has(p.id));
      if (alternative) {
        selectImage(alternative.id);
        return;
      }
    }
    setBusy(false);
    setStatus(
      "This photo couldn’t load. Choose another nearby photo or retry.",
    );
  }
  const location = useMemo(
    () => (capture && route ? locateOnRoute(route, capture.at) : null),
    [capture, route],
  );
  const turn =
    route && location && location.gap < 50
      ? route.turns.find(
          (t) => route.offsets[t.begin_shape_index] > location.along,
        )
      : null;
  return (
    <>
      <div className="street-image">
        {useKarta ? (
          <div
            ref={frameWindow}
            className={`street-frame-window${zoomed ? " zoomed" : ""}`}
            tabIndex={zoomed ? 0 : undefined}
            aria-label="Street photograph"
          >
            {kartaTarget && kartaImage && (
              // Provider-hosted imagery is already processed and attributed.
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={`${kartaTarget.id}-${selection}`}
                className={`street-frame${kartaCapture && kartaTarget.id !== kartaCapture.id ? " pending-frame" : ""}`}
                src={kartaImage}
                alt="Street-level photograph from KartaView"
                onLoad={() => showKarta({ ...kartaTarget, image: kartaImage })}
                onError={() => failedKarta(kartaTarget)}
              />
            )}
            {kartaCapture && kartaTarget?.id !== kartaCapture.id && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                className="street-frame"
                src={kartaCapture.image}
                alt="Street-level photograph from KartaView"
              />
            )}
          </div>
        ) : (
          <div
            className="street-frame-window"
            ref={host}
            aria-label="Interactive Mapillary photograph"
          />
        )}
      </div>
      <section className="photo-controls" aria-label="Photo Street View">
        <header className="photo-heading-row">
          <h2>Photo Street View</h2>
          <button onClick={onExit}>Exit Street View</button>
        </header>
        {context.label && <small>{context.label}</small>}
        <span role="status">{busy ? "Loading photograph…" : status}</span>
        {capture && (
          <>
            <div className="photo-actions">
              <button
                disabled={busy || !previous}
                onClick={() => selectImage(previous)}
              >
                Previous photo
              </button>{" "}
              <button
                disabled={busy || !next}
                onClick={() => selectImage(next)}
              >
                Next photo
              </button>{" "}
              {kartaCapture ? (
                <button
                  onClick={() => {
                    setZoomed(!zoomed);
                    frameWindow.current?.scrollTo(0, 0);
                  }}
                  aria-pressed={zoomed}
                >
                  {zoomed ? "Fit photo" : "Zoom photo"}
                </button>
              ) : (
                <button onClick={() => viewer.current?.setCenter([0.5, 0.5])}>
                  Recenter photo
                </button>
              )}
            </div>
            <small>
              {capture.pano ? "360° panorama" : "Directional photograph"} ·{" "}
              {capture.date > 0
                ? new Date(capture.date).toLocaleDateString(undefined, {
                    year: "numeric",
                    month: "short",
                    timeZone: "UTC",
                  })
                : "Capture date unavailable"}{" "}
              · {Math.round(distance(context.at, capture.at))} m from selection
            </small>
            <small className="photo-credit">
              {kartaCapture ? (
                <a
                  href={`https://kartaview.org/details/${kartaCapture.sequence}/${kartaCapture.index}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  © Grab and KartaView Contributors
                  {capture.creator && ` · ${capture.creator}`}
                </a>
              ) : (
                <a
                  href={
                    "https://www.mapillary.com/app/?pKey=" +
                    encodeURIComponent(capture.id)
                  }
                  target="_blank"
                  rel="noreferrer"
                >
                  Mapillary · {capture.creator || "Image attribution"}
                </a>
              )}
              <a
                href={
                  kartaCapture
                    ? "https://creativecommons.org/licenses/by-sa/4.0/"
                    : "https://help.mapillary.com/hc/en-us/articles/115001770409-CC-BY-SA-license-for-open-data"
                }
                target="_blank"
                rel="noreferrer"
              >
                Imagery license · CC BY-SA
              </a>
            </small>
            {location && (
              <small>
                {turn
                  ? "Nearby route · " + turn.instruction
                  : Math.round(location.gap) + " m from route"}
              </small>
            )}
          </>
        )}
        {rows.length > 0 && (
          <label>
            Nearby photos
            <select
              value={busy ? target : (capture?.id ?? target)}
              disabled={busy}
              onChange={(e) => selectImage(e.target.value)}
            >
              {target && !options.some((r) => r.id === target) && (
                <option value={target}>Selected photograph</option>
              )}
              {options.map((r, i) => (
                <option value={r.id} key={r.id}>
                  Photo {i + 1} · {Math.round(distance(context.at, r.at))} m
                </option>
              ))}
            </select>
          </label>
        )}
        {status && status !== "Finding nearby photos…" && !busy && (
          <button
            onClick={() => {
              if (target) {
                failedImages.current.clear();
                selectImage(target);
              } else {
                setStatus("Finding nearby photos…");
                setRetry((n) => n + 1);
              }
            }}
          >
            Retry imagery
          </button>
        )}
        <div className="photo-actions">
          <button onClick={onDirections}>Directions here</button>
          <button onClick={onGround}>3D ground view</button>
          {capture && (
            <button aria-expanded={expanded} onClick={expand}>
              {expanded ? "Reduce minimap" : "Expand minimap"}
            </button>
          )}
        </div>
      </section>
    </>
  );
}
