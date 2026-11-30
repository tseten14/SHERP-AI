import * as THREE from "three";
import type { Sign } from "./place-signs";

// One texture and draw per active window, with mipmaps for distant lettering.
export function facadeNames(signs: Sign[]) {
  if (!signs.length) return;
  const canvas = document.createElement("canvas");
  const width = 256,
    height = 48,
    cols = 4,
    rows = Math.ceil(signs.length / cols);
  canvas.width = width * cols;
  canvas.height = height * rows;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const vertices: number[] = [],
    uv: number[] = [],
    indices: number[] = [];
  for (const [i, sign] of signs.entries()) {
    const cellX = (i % cols) * width,
      cellY = Math.floor(i / cols) * height;
    ctx.fillStyle = sign.kind === "building" ? "#39403d" : "#35484a";
    ctx.fillRect(cellX, cellY, width, height);
    ctx.fillStyle = "#ebe4d4";
    ctx.font = "500 25px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(sign.name, cellX + width / 2, cellY + height / 2, width - 15);
    const [x, z] = sign.at,
      [tx, tz] = sign.tangent;
    const h = Math.min(0.7, (sign.width * height) / width);
    for (const [sx, sy] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      // Camera-facing text reads left to right with local +Y up.
      vertices.push(
        x + (tx * sign.width * sx) / 2,
        sign.y + (sy * h) / 2,
        z + (tz * sign.width * sx) / 2,
      );
      uv.push(
        (cellX + (sx > 0 ? width - 1 : 1)) / canvas.width,
        1 - (cellY + (sy > 0 ? 1 : height - 1)) / canvas.height,
      );
    }
    const k = i * 4;
    indices.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  const texture = new THREE.CanvasTexture(canvas);
  Object.assign(texture, { colorSpace: "srgb" });
  const material = new THREE.MeshLambertMaterial({ map: texture });
  const mesh = new THREE.Mesh(g, material);
  mesh.name = "facade-names";
  return {
    mesh,
    dispose() {
      mesh.removeFromParent();
      texture.dispose();
      material.dispose();
      g.dispose();
    },
  };
}
