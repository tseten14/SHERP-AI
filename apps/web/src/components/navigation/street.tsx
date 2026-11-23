import { useEffect, useEffectEvent, useRef, useState, useMemo } from "react";
import { Marker, type Map as CityMap } from "maplibre-gl";
import type { Viewer } from "mapillary-js";
import { distance, type Coord, type Journey } from "./routes";
import { locateOnRoute, type StreetContext } from "./street-camera";
type Photo = { id: string; at: Coord };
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
  onExit: () => void;
  onDirections: () => void;
  onGround: () => void;
  expand: () => void;
  expanded: boolean;
}) {
  const host = useRef<HTMLDivElement>(null),
    viewer = useRef<Viewer | null>(null),
    pose = useRef({ at: context.at, heading: context.heading ?? 0 }),
    hasCapture = useRef(false);
  const [rows, setRows] = useState<Photo[]>([]),
    [capture, setCapture] = useState<Capture | null>(null),
    [status, setStatus] = useState(
      token
        ? "Finding nearby images…"
        : "Photo Street View needs a configured Mapillary client token.",
    ),
    [retry, setRetry] = useState(0),
    [target, setTarget] = useState(context.id ?? ""),
    [selection, repeatSelection] = useState(0),
    [busy, setBusy] = useState(Boolean(token && context.id)),
    [edges, setEdges] = useState({ prev: "", next: "" });
  function selectImage(id: string) {
    setBusy(true);
    setTarget(id);
    repeatSelection((n) => n + 1);
  }
  const arrow = useRef<Marker | null>(null);
  const syncMap = useEffectEvent(() => {
    if (!map?.getLayer("paper") || !arrow.current || !hasCapture.current) return;
    const { at, heading } = pose.current;
    arrow.current.setLngLat(at).setRotation(heading).addTo(map);
    map.setCenter(at);
  });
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
    if (map) onMarkers(rows);
  }, [map, rows, onMarkers]);
  useEffect(() => {
    if (!token) return;
    const ctrl = new AbortController();
    nearby(context.at, ctrl.signal)
      .then((list) => {
        if (ctrl.signal.aborted) return;
        setRows(list);
        if (context.id) return;
        const id = list[0]?.id ?? "";
        setTarget(id);
        setBusy(Boolean(id));
        setStatus(id ? "" : "No photographs returned near this point.");
      })
      .catch((e) => {
        if (!ctrl.signal.aborted && !context.id)
          setStatus(e instanceof Error ? e.message : "Imagery lookup failed.");
      });
    return () => ctrl.abort();
  }, [context, retry]);
  useEffect(() => {
    if (!target || !host.current || !token) return;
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
          syncMap();
          if (
            first &&
            pano &&
            context.heading !== undefined &&
            Number.isFinite(compass)
          ) {
            const x = ((0.5 + (context.heading - compass) / 360) % 1 + 1) % 1;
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
        if (!cancelled)
          setStatus(
            "This photograph could not be opened. Choose another image or retry.",
          );
      })
      .finally(() => {
        if (!cancelled) setBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [target, selection, onPose, context.heading]);
  useEffect(
    () => () => {
      const active = viewer.current;
      viewer.current = null;
      active?.remove();
    },
    [],
  );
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
      <div
        className="street-image"
        ref={host}
        aria-label="Interactive Mapillary photograph"
      />
      <section className="photo-controls" aria-label="Photo Street View">
        <h2>Photo Street View</h2>
        {context.label && <small>{context.label}</small>}
        <span role="status">{busy ? "Loading photograph…" : status}</span>
        {capture && (
          <>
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
            <a href="https://help.mapillary.com/hc/en-us/articles/115001770409-CC-BY-SA-license-for-open-data" target="_blank" rel="noreferrer">Imagery license · CC BY-SA</a>
            {location && (
              <small>
                {turn
                  ? "Nearby route · " + turn.instruction
                  : Math.round(location.gap) + " m from route"}
              </small>
            )}
            <div>
              <button
                disabled={busy || !edges.prev}
                onClick={() => selectImage(edges.prev)}
              >
                Previous photo
              </button>{" "}
              <button
                disabled={busy || !edges.next}
                onClick={() => selectImage(edges.next)}
              >
                Next photo
              </button>{" "}
              <button onClick={() => viewer.current?.setCenter([0.5, 0.5])}>
                Recenter photo
              </button>
            </div>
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
              {capture && !rows.some((r) => r.id === capture.id) && (
                <option value={capture.id}>Current photograph</option>
              )}
              {rows.map((r, i) => (
                <option value={r.id} key={r.id}>
                  Photo {i + 1} · {Math.round(distance(context.at, r.at))} m
                </option>
              ))}
            </select>
          </label>
        )}
        {token && status && !busy && (
          <button
            onClick={() => {
              if (target) selectImage(target);
              else {
                setStatus("Finding nearby images…");
                setRetry((n) => n + 1);
              }
            }}
          >
            Retry imagery
          </button>
        )}
        <div>
          <button onClick={onDirections}>Directions here</button> <button onClick={onGround}>3D ground view</button>{" "}
          <button onClick={onExit}>Exit Street View</button>
        </div>
        <button aria-expanded={expanded} onClick={expand}>
          {expanded ? "Reduce minimap" : "Expand minimap"}
        </button>
      </section>
    </>
  );
}
