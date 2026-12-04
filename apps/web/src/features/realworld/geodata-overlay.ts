import type { Geometry, Position } from "geojson";
import {
  geodata,
  pathId,
  useMappingResource,
  type Snapshot,
} from "@/features/mapping/data";
import type { Coord } from "./geo";

const id = /^(?!\.{1,2}$)[A-Za-z0-9._~-]{1,200}$/;

export function overlayLocation(query: URLSearchParams): Coord | null {
  const map = query.get("geodataMap");
  const version = query.get("geodataVersion");
  if (!map || !version || !id.test(map) || !id.test(version)) return null;
  const at = query.get("geodataAt")?.split(",");
  if (at?.length !== 2 || at.some((part) => !part.trim())) return null;
  const [lon, lat] = at.map(Number);
  return Math.abs(lon) <= 180 && Math.abs(lat) <= 85 ? [lon, lat] : null;
}

export function useGeoDataOverlay(query: URLSearchParams, active: boolean) {
  const mapId = query.get("geodataMap");
  const versionId = query.get("geodataVersion");
  const requested = Boolean(
    mapId && versionId && id.test(mapId) && id.test(versionId),
  );
  const resource = useMappingResource<Snapshot>(
    active && requested && mapId && versionId
      ? `${geodata}/maps/${pathId(mapId)}/snapshot?version_id=${pathId(versionId)}`
      : null,
  );
  return { ...resource, requested };
}

export function overlayPaths(
  snapshot: Snapshot,
  toLocal: (at: Coord) => [number, number],
) {
  const lines = new Path2D();
  const points: [number, number][] = [];
  const local = ([lon, lat]: Position) => toLocal([lon, lat]);
  function line(coordinates: Position[]) {
    coordinates.forEach((at, index) =>
      index ? lines.lineTo(...local(at)) : lines.moveTo(...local(at)),
    );
  }
  function add(geometry: Geometry) {
    switch (geometry.type) {
      case "Point":
        points.push(local(geometry.coordinates));
        break;
      case "MultiPoint":
        points.push(...geometry.coordinates.map(local));
        break;
      case "LineString":
        line(geometry.coordinates);
        break;
      case "Polygon":
      case "MultiLineString":
        geometry.coordinates.forEach(line);
        break;
      case "MultiPolygon":
        geometry.coordinates.forEach((polygon) => polygon.forEach(line));
        break;
      case "GeometryCollection":
        geometry.geometries.forEach(add);
        break;
    }
  }
  snapshot.features.forEach((feature) => add(feature.geometry));
  return { lines, points };
}
