import type { DetectionResult } from "@/types/detection";
import type { MergedSatelliteBuilding } from "@/lib/satelliteBuildingDedupe";

/** Geographic bounds of the map viewport at the moment of html2canvas capture. */
export interface MapScanBounds {
  west: number;
  east: number;
  north: number;
  south: number;
}

/** Bounds eligible for WGS84 export from a north-up Web Mercator capture. */
export function usableMapBounds(bounds: MapScanBounds | null): bounds is MapScanBounds {
  return !!bounds && Object.values(bounds).every(Number.isFinite) &&
    bounds.west >= -180 && bounds.east <= 180 && bounds.west < bounds.east &&
    bounds.south >= -85.051129 && bounds.north <= 85.051129 && bounds.south < bounds.north;
}

export function pixelToLatLng(
  x: number, y: number, bounds: MapScanBounds, imageWidth: number, imageHeight: number,
): { lat: number; lng: number } {
  if (!usableMapBounds(bounds) || ![x, y, imageWidth, imageHeight].every(Number.isFinite) ||
      imageWidth <= 0 || imageHeight <= 0) throw new Error("Invalid map capture or image dimensions");
  const radians = Math.PI / 180;
  const mercatorY = (lat: number) => Math.asinh(Math.tan(lat * radians));
  const north = mercatorY(bounds.north);
  const lat = Math.atan(Math.sinh(north + (mercatorY(bounds.south) - north) * y / imageHeight)) / radians;
  const lng = bounds.west + (bounds.east - bounds.west) * x / imageWidth;
  return { lat, lng };
}

/** Closed GeoJSON exterior ring [lng, lat][] from a segmentation polygon in pixel space. */
export function polygonPxToWgs84Ring(
  polygon_px: [number, number][],
  bounds: MapScanBounds,
  imageWidth: number,
  imageHeight: number,
): [number, number][] | null {
  if (!polygon_px || polygon_px.length < 3) return null;
  const ring: [number, number][] = polygon_px.map(([x, y]) => {
    const p = pixelToLatLng(x, y, bounds, imageWidth, imageHeight);
    return [p.lng, p.lat];
  });
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) {
    ring.push([first[0], first[1]]);
  }
  return ring;
}

/** Rectangle footprint from bbox corners in pixel space → closed [lng, lat][] ring. */
export function bboxPxToWgs84Ring(
  bbox: { xmin: number; ymin: number; xmax: number; ymax: number },
  bounds: MapScanBounds,
  imageWidth: number,
  imageHeight: number,
): [number, number][] {
  const corners: [number, number][] = [
    [bbox.xmin, bbox.ymin],
    [bbox.xmax, bbox.ymin],
    [bbox.xmax, bbox.ymax],
    [bbox.xmin, bbox.ymax],
    [bbox.xmin, bbox.ymin],
  ];
  return corners.map(([x, y]) => {
    const p = pixelToLatLng(x, y, bounds, imageWidth, imageHeight);
    return [p.lng, p.lat] as [number, number];
  });
}

export function mergedBuildingCentersToMapPoints(
  merged: MergedSatelliteBuilding[],
  bounds: MapScanBounds,
  imageWidth: number,
  imageHeight: number,
): Array<{ lat: number; lng: number }> {
  return merged.map((m) =>
    pixelToLatLng(m.center_px.x, m.center_px.y, bounds, imageWidth, imageHeight),
  );
}

/**
 * @deprecated Prefer mergeSatelliteDetectionsOnePerBuilding + mergedBuildingCentersToMapPoints
 */
export function detectionCentersToMapPoints(
  result: DetectionResult,
  bounds: MapScanBounds,
): Array<{ lat: number; lng: number }> {
  const { image_width: iw, image_height: ih, detections } = result;
  if (iw <= 0 || ih <= 0) return [];

  return detections.map(({ bbox }) =>
    pixelToLatLng((bbox.xmin + bbox.xmax) / 2, (bbox.ymin + bbox.ymax) / 2, bounds, iw, ih),
  );
}
