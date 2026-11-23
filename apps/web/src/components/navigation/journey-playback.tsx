import { sample, type Journey } from "./routes";

type Props = {
  route: Journey;
  progress: number;
  playing: boolean;
  seek: (fraction: number) => void;
  toggle: () => void;
  restart: () => void;
};
export function JourneyPlayback({
  route,
  progress,
  playing,
  seek,
  toggle,
  restart,
}: Props) {
  const position = sample(route, progress);
  const next = route.turns[position.next];
  const arrived = progress >= 1;
  const current =
    route.turns[
      position.next < 0
        ? route.turns.length - 1
        : Math.max(0, position.next - 1)
    ];
  const remaining = route.offsets.at(-1)! - position.d;
  return (
    <>
      <small>Simulated playback · Valhalla estimate</small>
      <h3>
        {arrived
          ? "Arrived at destination"
          : (next?.instruction ?? "Continue to destination")}
      </h3>
      <p>
        {current.street_names?.join(" / ") || "Unnamed road"}
        {next &&
          " · " +
            Math.round(route.offsets[next.begin_shape_index] - position.d) +
            " m to maneuver"}
      </p>
      <b>
        {(remaining / 1000).toFixed(2)} km remaining ·{" "}
        {Math.ceil(((1 - progress) * route.seconds) / 60)} min
      </b>
      <label>
        Route progress · {Math.round(progress * 100)}%
        <input
          type="range"
          min="0"
          max="1000"
          value={Math.round(progress * 1000)}
          onChange={(e) => seek(Number(e.target.value) / 1000)}
        />
      </label>
      <div>
        <button onClick={toggle}>
          {arrived ? "Replay" : playing ? "Pause" : "Resume"}
        </button>{" "}
        {!arrived && <button onClick={restart}>Restart</button>}
      </div>
    </>
  );
}
