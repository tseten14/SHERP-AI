import { sample, type Journey, type Coord } from "./routes";
export type Layers = { objects: boolean; points: boolean; coverage: boolean; boxes:boolean; labels:boolean };
export const initialLayers: Layers = {
  objects: true,
  points: true,
  coverage: true, boxes:false,labels:false,
};
const specs = [
  { name: "Lead vehicle", side: 0, ahead: 22, ratio: 0.96 },
  { name: "Pedestrian", side: 7, ahead: 38, ratio: 0.12 },
  { name: "Road cone", side: -3, ahead: 16, ratio: 0 },
];
export function actors(route: Journey, progress: number) {
  const ego = sample(route, progress),
    length = route.offsets.at(-1)!,
    speed = length / route.seconds;
  // Repeat the scenario in 100 m blocks; only show objects inside the sensor radius.
  return specs.flatMap((s) => {
    const block = Math.floor((ego.d * (1 - s.ratio) - s.ahead) / 100);
    return [block - 1, block, block + 1]
      .filter((n) => n >= 0)
      .flatMap((n) => {
        const d = n * 100 + s.ahead + ego.d * s.ratio;
        if (d < 0 || d > length) return [];
        const target = sample(route, d / length),
          a = (target.bearing * Math.PI) / 180;
        const lat = target.at[1] - (Math.sin(a) * s.side) / 111320;
        const lon =
          target.at[0] +
          (Math.cos(a) * s.side) / (111320 * Math.cos((lat * Math.PI) / 180));
        const east =
            (lon - ego.at[0]) * 111320 * Math.cos((lat * Math.PI) / 180),
          north = (lat - ego.at[1]) * 111320;
        const bearing = (Math.atan2(east, north) * 180) / Math.PI,
          range = Math.hypot(east, north);
        if (range > 32) return [];
        const angle = ((bearing - ego.bearing) * Math.PI) / 180;
        return [
          {
            name: s.name,
            at: [lon, lat] as Coord,
            range,
            bearing: (bearing + 360) % 360,
            speed: s.ratio * speed,
            x: range * Math.sin(angle),
            y: range * Math.cos(angle),
            angle: ((ego.bearing - target.bearing) * Math.PI) / 180,
          },
        ];
      });
  });
}
