import { atlasUv, type PhotoQuad } from "../realworld/campus-landmarks";
import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { XY } from "../realworld/geo";

const maps = {
  marble: ["/estate/marble-01.jpg", 1.75],
  brick: ["/realworld/reality-brick.webp", 2.7],
  stone: ["/realworld/reality-stone.webp", 3],
  concrete: ["/realworld/reality-concrete.webp", 3],
  lawn: ["/realworld/ground-grain.webp", 4.8],
  pavement: ["/realworld/asphalt-color.webp", 4],
  roof: ["/estate/grey_roof_01.webp", 3.6],
  wood: ["/estate/wood_floor.webp", 3.4],
} as const;
type Surface =
  | keyof typeof maps
  | "photo"
  | "paint"
  | "glass"
  | "brass"
  | "lamps"
  | "ceiling"
  | "cloth"
  | "shade";
type Buffers = {
  positions: number[];
  uv: number[];
  colors: number[];
  normals: number[];
};
export type XYZ = [number, number, number];

// Static triangles grouped by finish. Texture density is in metres, so long
// facades and short returns share courses even across different window bays.
export class BuildingMesh {
  private buffers = new Map<Surface, Buffers>();
  private colors = new Map<string, T.Color>();
  private cube = new T.BoxGeometry().toNonIndexed();
  private sphere = new T.SphereGeometry(0.5, 16, 10).toNonIndexed();
  private cylinder = new T.CylinderGeometry(0.5, 0.5, 1, 24).toNonIndexed();
  private tint(color: string) {
    let tint = this.colors.get(color);
    if (!tint) {
      tint = new T.Color(color);
      this.colors.set(color, tint);
    }
    return tint;
  }
  private batch(surface: Surface) {
    let data = this.buffers.get(surface);
    if (!data) {
      data = { positions: [], uv: [], normals: [], colors: [] };
      this.buffers.set(surface, data);
    }
    return data;
  }
  box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: string,
    surface: Surface = "paint",
    turn = 0,
    round: number | "oval" | "round" = 0,
  ) {
    if (Math.min(w, h, d) < 0.001) return;
    const b = this.batch(surface),
      t = this.tint(color),
      co = Math.cos(turn),
      si = Math.sin(turn);
    const rounded = typeof round === "number" && round > 0;
    const geometry =
      round === "oval"
        ? this.sphere
        : round === "round"
          ? this.cylinder
          : rounded
            ? new RoundedBoxGeometry(
                w,
                h,
                d,
                2,
                Math.min(w / 2, h / 2, d / 2, round),
              )
            : this.cube;
    const { position: p, normal: n } = geometry.attributes;
    for (let i = 0; i < p.count; i++) {
      const a = p.getX(i) * (rounded ? 1 : w),
        v = p.getY(i) * (rounded ? 1 : h),
        c = p.getZ(i) * (rounded ? 1 : d);
      let nx = n.getX(i),
        ny = n.getY(i),
        nz = n.getZ(i);
      if (round === "oval") {
        nx /= w;
        ny /= h;
        nz /= d;
        const scale = Math.hypot(nx, ny, nz) || 1;
        nx /= scale;
        ny /= scale;
        nz /= scale;
      }
      b.positions.push(x + co * a - si * c, y + v, z + si * a + co * c);
      b.normals.push(nx * co - nz * si, ny, nz * co + nx * si);
      b.colors.push(t.r, t.g, t.b);
      if (Math.abs(ny) > 0.7) b.uv.push(x + a, z + c);
      else b.uv.push(Math.abs(nx) > 0.7 ? z + c : x + a, y + v);
    }
    if (rounded) geometry.dispose();
  }
  triangle(
    a: XYZ,
    b: XYZ,
    c: XYZ,
    color: string,
    surface: Surface,
    vertical = false,
  ) {
    const data = this.batch(surface),
      t = this.tint(color);
    const normal = T.Triangle.getNormal(
      new T.Vector3(...a),
      new T.Vector3(...b),
      new T.Vector3(...c),
      new T.Vector3(),
    );
    if (!vertical && normal.y < 0) {
      normal.negate();
      [b, c] = [c, b];
    }
    for (const p of [a, b, c]) {
      data.positions.push(...p);
      data.normals.push(normal.x, normal.y, normal.z);
      data.colors.push(t.r, t.g, t.b);
      data.uv.push(vertical ? p[0] + p[2] : p[0], vertical ? p[1] : p[2]);
    }
  }
  photo: PhotoQuad = (p, q, r, s, patch) => {
    const data = this.batch("photo");
    const normal = T.Triangle.getNormal(
      new T.Vector3(...p),
      new T.Vector3(...q),
      new T.Vector3(...r),
      new T.Vector3(),
    );
    for (const index of [0, 1, 2, 0, 2, 3]) {
      data.positions.push(...[p, q, r, s][index]);
      data.colors.push(1, 1, 1);
      data.normals.push(normal.x, normal.y, normal.z);
      data.uv.push(
        ...atlasUv(
          patch,
          index === 1 || index === 2 ? 1 : 0,
          index >= 2 ? 1 : 0,
        ),
      );
    }
  };
  finish(root: T.Object3D, load: (url: string) => T.Texture) {
    for (const [key, data] of this.buffers) {
      const geo = new T.BufferGeometry();
      geo.setAttribute(
        "position",
        new T.Float32BufferAttribute(data.positions, 3),
      );
      geo.setAttribute("normal", new T.Float32BufferAttribute(data.normals, 3));
      geo.setAttribute("color", new T.Float32BufferAttribute(data.colors, 3));
      geo.setAttribute("uv", new T.Float32BufferAttribute(data.uv, 2));
      const mat = new T.MeshStandardMaterial({
        vertexColors: true,
        side: T.DoubleSide,
        roughness: key === "marble" ? 0.32 : key === "wood" ? 0.54 : 0.88,
      });
      if (key in maps) {
        const [url, size] = maps[key as keyof typeof maps];
        const tex = load(url);
        tex.wrapS = tex.wrapT = T.RepeatWrapping;
        tex.repeat.set(1 / size, 1 / size);
        mat.map = tex;
        if (key !== "lawn" && key !== "marble") {
          mat.bumpMap = tex;
          mat.bumpScale = key === "wood" ? 0.025 : 0.07;
        }
      }
      if (key === "photo")
        mat.map = load("/realworld/capture/campus-facades.webp");
      if (key === "cloth") {
        const cloth = load("/estate/cloth-normal.webp");
        Object.assign(cloth, { colorSpace: "" });
        cloth.wrapS = cloth.wrapT = T.RepeatWrapping;
        cloth.repeat.set(0.8, 0.8);
        mat.normalMap = cloth;
        mat.normalScale.set(0.58, 0.58);
      }
      if (key === "ceiling") mat.emissive.set("#84817a");
      if (key === "lamps") mat.emissive.set("#ffda9c");
      if (key === "glass")
        Object.assign(mat, {
          roughness: 0.14,
          metalness: 0.45,
          transparent: true,
          opacity: 0.46,
          depthWrite: false,
        });
      if (key === "brass")
        Object.assign(mat, { roughness: 0.32, metalness: 0.62 });
      if (key === "shade")
        Object.assign(mat, {
          transparent: true,
          opacity: 0.17,
          depthWrite: false,
        });
      const mesh = new T.Mesh(geo, mat);
      mesh.name = key;
      mesh.castShadow = key !== "glass" && key !== "shade";
      mesh.receiveShadow = true;
      root.add(mesh);
    }
    this.buffers.clear();
    this.cube.dispose();
    this.cylinder.dispose();
    this.sphere.dispose();
  }
}

export function triangles(rings: XY[][]) {
  const [outer, ...holes] = rings.map((r) => r.map((p) => new T.Vector2(...p)));
  const pts = rings.flat();
  return T.ShapeUtils.triangulateShape(outer, holes).map((face) =>
    face.map((i) => pts[i]),
  );
}
