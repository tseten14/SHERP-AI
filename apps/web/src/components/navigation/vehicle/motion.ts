export type VehicleMotion = {
  speed: number;
  acceleration: number;
  steering: number;
  travel: number;
  time: number;
  signal: number;
  braking: boolean;
};

export const parkedMotion: VehicleMotion = {
  speed: 0,
  acceleration: 0,
  steering: 0,
  travel: 0,
  time: 0,
  signal: 0,
  braking: false,
};
