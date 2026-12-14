import { expect, test } from "@playwright/test";
import { Mesh, MeshStandardMaterial, Scene, Vector3 } from "three";
import { coachwork, roadWheel } from "../../src/features/realworld/actor-meshes";
import {
  CameraTrunks,
  constrainBoom,
  FollowCamera,
  MouseLook,
} from "../../src/features/realworld/follow-camera";
import { TrafficNetwork } from "../../src/features/realworld/traffic-network";
import { VehiclePresentation } from "../../src/features/realworld/vehicle-presentation";
import { createCarModel } from "../../src/components/navigation/vehicle/model";
import type { Road } from "../../src/features/realworld/geometry";

test("chase and cinematic cameras predict at speed and unwrap heading through north", () => {
  function profile(hz: number, cinematic: boolean) {
    const mount = new FollowCamera(),
      eye = new Vector3(),
      look = new Vector3();
    mount.configure(4, 18);
    mount.target(
      0,
      0,
      0,
      (179 * Math.PI) / 180,
      0,
      0,
      false,
      cinematic,
      eye,
      look,
    );
    const parked = eye.length();
    let fov = 0;
    for (let i = 0; i < hz * 2; i++)
      fov = mount.target(
        0,
        0,
        0,
        (-179 * Math.PI) / 180,
        18,
        1 / hz,
        true,
        cinematic,
        eye,
        look,
      );
    const extension = eye.length() - parked;
    expect(eye.z).toBeLessThan(0);
    expect(look.z).toBeGreaterThan(6);
    mount.configure(9, 26);
    mount.target(
      0,
      0,
      0,
      (-179 * Math.PI) / 180,
      18,
      1 / 60,
      true,
      cinematic,
      eye,
      look,
    );
    expect(eye.y).toBeGreaterThan(9);
    return { camera: [eye.x, eye.y, eye.z], extension, fov };
  }
  for (const cinematic of [false, true]) {
    const at24 = profile(24, cinematic);
    const at144 = profile(144, cinematic);
    expect(at24.extension).toBeCloseTo(cinematic ? 8.12 : 2.75, 2);
    expect(at24.fov).toBeCloseTo(cinematic ? 52.84 : 48.16, 2);
    at24.camera.forEach((value, index) => {
      expect(value).toBeCloseTo(at144.camera[index], 4);
    });
    expect(at24.extension).toBeCloseTo(at144.extension, 4);
    expect(at24.fov).toBeCloseTo(at144.fov, 4);
  }
});

test("mouse look follows a moving camera anchor and keeps the driver seat fixed", () => {
  const camera = new MouseLook();
  const anchor = new Vector3(0, 1.3, 0);
  const originalEye = new Vector3(0, 4, 12);
  const originalLook = new Vector3(0, 1.15, -3);
  const eye = originalEye.clone();
  const look = originalLook.clone();

  camera.drag(140, 40);
  expect(camera.apply(eye, look, anchor, false)).toBe(true);
  expect(eye.x).toBeLessThan(-5);
  expect(eye.y).toBeGreaterThan(originalEye.y);
  expect(eye.distanceTo(anchor)).toBeCloseTo(originalEye.distanceTo(anchor));
  const movement = new Vector3(30, 2, -40);
  const movedEye = originalEye.clone().add(movement);
  camera.apply(
    movedEye,
    originalLook.clone().add(movement),
    anchor.clone().add(movement),
    false,
  );
  expect(movedEye.distanceTo(eye.clone().add(movement))).toBeCloseTo(0);
  expect(anchor.toArray()).toEqual([0, 1.3, 0]);

  camera.reset();
  expect(
    camera.apply(originalEye.clone(), originalLook.clone(), anchor, false),
  ).toBe(false);
  const seat = new Vector3(0, 1.4, -1);
  const gaze = new Vector3(0, 1.4, -16);
  camera.drag(140, 40);
  camera.apply(seat, gaze, anchor, true);
  expect(seat.toArray()).toEqual([0, 1.4, -1]);
  expect(gaze.x).toBeGreaterThan(0);
  expect(gaze.y).toBeLessThan(seat.y);
  expect(gaze.distanceTo(seat)).toBeCloseTo(15);
});

test("the presented camera boom stays on the subject side of a thin wall and a ridge", () => {
  const anchor = new Vector3(0, 1.5, 0),
    eye = new Vector3(0, 4, 19);
  // Clearance predicate includes the camera probe radius on both sides.
  constrainBoom(anchor, eye, (_x, _y, z) => Math.abs(z - 3.73) > 0.22);
  expect(eye.z).toBeGreaterThan(3.4);
  expect(eye.z).toBeLessThan(3.51);
  eye.set(10, 1.5, 0);
  constrainBoom(
    anchor,
    eye,
    (x, y) => y > 0.3 + Math.max(0, 2 - Math.abs(5 - x)),
  );
  expect(eye.x).toBeCloseTo(4.2, 1);
});

test("a streamed origin preserves matching actors, physical poses, mileage and signal time", () => {
  const make = (dx: number, altitude = 0) => {
    const roads: Road[] = [
      {
        drive: true,
        oneway: 1,
        lanes: 2,
        width: 7,
        layer: altitude,
        points: [
          [dx, 0],
          [dx + 75, 0],
          [dx + 150, 0],
        ],
      },
      {
        drive: false,
        kind: "footway",
        points: [
          [dx, 8],
          [dx + 75, 8],
          [dx + 150, 8],
        ],
      },
    ];
    const world = new TrafficNetwork(roads, []);
    world.setDensity(2);
    return world;
  };
  const from = make(0),
    to = make(-40);
  for (let i = 0; i < 130; i++) from.step(1 / 60);
  to.continueFrom(from, (x, z) => [x - 40, z]);
  expect(to.seconds).toBeCloseTo(from.seconds, 8);
  expect(to.actors.length).toBe(from.actors.length);
  for (const prior of from.actors) {
    const next = to.actors.find((a) => a.id === prior.id)!;
    expect(next.x).toBeCloseTo(prior.x - 40, 6);
    expect(next.z).toBeCloseTo(prior.z, 6);
    expect(next.yaw).toBe(prior.yaw);
    expect(next.distance).toBe(prior.distance);
  }
  const overpass = make(-40, 1);
  overpass.continueFrom(from, (x, z) => [x - 40, z]);
  expect(
    overpass.actors.filter((a) => a.edge.drive).map((a) => a.id),
  ).not.toContain(from.actors[0].id);
});

test("vehicle load transfer moves only the sprung body, with brake, signal and night illumination", () => {
  const model = createCarModel(true),
    scene = new Scene();
  scene.add(model);
  const rig = new VehiclePresentation(model, scene);
  const wheel = model.getObjectByName("steer_front_r")!;
  const at = wheel.position.clone();
  const lamps = new Map<string, MeshStandardMaterial>();
  model.traverse((o) => {
    if (o instanceof Mesh && o.material instanceof MeshStandardMaterial)
      lamps.set(o.material.name, o.material);
  });
  rig.night = 1;
  rig.update(true, 2, 0, 4, 0, 0, 1 / 30, 9, -4, 0.23, true, 1, 0);
  expect(wheel.position.toArray()).toEqual(at.toArray());
  expect(model.getObjectByName("chassis")!.rotation.x).toBeLessThan(0);
  expect(lamps.get("tail_light")!.emissiveIntensity).toBeGreaterThan(3);
  expect(lamps.get("indicator_right")!.emissiveIntensity).toBeGreaterThan(2);
  expect(scene.getObjectByProperty("type", "SpotLight")!.visible).toBe(true);
  rig.dispose();
  expect(scene.children).toEqual([model]);
});

test("instanced traffic geometry includes tapered body stations and individually colored alloy wheels", () => {
  const body = coachwork(false),
    wheel = roadWheel();
  body.computeBoundingBox();
  wheel.computeBoundingBox();
  expect(body.boundingBox!.getSize(new Vector3()).z).toBe(1);
  expect(body.index!.count).toBeGreaterThan(200);
  expect(wheel.getAttribute("color").count).toBe(
    wheel.getAttribute("position").count,
  );
  expect(wheel.boundingBox!.getSize(new Vector3()).y).toBeCloseTo(1, 5);
  body.dispose();
  wheel.dispose();
});

test("a camera beside a street tree clears its lower trunk and can fly above it", () => {
  const trees = new CameraTrunks([[0, 4, 8]], () => 0);
  const eye = new Vector3(0, 3, 8);
  trees.constrain(new Vector3(0, 1.5, 0), eye);
  expect(eye.z).toBeGreaterThan(3);
  expect(eye.z).toBeLessThan(3.3);
  eye.set(0, 11, 8);
  trees.constrain(new Vector3(0, 10, 0), eye);
  expect(eye.z).toBe(8);
});
