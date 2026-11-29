import * as THREE from "three";

function roundedProfile(radius: number, length: number) {
  const points: THREE.Vector2[] = [];
  for (const side of [-1, 1])
    for (let i = 0; i <= 4; i++) {
      const a = side < 0 ? ((i - 4) * Math.PI) / 8 : (i * Math.PI) / 8;
      points.push(
        new THREE.Vector2(
          Math.cos(a) * radius,
          (side * length) / 2 + Math.sin(a) * radius,
        ),
      );
    }
  return points;
}

/** Original streetwear character, in metres, facing local -Z. */
export function createPedestrian() {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const surface = (color: string) =>
    new THREE.MeshStandardMaterial({ color, roughness: 0.87 });
  const jacket = surface("#586e80"),
    jeans = surface("#344450"),
    boot = surface("#292c2d");
  const sole = surface("#b0ada0"),
    skin = surface("#ba8867"),
    hair = surface("#312822");
  const bag = surface("#8e6d4b"),
    trim = surface("#514532");
  function mesh(
    parent: THREE.Group,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
  ) {
    const piece = new THREE.Mesh(geometry, material);
    piece.position.set(x, y, z);
    parent.add(piece);
    return piece;
  }
  const segment = (
    parent: THREE.Group,
    material: THREE.Material,
    width: number,
    length: number,
    x = 0,
    y = 0,
    z = 0,
  ) =>
    mesh(
      parent,
      new THREE.LatheGeometry(roundedProfile(width, length), 9),
      material,
      x,
      y,
      z,
    );
  const torso = segment(body, jacket, 0.168, 0.41, 0, 1.16, 0);
  torso.scale.set(1.13, 0.79, 0.66);
  const hips = segment(body, jeans, 0.128, 0.12, 0, 0.87, 0);
  hips.scale.set(1.06, 0.64, 0.76);
  segment(body, skin, 0.066, 0.048, 0, 1.47, 0);
  const head = segment(body, skin, 0.105, 0.072, 0, 1.605, -0.012);
  head.scale.set(0.89, 1, 0.9);
  const cap = segment(body, hair, 0.104, 0.043, 0, 1.665, 0.007);
  cap.scale.set(0.94, 0.81, 0.92);
  mesh(body, new THREE.SphereGeometry(0.022, 8, 5), skin, 0, 1.599, -0.112);
  const pack = segment(body, bag, 0.145, 0.18, 0, 1.19, 0.143);
  pack.scale.set(0.92, 0.94, 0.5);
  mesh(body, new THREE.BoxGeometry(0.19, 0.035, 0.026), trim, 0, 1.205, 0.218);
  const arms: THREE.Group[] = [],
    elbows: THREE.Group[] = [],
    legs: THREE.Group[] = [],
    knees: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const shoulder = new THREE.Group(),
      elbow = new THREE.Group();
    shoulder.position.set(side * 0.21, 1.35, 0);
    shoulder.rotation.z = side * 0.07;
    elbow.position.y = -0.245;
    body.add(shoulder);
    shoulder.add(elbow);
    segment(shoulder, jacket, 0.063, 0.138, 0, -0.12, 0);
    segment(elbow, jacket, 0.05, 0.145, 0, -0.103, 0);
    segment(elbow, skin, 0.041, 0.055, 0, -0.233, 0);
    mesh(
      body,
      new THREE.BoxGeometry(0.034, 0.3, 0.025),
      trim,
      side * 0.115,
      1.225,
      -0.1,
    );
    const hip = new THREE.Group(),
      knee = new THREE.Group();
    hip.position.set(side * 0.097, 0.845, 0);
    knee.position.y = -0.397;
    body.add(hip);
    hip.add(knee);
    segment(hip, jeans, 0.078, 0.23, 0, -0.189, 0);
    segment(knee, jeans, 0.059, 0.24, 0, -0.182, 0);
    mesh(
      knee,
      new THREE.BoxGeometry(0.133, 0.083, 0.232),
      boot,
      0,
      -0.388,
      -0.057,
    );
    mesh(
      knee,
      new THREE.BoxGeometry(0.137, 0.026, 0.235),
      sole,
      0,
      -0.431,
      -0.057,
    );
    arms.push(shoulder);
    elbows.push(elbow);
    legs.push(hip);
    knees.push(knee);
  }

  let phase = 0,
    pace = 0;
  const move = (
    distance: number,
    speed: number,
    dt: number,
    airborne: boolean,
  ) => {
    const blend = 1 - Math.exp(-Math.min(dt, 0.1) * 13);
    pace += (Math.min(1, speed / 1.4) - pace) * blend;
    const run = Math.max(0, Math.min(1, (speed - 2.4) / 3));
    phase += (distance * Math.PI * 2) / (1.48 + run * 0.95);
    body.position.y = (1 - Math.cos(phase * 2)) * 0.021 * pace;
    body.rotation.x = -0.12 * run * pace;
    for (let i = 0; i < 2; i++) {
      const swing = Math.sin(phase + i * Math.PI);
      legs[i].rotation.x = airborne
        ? -0.24
        : swing * (0.35 + run * 0.32) * pace;
      knees[i].rotation.x = airborne
        ? 0.65
        : Math.max(0, swing) * (0.56 + run * 0.45) * pace;
      arms[i].rotation.x = airborne
        ? -0.55
        : -swing * (0.29 + run * 0.32) * pace;
      elbows[i].rotation.x = -(airborne ? 0.55 : 0.12 + run * 0.66 * pace);
    }
  };
  return { root, move };
}
