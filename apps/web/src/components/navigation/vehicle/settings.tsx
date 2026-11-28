import { defaultTuning, driveRates, type VehicleTuning } from "./dynamics";

const paints = [
  { name: "Lake blue", color: "#3685d6" },
  { name: "Copper", color: "#d46d43" },
  { name: "Pearl", color: "#dddfdd" },
  { name: "Graphite", color: "#56616e" },
];

const adjustments = [
  {
    key: "acceleration",
    name: "Acceleration",
    unit: "m/s²",
    min: 1.5,
    max: 5,
    step: 0.1,
  },
  {
    key: "braking",
    name: "Brake strength",
    unit: "m/s²",
    min: 3.5,
    max: 9,
    step: 0.1,
  },
  {
    key: "steerRate",
    name: "Steering rate",
    unit: "rad/s",
    min: 0.8,
    max: 3.5,
    step: 0.05,
  },
  {
    key: "cameraLag",
    name: "Camera lag",
    unit: "ms",
    min: 120,
    max: 500,
    step: 10,
  },
] as const;

const storageKey = "ann-arbor-vehicle-v1";

export type VehicleSettings = {
  paint: string;
  tuning: VehicleTuning;
};

export function readVehicleSettings(): VehicleSettings {
  const tuning = { ...defaultTuning };
  try {
    const saved = JSON.parse(
      localStorage.getItem(storageKey) ?? "null",
    ) as VehicleSettings | null;
    for (const { key, min, max } of adjustments) {
      const value = saved?.tuning?.[key];
      if (typeof value === "number" && Number.isFinite(value))
        tuning[key] = Math.min(max, Math.max(min, value));
    }
    return {
      tuning,
      paint:
        paints.find((p) => p.color === saved?.paint)?.color ?? paints[0].color,
    };
  } catch {
    return { tuning, paint: paints[0].color };
  }
}

export function saveVehicleSettings(settings: VehicleSettings) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(settings));
  } catch {
    // Keep the current settings for this tab when storage is disabled.
  }
}

export function DriveRate({
  value,
  change,
}: {
  value: number;
  change: (rate: number) => void;
}) {
  return (
    <label>
      Simulation speed
      <select value={value} onChange={(e) => change(Number(e.target.value))}>
        {driveRates.map((rate) => (
          <option key={rate} value={rate}>
            {rate}×
          </option>
        ))}
      </select>
    </label>
  );
}

export function VehicleOptions({
  value,
  change,
}: {
  value: VehicleSettings;
  change: (settings: VehicleSettings) => void;
}) {
  return (
    <details>
      <summary>Vehicle settings</summary>
      <label>
        Car color
        <select
          value={value.paint}
          onChange={(e) => change({ ...value, paint: e.target.value })}
        >
          {paints.map(({ name, color }) => (
            <option key={color} value={color}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {adjustments.map(({ key, name, unit, min, max, step }) => (
        <label key={key}>
          {name}{" "}
          <small>
            {value.tuning[key]} {unit}
          </small>
          <input
            aria-label={name}
            type="range"
            min={min}
            max={max}
            step={step}
            value={value.tuning[key]}
            onChange={(e) =>
              change({
                ...value,
                tuning: { ...value.tuning, [key]: Number(e.target.value) },
              })
            }
          />
        </label>
      ))}
      <button onClick={() => change({ ...value, tuning: defaultTuning })}>
        Reset tuning
      </button>
    </details>
  );
}
