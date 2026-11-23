import { sense, sensorIndex } from "./city-sensor";
import type { SensorObject } from "./city-objects";
import type { Coord } from "./routes";
type Sample = {
  type: "sample";
  at: Coord;
  heading: number;
  speed: number;
  t: number;
  run: number;
  record: boolean;
};
type Index = { type: "index"; objects: SensorObject[] };
let index = sensorIndex([]);
self.onmessage = (message: MessageEvent<Sample | Index>) => {
  const d = message.data;
  if (d.type === "index") index = sensorIndex(d.objects);
  else
    self.postMessage({
      reading: sense(index, d.at, d.heading, d.speed),
      t: d.t,
      run: d.run,
      record: d.record,
    });
};
