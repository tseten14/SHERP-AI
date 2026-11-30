import {
  BoxGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  RingGeometry,
} from "three";

// Unit cross-sections along local Z. The nose faces -Z and the Y axis is vertical.
export function coachwork(cabin: boolean) {
  const stations = cabin
    ? [
        [-0.5, 0.46, 0.33, -0.18],
        [-0.24, 0.49, 0.37, 0.4],
        [0.18, 0.5, 0.38, 0.5],
        [0.38, 0.48, 0.35, 0.38],
        [0.5, 0.45, 0.38, -0.24],
      ]
    : [
        [-0.5, 0.37, 0.35, 0.2],
        [-0.46, 0.47, 0.43, 0.34],
        [-0.24, 0.5, 0.46, 0.43],
        [0.22, 0.5, 0.46, 0.5],
        [0.46, 0.47, 0.44, 0.44],
        [0.5, 0.42, 0.38, 0.26],
      ];
  const positions: number[] = [],
    indices: number[] = [];
  const n = 8;
  for (const [z, w, shoulder, top] of stations) {
    for (const [x, y] of [
      [-0.81 * w, -0.5],
      [-w, -0.26],
      [-w, top - 0.16],
      [-shoulder, top],
      [shoulder, top],
      [w, top - 0.16],
      [w, -0.26],
      [0.81 * w, -0.5],
    ])
      positions.push(x, y, z);
  }
  for (let r = 0; r < stations.length - 1; r++)
    for (let j = 0; j < n; j++) {
      const a = r * n + j,
        b = r * n + ((j + 1) % n);
      indices.push(a, a + n, b, b, a + n, b + n);
    }
  const rear = (stations.length - 1) * n;
  for (let k = 1; k < n - 1; k++)
    indices.push(0, k, k + 1, rear, rear + k + 1, rear + k);
  const result = new BufferGeometry();
  result.setAttribute("position", new Float32BufferAttribute(positions, 3));
  result.setIndex(indices);
  result.computeVertexNormals();
  return result;
}

/** All five spokes, tyre and hub share one instanced draw with baked local colours. */
export function roadWheel() {
  const parts: BufferGeometry[] = [];
  const add = (shape: BufferGeometry, color: string) => {
    const flat = shape.index ? shape.toNonIndexed() : shape;
    flat.deleteAttribute("uv");
    const c = new Color(color),
      colors = new Float32Array(flat.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) {
      colors[i] = c.r;
      colors[i + 1] = c.g;
      colors[i + 2] = c.b;
    }
    flat.setAttribute("color", new Float32BufferAttribute(colors, 3));
    if (flat !== shape) shape.dispose();
    parts.push(flat);
  };
  add(new CylinderGeometry(0.5, 0.5, 0.84, 16).rotateZ(Math.PI / 2), "#212426");
  for (const side of [-1, 1]) {
    add(
      new RingGeometry(0.25, 0.34, 16)
        .rotateY((side * Math.PI) / 2)
        .translate(side * 0.423, 0, 0),
      "#9ba0a1",
    );
    for (let i = 0; i < 5; i++) {
      add(
        new BoxGeometry(0.03, 0.07, 0.32)
          .translate(0, 0, 0.14)
          .rotateX((i * 2 * Math.PI) / 5)
          .translate(side * 0.43, 0, 0),
        "#a2a4a5",
      );
    }
  }
  const geometry = new BufferGeometry();
  for (const name of ["position", "normal", "color"]) {
    const values = parts.flatMap((part) =>
      Array.from(part.getAttribute(name).array),
    );
    geometry.setAttribute(name, new Float32BufferAttribute(values, 3));
  }
  parts.forEach((p) => p.dispose());
  return geometry;
}
