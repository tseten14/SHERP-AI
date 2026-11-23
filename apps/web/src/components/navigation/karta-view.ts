import { distance, type Coord } from "./routes";

export type KartaPhoto = {
  id: string;
  at: Coord;
  image: string;
  fullImage: string;
  sequence: string;
  index: number;
  heading: number | null;
  date: number;
  creator: string;
};

type KartaRow = {
  id: string;
  sequence_id: string;
  sequence_index: string;
  lat: string;
  lng: string;
  heading: string;
  shot_date: string;
  projection: string;
  name: string;
  lth_name: string;
  username: string;
};

const endpoint = "https://api.kartaview.org/1.0/list/nearby-photos/";
const cache = new Map<string, { rows: KartaPhoto[]; expires: number }>();

function imageUrl(name: string) {
  const path = /^storage(\d+)\/(files\/photo\/[\w./-]+\.(?:jpe?g|png))$/i.exec(
    name,
  );
  if (!path) return "";
  const original = `https://storage${path[1]}.openstreetcam.org/${path[2]}`;
  const encoded = btoa(original)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  return "https://cdn.kartaview.org/pr:sharp/" + encoded;
}

export async function nearbyKarta(at: Coord, signal: AbortSignal) {
  const key = at.map((coordinate) => coordinate.toFixed(4)).join(",");
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.rows;

  const response = await fetch(endpoint, {
    method: "POST",
    body: new URLSearchParams({
      lat: String(at[1]),
      lng: String(at[0]),
      radius: "500",
    }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
  });
  if (!response.ok) throw Error("The street imagery service is unavailable.");
  const data = await response.json();
  if (data.status?.apiCode !== 600 || !Array.isArray(data.currentPageItems))
    throw Error("The street imagery service is unavailable.");

  const rows = (data.currentPageItems as KartaRow[])
    .flatMap((row) => {
      const fullImage = imageUrl(row.name);
      const image = imageUrl(row.lth_name) || fullImage;
      const point: Coord = [Number(row.lng), Number(row.lat)];
      const index = Number(row.sequence_index);
      if (
        !image ||
        row.projection !== "PLANE" ||
        !/^\d+$/.test(row.id) ||
        !/^\d+$/.test(row.sequence_id) ||
        !row.lat ||
        !row.lng ||
        !point.every(Number.isFinite) ||
        !Number.isInteger(index) ||
        distance(at, point) > 505
      )
        return [];

      const heading = Number(row.heading);
      const photo: KartaPhoto = {
        id: "karta:" + row.id,
        at: point,
        image,
        fullImage,
        sequence: row.sequence_id,
        index,
        heading: row.heading && Number.isFinite(heading) ? heading : null,
        date: Date.parse(row.shot_date?.slice(0, 10)),
        creator: row.username || "",
      };
      return [photo];
    })
    .sort((a, b) => distance(at, a.at) - distance(at, b.at));

  if (cache.size >= 12) cache.clear();
  cache.set(key, { rows, expires: Date.now() + 300000 });
  return rows;
}
