import * as THREE from "three";

export const wheelRadius = 0.365;
export const wheelbase = 2.74;
export const defaultPaint = "#3685d6";
export const egoAsset = "/map-models/ann-arbor-compact-v1.glb";

type Section = readonly (readonly [x: number, y: number, z: number])[];

function shell(sections: Section[]) {
  const width = sections[0].length;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(sections.flat(2), 3),
  );
  const indices: number[] = [];
  for (let row = 0; row < sections.length - 1; row++) {
    for (let face = 0; face < width; face++) {
      const a = row * width + face;
      const b = row * width + ((face + 1) % width);
      indices.push(a, b, a + width, b, b + width, a + width);
    }
  }
  // Flat end caps share the outer ring with the shell.
  for (let i = 1; i < width - 1; i++) {
    const rear = (sections.length - 1) * width;
    indices.push(0, i + 1, i, rear, rear + i, rear + i + 1);
  }
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function material(color: number | string, roughness: number, metalness = 0) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

function lamp(color: number, power: number) {
  return new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: power,
    roughness: 0.28,
  });
}

/** The model faces +Y in metres, with +Z up. Asset names bind its animation rig. */
export function createCarModel(detailed = false) {
  const root = new THREE.Group();
  root.name = "ann_arbor_compact";
  const chassis = new THREE.Group();
  chassis.name = "chassis";
  root.add(chassis);
  const paint = new THREE.MeshPhysicalMaterial({
    color: defaultPaint,
    emissive: defaultPaint,
    emissiveIntensity: 0.13,
    metalness: 0.2,
    roughness: 0.26,
    clearcoat: 0.9,
    clearcoatRoughness: 0.21,
  });
  paint.name = "body_paint";
  const trim = material(0x161e29, 0.35);
  const glass = material(0x253949, 0.18, 0.22);
  const roof = material(0x202934, 0.26, 0.17);
  const silver = material(0xb5c2ca, 0.29, 0.52);
  const rubber = material(0x15191e, 0.91);
  const white = lamp(0xdcf5ff, 1.15);
  const tail = lamp(0xee243e, 0.6);
  tail.name = "tail_light";
  const indicator = (which: string) => {
    const amber = lamp(0xeeb057, 0.03);
    amber.name = which;
    return amber;
  };
  const left = indicator("indicator_left");
  const right = indicator("indicator_right");

  function mesh(
    geometry: THREE.BufferGeometry,
    surface: THREE.Material | THREE.Material[],
    parent = chassis,
    x = 0,
    y = 0,
    z = 0,
  ) {
    const part = new THREE.Mesh(geometry, surface);
    part.position.set(x, y, z);
    parent.add(part);
    return part;
  }
  function bar(
    w: number,
    l: number,
    h: number,
    x: number,
    y: number,
    z: number,
    surface: THREE.Material,
  ) {
    return mesh(new THREE.BoxGeometry(w, l, h), surface, chassis, x, y, z);
  }

  const stations = [
    [-2.29, 0.77, 0.68],
    [-2.19, 0.86, 0.81],
    [-1.95, 0.92, 0.92],
    [-1.76, 0.95, 0.96],
    [-1.61, 0.96, 0.97],
    [-1.37, 0.965, 0.97],
    [-1.13, 0.95, 0.96],
    [-0.96, 0.92, 0.94],
    [-0.39, 0.91, 0.96],
    [0.48, 0.92, 1.0],
    [0.95, 0.95, 0.99],
    [1.13, 0.965, 0.98],
    [1.37, 0.97, 0.96],
    [1.61, 0.95, 0.91],
    [1.81, 0.9, 0.86],
    [2.15, 0.83, 0.76],
    [2.27, 0.75, 0.65],
  ];
  const body = stations.map(([y, w, top]) => {
    const fromAxle = Math.abs(Math.abs(y) - wheelbase / 2);
    const arch =
      fromAxle < 0.406
        ? Math.max(0.27, 0.36 + Math.sqrt(0.406 ** 2 - fromAxle ** 2))
        : 0.27;
    const shoulder = Math.max(top - 0.16, arch + 0.065);
    return [
      [-w * 0.7, y, 0.28],
      [-w * 0.92, y, arch],
      [-w, y, shoulder],
      [-w * 0.81, y, top - 0.02],
      [0, y, top],
      [w * 0.81, y, top - 0.02],
      [w, y, shoulder],
      [w * 0.92, y, arch],
      [w * 0.7, y, 0.28],
    ] as const;
  });
  mesh(shell(body), paint);

  const cabin = [
    [-1.88, 0.7, 0.62, 0.9, 0.99],
    [-1.45, 0.79, 0.6, 0.94, 1.38],
    [-0.95, 0.81, 0.63, 0.95, 1.53],
    [-0.16, 0.8, 0.64, 0.97, 1.555],
    [0.45, 0.8, 0.61, 0.98, 1.49],
    [1.1, 0.73, 0.62, 0.97, 1.045],
  ].map(
    ([y, w, r, base, top]) =>
      [
        [-w, y, base],
        [-r, y, top],
        [r, y, top],
        [w, y, base],
      ] as const,
  );
  if (detailed) {
    // The outer skin gives the windshield a continuous silhouette.
    mesh(shell(cabin), glass);
    const roofSkin = cabin.slice(1, 5).map((ring) => {
      const [x, y, z] = ring[1];
      return [
        [x + 0.035, y, z + 0.012],
        [-x - 0.035, y, z + 0.012],
        [-x - 0.035, y, z - 0.013],
        [x + 0.035, y, z - 0.013],
      ] as const;
    });
    mesh(shell(roofSkin), roof);
    // Low exterior mirrors and a narrow lower diffuser.
    for (const x of [-0.92, 0.92]) bar(0.18, 0.22, 0.09, x, 0.74, 1.04, trim);
  } else {
    mesh(shell(cabin), glass);
  }

  bar(1.46, 0.11, 0.12, 0, -2.24, 0.37, trim);
  bar(1.36, 0.09, 0.105, 0, 2.23, 0.39, trim);
  for (const sign of [-1, 1]) {
    const headlight = bar(0.49, 0.13, 0.078, sign * 0.54, 2.18, 0.706, white);
    headlight.rotation.z = -sign * 0.15;
    const rearLight = bar(0.49, 0.113, 0.095, sign * 0.54, -2.22, 0.758, tail);
    rearLight.rotation.z = sign * 0.115;
    const signal = sign < 0 ? left : right;
    bar(0.28, 0.095, 0.042, sign * 0.64, -2.24, 0.685, signal);
    bar(0.26, 0.105, 0.041, sign * 0.63, 2.18, 0.646, signal);
  }
  if (detailed) {
    bar(0.91, 0.075, 0.03, 0, -2.252, 0.763, tail);
    bar(0.47, 0.065, 0.11, 0, -2.284, 0.54, silver);
  }

  const radius = wheelRadius;
  const segments = detailed ? 22 : 12;
  const tire = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.274, -0.128),
      new THREE.Vector2(0.321, -0.13),
      new THREE.Vector2(0.348, -0.108),
      new THREE.Vector2(radius, -0.063),
      new THREE.Vector2(radius, 0.063),
      new THREE.Vector2(0.348, 0.108),
      new THREE.Vector2(0.321, 0.13),
      new THREE.Vector2(0.274, 0.128),
    ],
    segments,
  ).rotateZ(Math.PI / 2);
  const inset = new THREE.CylinderGeometry(
    0.269,
    0.269,
    0.23,
    segments,
  ).rotateZ(Math.PI / 2);
  const rim = new THREE.RingGeometry(0.219, 0.271, segments).rotateY(
    Math.PI / 2,
  );
  const hub = new THREE.CylinderGeometry(0.077, 0.077, 0.265, segments).rotateZ(
    Math.PI / 2,
  );
  const matte = material(0x31363d, 0.52, 0.2);
  const rimSurface = silver.clone();
  rimSurface.side = THREE.DoubleSide;
  const spokeGeometry = new THREE.BufferGeometry();
  const spokes: number[] = [];
  for (let i = 0; i < 5; i++) {
    const a = (i * 2 * Math.PI) / 5;
    const c = Math.cos(a),
      s = Math.sin(a);
    const v = [
      [0.04, -0.018],
      [0.239, -0.035],
      [0.235, 0.016],
      [0.06, 0.042],
    ];
    for (const p of [0, 1, 2, 0, 2, 3]) {
      const [r, t] = v[p];
      spokes.push(0, r * c - t * s, r * s + t * c);
    }
  }
  spokeGeometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(spokes, 3),
  );
  spokeGeometry.computeVertexNormals();
  for (const [side, x] of [
    ["l", -0.866],
    ["r", 0.866],
  ] as const) {
    for (const [axle, y] of [
      ["front", wheelbase / 2],
      ["rear", -wheelbase / 2],
    ] as const) {
      const steer = new THREE.Group();
      steer.name = `steer_${axle}_${side}`;
      steer.position.set(x, y, radius);
      root.add(steer);
      const spin = new THREE.Group();
      spin.name = `spin_${axle}_${side}`;
      steer.add(spin);
      mesh(tire, rubber, spin);
      mesh(inset, matte, spin);
      mesh(hub, silver, spin);
      if (detailed) {
        mesh(rim, rimSurface, spin, Math.sign(x) * 0.127);
        mesh(spokeGeometry, rimSurface, spin, Math.sign(x) * 0.135);
      }
    }
  }
  return root;
}
