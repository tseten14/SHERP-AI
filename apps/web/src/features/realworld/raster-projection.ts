import { frame, type Bounds, type Coord, type XY } from "./geo";

/** Second-order inverse of the local tangent plane, for north-up WGS84 rasters.
 * Calibrate from the same ellipsoid as the road graph once per origin. Longitude
 * scale varies with northing, and constant latitude curves away from local east.
 * Keeping coefficients in UV per metre avoids subtracting degrees in float32.
 */
export function rasterProjection(
  center: Coord,
  [w, s, e, n]: readonly [...Bounds],
) {
  const { toGeo } = frame(center);
  const h = 1000;
  const east = toGeo(h, 0),
    north = toGeo(0, -h),
    south = toGeo(0, h);
  const u: [number, number, number] = [
    (center[0] - w) / (e - w),
    (east[0] - center[0]) / (h * (e - w)),
    (toGeo(h, h)[0] - toGeo(h, -h)[0]) / (2 * h * h * (e - w)),
  ];
  const v: [number, number, number, number] = [
    (center[1] - s) / (n - s),
    (south[1] - north[1]) / (2 * h * (n - s)),
    (east[1] - center[1]) / (h * h * (n - s)),
    (south[1] + north[1] - 2 * center[1]) / (2 * h * h * (n - s)),
  ];
  return {
    u,
    v,
    uv(x: number, z: number): XY {
      return [
        u[0] + x * (u[1] + u[2] * z),
        v[0] + z * v[1] + v[2] * x * x + v[3] * z * z,
      ];
    },
  };
}

// A daylight photograph already includes skylight. Reduce its black pedestal
// and exposure in linear space before the scene lights it again. Both crops
// need the same response where they crossfade on roofs and terrain.
export const aerialSample = (image: string, uv: string) =>
  `aerialTone(texture2D(${image},${uv}).rgb)`;

export const aerialTone = `
#ifndef SHERPAI_AERIAL_TONE
#define SHERPAI_AERIAL_TONE
vec3 aerialTone(vec3 photo){
  vec3 linearColor=max(photo-vec3(.009,.013,.017),vec3(.003));
  // Preserve contrast on light roofs under the second daylight pass.
  float luma=dot(linearColor,vec3(.2126,.7152,.0722));
  return linearColor*(.69/(1.+.48*luma));
}
#endif
`;

export const rasterUV = (point: string, prefix: string) =>
  `vec2(${prefix}U.x + ${point}.x*(${prefix}U.y + ${point}.y*${prefix}U.z),
        ${prefix}V.x + ${point}.y*${prefix}V.y + dot(${point}*${point},${prefix}V.zw))`;
