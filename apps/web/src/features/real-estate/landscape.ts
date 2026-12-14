import * as T from "three";
import { stableNumber } from "../realworld/facade-layout";
import { clamp, type XY } from "../realworld/geo";
import { foliageMaterial, foliageSlices } from "../realworld/foliage-slices";
import { closest, inside } from "../realworld/physics";
import { contains, edges, length, type Site } from "./site-plan";

// A small resampled window keeps image readback independent of the size of the
// regional mosaic. Ignore foliage and deep shadow when estimating roof tint.
export function sampleSite(
  site: Site,
  image: HTMLImageElement,
  scene: T.Scene,
) {
  const sample = document.createElement("canvas");
  sample.width = sample.height = 204;
  const ctx = sample.getContext("2d", { willReadFrequently: true });
  if (!ctx) return [];
  function pixels(x: number, z: number): XY {
    const [lon, lat] = site.toGeo(x, z);
    return [
      ((lon + 83.767) / 0.046) * image.naturalWidth,
      ((42.294 - lat) / 0.034) * image.naturalHeight,
    ];
  }
  const [cx, cy] = pixels(...site.bounds.center);
  ctx.drawImage(image, cx - 102, cy - 102, 204, 204, 0, 0, 204, 204);
  const colors = ctx.getImageData(0, 0, 204, 204).data;
  const roof: number[][] = [],
    canopy: XY[] = [];
  const { left, right, near, far, center } = site.bounds;
  const [x0, y0] = pixels(0, 0),
    [x1, y1] = pixels(1, 0),
    [x2, y2] = pixels(0, 1);
  for (let i = -82; i <= 82; i++)
    for (let j = -82; j <= 82; j++) {
      const x = center[0] + i,
        z = center[1] + j;
      const u = Math.floor(102 + x0 - cx + (x1 - x0) * x + (x2 - x0) * z);
      const v = Math.floor(102 + y0 - cy + (y1 - y0) * x + (y2 - y0) * z);
      if (u < 0 || u >= 204 || v < 0 || v >= 204) continue;
      const offset = 4 * (u + 204 * v),
        r = colors[offset],
        g = colors[offset + 1],
        b = colors[offset + 2];
      if (
        x >= left &&
        x <= right &&
        z >= far &&
        z <= near &&
        contains([x, z], site.rings)
      ) {
        if (
          Math.max(r, g, b) - Math.min(r, g, b) < 38 &&
          g > 42 &&
          g < 225 &&
          g < r * 1.09
        )
          roof.push([r, g, b]);
      } else if (
        i % 4 === 0 &&
        j % 4 === 0 &&
        g > r * 1.07 &&
        g > b * 1.16 &&
        g > 42 &&
        g < 128 &&
        Math.hypot(i, j) > 18
      ) {
        const pt: XY = [x, z];
        if (
          canopy.length >= 110 ||
          canopy.some((t) => length(t, pt) < 8) ||
          site.trees.some((t) => length(t, pt) < 5)
        )
          continue;
        if (site.neighbors.some((n) => inside(pt, n.ring))) continue;
        if (
          site.lanes.some((l) =>
            l.points.some(
              (p, k) =>
                k > 0 &&
                length(pt, closest(pt, p, l.points[k - 1])) <
                  l.width * 0.5 + 0.85,
            ),
          )
        )
          continue;
        canopy.push(pt);
      }
    }
  if (roof.length >= 10) {
    const median = roof.sort((a, b) => a[1] - b[1])[
      Math.floor(roof.length / 2)
    ];
    const mesh = scene.getObjectByName("roof");
    if (
      mesh instanceof T.Mesh &&
      mesh.material instanceof T.MeshStandardMaterial
    ) {
      const intensity = median.map((c) => clamp((c / 105) ** 1.6, 0.5, 2.6));
      mesh.material.color.setRGB(intensity[0], intensity[1], intensity[2]);
    }
  }
  return canopy;
}

export function plantTrees(
  site: Site,
  points: XY[],
  street: T.Group,
  texture: T.Texture,
) {
  const { width, center } = site.bounds;
  const trees = points.filter(
    ([x, z]) =>
      !contains([x, z], site.rings) &&
      !(z > 0 && Math.abs(x - center[0]) < width * 0.68 + 0.24 * z),
  );
  if (!trees.length) return;
  const grove = new T.InstancedMesh(
    foliageSlices(true),
    foliageMaterial(texture, { value: 0 }),
    trees.length,
  );
  const transform = new T.Object3D();
  trees.forEach(([x, z], i) => {
    const h = 7 + Math.abs(Math.sin(x * 33 + z * 26)) * 7;
    transform.scale.set(h * 0.88, h, h * 0.88);
    transform.position.set(x, h / 2, z);
    transform.rotation.y = x;
    transform.updateMatrix();
    grove.setMatrixAt(i, transform.matrix);
  });
  grove.castShadow = grove.receiveShadow = true;
  grove.customDepthMaterial = foliageMaterial(texture, { value: 0 }, true);
  street.add(grove);
}

// Low foundation planting is illustrative. Keep the path and steps clear.
export function garden(site: Site, street: T.Group) {
  if (site.commercial || site.part.size < 35) return;
  const plants: XY[] = [];
  for (const { a, size, dx, dz } of edges(site.rings[0])) {
    if (dx < 0.8) continue;
    for (let i = 0.53; i < size - 0.18; i += 0.84) {
      const x = a[0] + dx * i - dz * 0.65,
        z = a[1] + dz * i + dx * 0.65;
      if (Math.abs(x) > 1.93 && !contains([x, z], site.rings))
        plants.push([x, z]);
    }
  }
  if (!plants.length) return;
  const bush = new T.InstancedMesh(
    new T.IcosahedronGeometry(1, 0),
    new T.MeshStandardMaterial({ roughness: 0.9 }),
    plants.length * 160,
  );
  const transform = new T.Object3D();
  plants.forEach(([x, z], i) => {
    const height = 0.52 + 0.35 * stableNumber(site.part.id + "-plant-" + i);
    for (let j = 0; j < 160; j++) {
      const theta = j * 2.4,
        y = j / 160,
        r = 0.45 * Math.sqrt(1 - y * y);
      transform.position.set(
        x + Math.cos(theta) * r,
        y * height,
        z + Math.sin(theta) * r,
      );
      transform.rotation.set(i + j, theta, y);
      const radius = 0.085 + (0.072 * (j % 4)) / 4;
      transform.scale.set(radius, radius * 0.86, radius);
      transform.updateMatrix();
      bush.setMatrixAt(i * 160 + j, transform.matrix);
      bush.setColorAt(
        i * 160 + j,
        new T.Color(
          j % 19 === 0 && y > 0.5 ? "#f8dcc4" : i % 3 ? "#608046" : "#738d53",
        ).multiplyScalar(0.38 + y * 0.65),
      );
    }
  });
  bush.castShadow = bush.receiveShadow = true;
  street.add(bush);
}
