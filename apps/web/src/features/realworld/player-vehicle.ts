import { fleet, type FleetClass } from "./population";

export type PlayerClass = FleetClass | "box-truck";
type Calibration = [
  label: string,
  wheelbase: number,
  power: number,
  brakes: number,
  lock: number,
  topSpeed: number,
  speeds: number,
];
/** Engineering approximations in metres, seconds and radians. These are simulated classes. */
const calibration: Record<PlayerClass, Calibration> = {
  sedan: ["Passenger sedan", 2.71, 3.35, 7.8, 0.56, 39, 6],
  hatchback: ["Compact hatchback", 2.49, 3.1, 7.7, 0.59, 36, 5],
  suv: ["SUV", 2.86, 2.8, 7.2, 0.55, 36, 7],
  pickup: ["Crew-cab pickup", 3.5, 2.65, 7, 0.56, 34, 6],
  sports: ["Sports coupe", 2.68, 4.75, 8.4, 0.51, 48, 6],
  electric: ["Electric grand tourer", 2.81, 4.6, 8, 0.52, 43, 1],
  taxi: ["City taxi", 2.78, 3.03, 7.6, 0.58, 36, 6],
  van: ["High-roof delivery van", 3.65, 2.18, 6.8, 0.6, 30, 6],
  "box-truck": ["Rigid box truck", 4.36, 1.55, 5.85, 0.57, 26, 6],
  truck: ["Tow truck", 4.55, 1.64, 5.9, 0.59, 25, 6],
  service: ["Refuse truck", 3.54, 1.37, 5.6, 0.59, 23, 6],
  semi: ["Tractor and semitrailer", 4.51, 1.15, 5.1, 0.6, 26, 10],
  bus: ["City bus", 5.75, 1.47, 5.6, 0.63, 23, 6],
  motorcycle: ["Cruiser motorcycle", 1.58, 4.3, 7.4, 0.53, 43, 6],
};
export type PlayerChoice = "car" | "truck";

export const playerVehicles = [
  { id: "car" as const, label: "Car" },
  { id: "truck" as const, label: "Truck" },
] as const;

const playerClassByChoice: Record<PlayerChoice, PlayerClass> = {
  car: "sedan",
  truck: "semi",
};

export function isPlayerChoice(value: string): value is PlayerChoice {
  return value === "car" || value === "truck";
}

export function playerChoiceClass(choice: PlayerChoice): PlayerClass {
  return playerClassByChoice[choice];
}
function calibrate(id: PlayerClass) {
  const [length, width, height] =
    id === "box-truck" ? [8.0, 2.45, 3.52] : fleet[id];
  const [, wheelbase, power, brakes, lock, topSpeed, speeds] = calibration[id];
  // Tevy source front 10.131, tractor rear 1.200, kingpin 2.550, bogie centre -7.160, tail -9.891.
  const semiScale = length / 20.022;
  const bodyLength = id === "semi" ? 8.931 * semiScale : length;
  const trailer =
    id === "semi"
      ? {
          hitchBack: 3.1155 * semiScale,
          axle: 9.71 * semiScale,
          nose: 1.24 * semiScale,
          tail: 12.441 * semiScale,
        }
      : null;
  return {
    id,
    length,
    width,
    height,
    wheelbase,
    power,
    brakes,
    lock,
    topSpeed,
    speeds,
    bodyLength,
    trailer,
    track: width * (id === "motorcycle" ? 0.11 : 0.82),
  };
}
export type PlayerProfile = ReturnType<typeof calibrate>;
const profiles = new Map(
  (Object.keys(calibration) as PlayerClass[]).map((id) => [id, calibrate(id)]),
);
export const playerProfile = (id: PlayerClass) => profiles.get(id)!;
export const sedan = playerProfile("sedan");
export const loadedSemitrailer = {
  ...playerProfile(playerChoiceClass("truck")),
  grossTonnes: 36.287,
  axleTonnes: 9.07,
  axles: 5,
};

export function gearNumber(p: PlayerProfile, v: number) {
  return Math.min(
    p.speeds,
    1 + Math.floor(Math.abs(v) / (p.topSpeed / p.speeds)),
  );
}
export function gearLabel(p: PlayerProfile, v: number) {
  return v < -0.05
    ? "R"
    : Math.abs(v) <= 0.05
      ? "N"
      : p.speeds === 1
        ? "D"
        : "D" + gearNumber(p, v);
}


// Keep the outer sidewalls readable under broad fenders on the passenger assets.
export function passengerWheelOffset(model: string, hub: number, center: number) {
  return /^(sedan|suv|hatchback|sports|electric|taxi|pickup)$/.test(model)
    ? Math.sign(hub - center) * 0.09
    : 0;
}
