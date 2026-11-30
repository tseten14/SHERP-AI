export type StreetUse =
  "residential" | "commercial" | "campus" | "industrial" | "park";
type Point = { category: string; x: number; z: number };
const cell = (x: number, z: number) =>
  Math.floor(x / 75) + "/" + Math.floor(z / 75);

/** A coarse proximity index for synthetic activity profiles, using only mapped destinations. */
export function streetActivity(objects: Point[]) {
  const cells = new Map<string, Map<StreetUse, number>>();
  for (const p of objects) {
    const k = p.category.toLowerCase();
    const use: StreetUse | undefined =
      /college|university|school|academic|library|dormitory/.test(k)
        ? "campus"
        : /industrial|warehouse|manufactur|factory/.test(k)
          ? "industrial"
          : /retail|commercial|shop|restaurant|cafe|office|supermarket|hotel|bank/.test(
                k,
              )
            ? "commercial"
            : /park$|playground|garden|recreation_ground/.test(k)
              ? "park"
              : /residential|apartments|house$|detached/.test(k)
                ? "residential"
                : undefined;
    if (!use) continue;
    const id = cell(p.x, p.z),
      counts = cells.get(id) ?? new Map<StreetUse, number>();
    counts.set(use, (counts.get(use) ?? 0) + 1);
    cells.set(id, counts);
  }
  return (x: number, z: number): StreetUse | undefined => {
    const counts = new Map<StreetUse, number>();
    for (const dx of [-75, 0, 75])
      for (const dz of [-75, 0, 75]) {
        const data = cells.get(cell(x + dx, z + dz));
        if (!data) continue;
        for (const [k, count] of data)
          counts.set(
            k,
            (counts.get(k) ?? 0) +
              Math.min(12, count) * (dx === 0 && dz === 0 ? 1 : 0.25),
          );
      }
    let best: StreetUse | undefined,
      score = 0;
    for (const [k, value] of counts)
      if (value > score) {
        best = k;
        score = value;
      }
    return best;
  };
}
