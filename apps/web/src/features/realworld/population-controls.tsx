import { peopleLimit, vehicleLimit, type Population } from "./population";

type Props = { value: Population; update: (value: Population) => void };

export function PopulationControls({ value, update }: Props) {
  const set = <K extends keyof Population>(key: K, next: Population[K]) =>
    update({ ...value, [key]: next });
  return (
    <details className="rw-population-settings">
      <summary>Population settings</summary>
      <div>
        {(
          [
            ["vehicles", "Moving vehicles"],
            ["pedestrians", "Pedestrians"],
            ["parking", "Parked vehicles"],
          ] as const
        ).map(([key, label]) => (
          <label key={key} className="rw-select-row">
            {label}
            <select
              value={value[key]}
              onChange={(e) => set(key, Number(e.target.value))}
            >
              <option value={0}>None</option>
              <option value={0.5}>Light</option>
              <option value={1}>Typical</option>
              <option value={2}>Busy</option>
            </select>
          </label>
        ))}
        {(
          [
            ["radius", "Activity radius", 100, 700, 20, " m"],
            ["maxVehicles", "Vehicle limit", 1, vehicleLimit, 1, ""],
            ["maxPeople", "Pedestrian limit", 1, peopleLimit, 1, ""],
          ] as const
        ).map(([key, label, min, max, step, unit]) => (
          <label className="rw-field" key={key}>
            <span className="rw-timeline-label">
              <span>{label}</span>
              <output>
                {value[key]}
                {unit}
              </output>
            </span>
            <input
              className="rw-timeline"
              aria-label={label}
              type="range"
              value={value[key]}
              min={min}
              max={max}
              step={step}
              onChange={(e) => set(key, e.target.valueAsNumber)}
            />
          </label>
        ))}
        <label className="rw-select-row">
          Activity profile
          <select
            value={value.day}
            onChange={(e) => set("day", e.target.value as Population["day"])}
          >
            <option value="weekday">Weekday</option>
            <option value="weekend">Weekend</option>
          </select>
        </label>
        <label className="rw-select-row">
          Actor detail
          <select
            value={value.animation}
            onChange={(e) =>
              set("animation", e.target.value as Population["animation"])
            }
          >
            <option value="adaptive">Adaptive</option>
            <option value="full">High</option>
            <option value="economy">Economy</option>
          </select>
        </label>
      </div>
    </details>
  );
}
