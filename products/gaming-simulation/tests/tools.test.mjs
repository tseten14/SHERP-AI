import test from "node:test";
import assert from "node:assert/strict";
import Noise from "fastnoise-lite";
import { MeshoptSimplifier, MeshoptEncoder } from "meshoptimizer";
import { PlaneGeometry } from "three";
import { init, Crowd } from "recast-navigation";
import { generateSoloNavMesh } from "recast-navigation/generators";
import initJolt from "jolt-physics";

test("seeded terrain samples repeat", () => {
  const samples = (seed) => {
    const noise = new Noise(seed);
    return Array.from({ length: 1024 }, (_, i) =>
      noise.GetNoise(i % 32, i >> 5),
    );
  };
  assert.deepEqual(samples(41), samples(41));
  assert.notDeepEqual(samples(41), samples(42));
});

test("simplifies and reorders a ground mesh", async () => {
  await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);
  const plane = new PlaneGeometry(24, 24, 16, 16);
  const indices = Uint32Array.from(plane.index.array);
  const [lod] = MeshoptSimplifier.simplify(
    indices,
    plane.attributes.position.array,
    3,
    384,
    0.05,
  );
  assert.ok(lod.length > 0 && lod.length <= 384);
  const [, vertices] = MeshoptEncoder.reorderMesh(lod, true, true);
  assert.ok(vertices > 2 && vertices < plane.attributes.position.count);
});

test("bakes a walkable block and advances a pedestrian", async () => {
  await init();
  const plane = new PlaneGeometry(32, 32).rotateX(-Math.PI / 2);
  const { success, navMesh } = generateSoloNavMesh(
    plane.attributes.position.array,
    plane.index.array,
    {},
  );
  assert.ok(success);
  const crowd = new Crowd(navMesh, { maxAgents: 2, maxAgentRadius: 0.5 });
  try {
    const agent = crowd.addAgent(
      { x: 0, y: 0, z: 0 },
      { radius: 0.4, height: 1.7, maxSpeed: 3, maxAcceleration: 5 },
    );
    agent.requestMoveTarget({ x: 5, y: 0, z: 0 });
    for (let i = 0; i < 240; i++) crowd.update(1 / 60);
    assert.ok(Math.abs(agent.position().x - 5) < 0.5);
  } finally {
    crowd.destroy();
    navMesh.destroy();
  }
});

test("loads Jolt WASM and constructs wheeled vehicle settings", async () => {
  const Jolt = await initJolt();
  const settings = new Jolt.WheeledVehicleControllerSettings();
  const wheel = new Jolt.WheelSettingsWV();
  wheel.mRadius = 0.35;
  assert.ok(Math.abs(wheel.mRadius - 0.35) < 0.001);
  Jolt.destroy(wheel);
  Jolt.destroy(settings);
});

test("Jolt chassis falls under gravity and settles on the road collider", async () => {
  const J = await initJolt();
  const settings = new J.JoltSettings();
  const pairs = new J.ObjectLayerPairFilterTable(2);
  pairs.EnableCollision(0, 1);
  const layers = new J.BroadPhaseLayerInterfaceTable(2, 2);
  for (const index of [0, 1]) {
    const layer = new J.BroadPhaseLayer(index);
    layers.MapObjectToBroadPhaseLayer(index, layer);
    J.destroy(layer);
  }
  settings.mObjectLayerPairFilter = pairs;
  settings.mBroadPhaseLayerInterface = layers;
  settings.mObjectVsBroadPhaseLayerFilter =
    new J.ObjectVsBroadPhaseLayerFilterTable(layers, 2, pairs, 2);
  const world = new J.JoltInterface(settings);
  J.destroy(settings);
  const bodies = world.GetPhysicsSystem().GetBodyInterface();
  const addBox = (dimensions, y, dynamic) => {
    const half = new J.Vec3(...dimensions);
    const shape = new J.BoxShape(half);
    const pos = new J.RVec3(0, y, 0);
    const rot = J.Quat.prototype.sIdentity();
    const spec = new J.BodyCreationSettings(
      shape,
      pos,
      rot,
      dynamic ? J.EMotionType_Dynamic : J.EMotionType_Static,
      Number(dynamic),
    );
    const id = bodies.CreateBody(spec).GetID();
    bodies.AddBody(
      id,
      dynamic ? J.EActivation_Activate : J.EActivation_DontActivate,
    );
    for (const value of [half, pos, rot, spec]) J.destroy(value);
    return id;
  };
  const road = addBox([10, 0.5, 10], -0.5, false);
  const chassis = addBox([0.9, 0.4, 2], 3, true);
  try {
    world.Step(1 / 60, 1);
    assert.ok(bodies.GetPosition(chassis).GetY() < 3);
    for (let i = 0; i < 180; i++) world.Step(1 / 60, 1);
    assert.ok(Math.abs(bodies.GetPosition(chassis).GetY() - 0.4) < 0.05);
  } finally {
    for (const id of [chassis, road]) {
      bodies.RemoveBody(id);
      bodies.DestroyBody(id);
    }
    J.destroy(world);
  }
});
