// Player-only adaptation. Cab, running gear, UVs and tyres come from the pinned Tevy tow truck.
// Dimensions are authored in the source GLB's metre coordinate system, with +Z forward.
import { BoxGeometry } from "three";

export function addBoxBody(doc, scene, buffer) {
  const groups = new Map();
  function finish(name, rgb, metalness, roughness) {
    const mat = doc
      .createMaterial(name)
      .setBaseColorFactor([...rgb, 1])
      .setMetallicFactor(metalness)
      .setRoughnessFactor(roughness);
    const group = { mat, positions: [], normals: [], indices: [] };
    groups.set(name, group);
    return group;
  }
  const panel = finish("cargo enamel", [0.7, 0.75, 0.74], 0.12, 0.53),
    metal = finish("brushed aluminium", [0.55, 0.56, 0.54], 0.75, 0.38);
  const rubber = finish("door recess", [0.036, 0.042, 0.042], 0.05, 0.84),
    latch = finish("steel fittings", [0.25, 0.27, 0.26], 0.76, 0.36);
  const red = finish("rear reflectors", [0.62, 0.022, 0.012], 0.12, 0.28);
  const box = (g, x, y, z, w, h, l) => {
    const geo = new BoxGeometry(w, h, l).translate(x, y, z),
      v = geo.getAttribute("position"),
      n = geo.getAttribute("normal"),
      base = g.positions.length / 3;
    g.positions.push(...v.array);
    g.normals.push(...n.array);
    for (const idx of geo.index.array) g.indices.push(base + idx);
    geo.dispose();
  };
  const front = 0.99,
    rear = -4.17,
    mid = (front + rear) / 2,
    length = front - rear,
    roof = 3.77,
    deck = 1.39,
    width = 2.52;
  box(panel, 0, (deck + roof) / 2, mid, width, roof - deck, length);
  for (const side of [-1, 1]) {
    const x = side * (width / 2 + 0.008);
    box(metal, x, roof - 0.045, mid, 0.036, 0.09, length + 0.045);
    box(metal, x, deck + 0.055, mid, 0.045, 0.11, length + 0.045);
    for (const z of [front, rear])
      box(metal, x, (deck + roof) / 2, z, 0.045, roof - deck, 0.076);
    for (let z = rear + 0.68; z < front - 0.2; z += 0.66)
      box(metal, x, (roof + deck) / 2, z, 0.014, roof - deck - 0.14, 0.018);
    const doorX = side * 0.625;
    box(rubber, doorX, 2.58, rear - 0.025, 1.24, 2.25, 0.045);
    box(panel, doorX, 2.58, rear - 0.053, 1.188, 2.19, 0.026);
    box(latch, doorX, 2.56, rear - 0.081, 0.025, 2.08, 0.029);
    box(latch, doorX - side * 0.095, 2.05, rear - 0.105, 0.218, 0.034, 0.033);
    for (const y of [1.84, 2.65, 3.39])
      box(metal, side * 1.12, y, rear - 0.078, 0.19, 0.046, 0.03);
    box(red, side * 1.07, 1.21, rear - 0.065, 0.22, 0.067, 0.046);
  }
  box(latch, 0, 1.21, rear - 0.035, width - 0.11, 0.29, 0.09);
  box(metal, 0, 0.72, rear - 0.035, width + 0.08, 0.16, 0.14);
  const mesh = doc.createMesh("enclosed cargo body");
  for (const g of groups.values()) {
    const a = (arr, type) =>
      doc.createAccessor().setBuffer(buffer).setType(type).setArray(arr);
    mesh.addPrimitive(
      doc
        .createPrimitive()
        .setMaterial(g.mat)
        .setAttribute("POSITION", a(new Float32Array(g.positions), "VEC3"))
        .setAttribute("NORMAL", a(new Float32Array(g.normals), "VEC3"))
        .setIndices(a(new Uint16Array(g.indices), "SCALAR")),
    );
  }
  scene.addChild(doc.createNode("cargo_body").setMesh(mesh));
}
