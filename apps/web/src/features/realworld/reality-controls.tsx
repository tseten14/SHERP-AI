import { quality, realityProfile, type Quality } from "./render";
import type { Place } from "@/components/navigation/routes";

const landmarks: Place[] = [
  { name: "Central campus · Diag", at: [-83.73825, 42.27695] },
  { name: "Downtown · Main and Liberty", at: [-83.74852, 42.27952] },
  { name: "State Street shops", at: [-83.74096, 42.27564] },
  { name: "Church Street parking deck", at: [-83.734195, 42.275914] },
  { name: "Kelsey Museum", at: [-83.741394, 42.276744] },
  { name: "Burns Park neighborhood", at: [-83.72975, 42.26685] },
  { name: "Michigan Stadium", at: [-83.74869, 42.26581] },
  { name: "Huron River · Broadway Bridge", at: [-83.74462, 42.28944] },
  { name: "I-94 · State Street interchange", at: [-83.7393, 42.23825] },
  { name: "West Park", at: [-83.75717, 42.28305] },
  { name: "Fourth Avenue and Huron", at: [-83.7471, 42.28155] },
];

export function RealityControls({
  profile,
  choose,
  overlays,
  toggle,
  visit,
  surveyImage,
}: {
  profile: Quality;
  choose: (quality: Quality) => void;
  overlays: boolean;
  toggle: () => void;
  visit: (place: Place) => void;
  surveyImage: boolean;
}) {
  return (
    <div className="rw-render-controls">
      <label className="rw-select-row">
        Rendering profile
        <select
          aria-label="Rendering profile"
          value={profile}
          onChange={(e) => choose(e.target.value as Quality)}
        >
          {Object.keys(quality).map((id) => (
            <option key={id} value={id}>
              {id === "Low" ? "Performance" : id}
            </option>
          ))}
        </select>
      </label>
      {realityProfile(profile) && (
        <label className="rw-select-row">
          Ann Arbor scenes
          <select
            aria-label="Ann Arbor scenes"
            value=""
            onChange={(e) => {
              const p = landmarks.find((p) => p.name === e.target.value);
              if (p) visit(p);
            }}
          >
            <option value="">Jump to a location…</option>
            {landmarks.map((place) => (
              <option key={place.name}>{place.name}</option>
            ))}
          </select>
        </label>
      )}
      {realityProfile(profile) && (
        <small className="rw-surface-note">
          {surveyImage ? "2024 aerial imagery" : "Mapped surfaces"} ·
          Illustrative façades
        </small>
      )}
      <label className="rw-overlay-toggle">
        <input type="checkbox" checked={overlays} onChange={toggle} />
        Show viewport overlays
      </label>
    </div>
  );
}

export function CameraRigControls({
  height,
  angle,
  setHeight,
  setAngle,
}: {
  height: number;
  angle: number;
  setHeight: (v: number) => void;
  setAngle: (v: number) => void;
}) {
  return (
    <details className="rw-camera-adjust">
      <summary>Tracking camera</summary>
      <label>
        Camera height <output>{height.toFixed(1)} m</output>
        <input
          type="range"
          aria-label="Camera height"
          min={2}
          max={10}
          step={0.5}
          value={height}
          onChange={(e) => setHeight(e.target.valueAsNumber)}
        />
      </label>
      <label>
        Viewing angle <output>{angle}°</output>
        <input
          type="range"
          aria-label="Viewing angle"
          min={10}
          max={40}
          step={1}
          value={angle}
          onChange={(e) => setAngle(e.target.valueAsNumber)}
        />
      </label>
    </details>
  );
}
