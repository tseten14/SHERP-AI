/** A horizontal capsule in local metres. Deck is height above the sampled ground. */
export type MobileObstacle = {
  x: number;
  z: number;
  yaw: number;
  radius: number;
  halfSegment: number;
  deck: number;
};

export function bodyDistanceSq(x: number, z: number, body: MobileObstacle) {
  const sin = Math.sin(body.yaw),
    cos = Math.cos(body.yaw);
  const dx = x - body.x,
    dz = z - body.z;
  const along = Math.max(
    -body.halfSegment,
    Math.min(body.halfSegment, dx * sin - dz * cos),
  );
  return (dx - along * sin) ** 2 + (dz + along * cos) ** 2;
}

type MobileActor = {
  x: number;
  z: number;
  yaw: number;
  kind: "car" | "van" | "pedestrian";
  edge: { deck: number };
};
export function intersectsTraffic(
  actors: readonly MobileActor[],
  x: number,
  z: number,
  bottom: number,
  top: number,
  radius: number,
  ground: (x: number, z: number) => number,
) {
  for (const actor of actors) {
    if (
      Math.abs(actor.x - x) > 4 + radius ||
      Math.abs(actor.z - z) > 4 + radius
    )
      continue;
    const base = ground(actor.x, actor.z) + actor.edge.deck;
    const height =
      actor.kind === "car" ? 1.5 : actor.kind === "van" ? 2.15 : 1.83;
    if (bottom >= base + height || top <= base) continue;
    const person = actor.kind === "pedestrian";
    const distance = bodyDistanceSq(x, z, {
      ...actor,
      deck: actor.edge.deck,
      radius: person ? 0.3 : 0.92,
      halfSegment: person ? 0 : actor.kind === "van" ? 1.5 : 1.2,
    });
    if (distance < (radius + (person ? 0.3 : 0.92)) ** 2) return true;
  }
  return false;
}
