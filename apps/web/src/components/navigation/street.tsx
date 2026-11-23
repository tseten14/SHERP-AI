import { useEffect, useRef, useState } from "react";
import type { Viewer } from "mapillary-js";
import type { Coord } from "./routes";
export function Street({
  center,
  onMarkers,
}: {
  center: Coord;
  onMarkers: (list: { id: string; at: Coord }[]) => void;
}) {
  const token = process.env.NEXT_PUBLIC_MAPILLARY_TOKEN;
  const el = useRef<HTMLDivElement>(null),
    [photos, setPhotos] = useState<{ id: string; at: Coord }[]>([]),
    [id, setId] = useState(""),
    [message, setMessage] = useState("");
  useEffect(() => {
    if (!token) return;
    const ctrl = new AbortController();
    const [x, y] = center;
    const params = new URLSearchParams({
      access_token: token,
      fields: "id,geometry",
      bbox: [x - 0.003, y - 0.003, x + 0.003, y + 0.003].join(","),
      limit: "12",
    });
    fetch("https://graph.mapillary.com/images?" + params, {
      signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(8000)]),
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const d = await r.json();
        if (ctrl.signal.aborted) return;
        const rows = d.data.map(
          (f: { id: string; geometry: { coordinates: Coord } }) => ({
            id: f.id,
            at: f.geometry.coordinates,
          }),
        );
        setPhotos(rows);
        onMarkers(rows);
        setMessage(rows.length ? "" : "No nearby photos returned.");
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setMessage("Imagery service unavailable.");
      });
    return () => ctrl.abort();
  }, [center, onMarkers, token]);
  useEffect(() => {
    if (!token || !id || !el.current) return;
    let viewer: Viewer | undefined,
      closed = false;
    import("mapillary-js")
      .then(({ Viewer }) => {
        if (closed || !el.current) return;
        viewer = new Viewer({ container: el.current, accessToken: token });
        return viewer.moveTo(id);
      })
      .catch(() => {
        if (!closed) setMessage("Could not open this image.");
      });
    return () => {
      closed = true;
      viewer?.remove();
    };
  }, [id, token]);
  return (
    <>
      <p>Ground-level 3D simulation. Drag to look around.</p>
      {!token ? (
        <small>Photographic coverage requires a Mapillary client token.</small>
      ) : (
        <>
          <label>
            Nearby street imagery
            <select value={id} onChange={(e) => setId(e.target.value)}>
              <option value="">3D ground view</option>
              {photos.map((p) => (
                <option key={p.id}>{p.id}</option>
              ))}
            </select>
          </label>
          {id && <div ref={el} className="nav-photo" />}
          <small>{message}</small>
        </>
      )}
    </>
  );
}
