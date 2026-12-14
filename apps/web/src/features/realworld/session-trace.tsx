import { useCallback, useEffect, useRef, useState } from "react";
import type { Snapshot } from "./explorer";
import type { Coord, Mode } from "./geo";
export type TraceSample = {
  at: Coord;
  seconds: number;
  agl: number;
  kmh: number;
  heading: number;
};
export function useSessionTrace() {
  const recording = useRef<{
    start: number | null;
    samples: TraceSample[];
  } | null>(null);
  const [track, setTrack] = useState<TraceSample[]>([]);
  const [capturing, setCapturing] = useState(false);
  const [index, setIndex] = useState(0);
  const [replay, setReplay] = useState(false);
  const [traceMode, setTraceMode] = useState<Mode>("Overview");
  const finish = useCallback(() => {
    if (!recording.current) return;
    setTrack(recording.current.samples);
    recording.current = null;
    setCapturing(false);
    setIndex(0);
  }, []);
  const capture = useCallback(
    (snapshot: Snapshot) => {
      const run = recording.current;
      if (!run) return;
      // HUD refreshes continue while paused. Only record new simulation ticks.
      run.start ??= snapshot.simulationSeconds;
      const seconds = snapshot.simulationSeconds - run.start;
      if (seconds <= (run.samples.at(-1)?.seconds ?? -1)) return;
      run.samples.push({
        at: snapshot.at,
        seconds,
        agl: snapshot.agl,
        kmh: snapshot.kmh,
        heading: snapshot.heading,
      });
      if (run.samples.length >= 3600) finish();
    },
    [finish],
  );
  function begin(mode: Mode) {
    recording.current = { start: null, samples: [] };
    setCapturing(true);
    setTrack([]);
    setIndex(0);
    setReplay(false);
    setTraceMode(mode);
  }
  useEffect(() => {
    if (!replay || index >= track.length - 1) return;
    const timer = setTimeout(
      () => {
        setIndex(index + 1);
        if (index + 1 === track.length - 1) setReplay(false);
      },
      Math.max(1, (track[index + 1].seconds - track[index].seconds) * 1000),
    );
    return () => clearTimeout(timer);
  }, [replay, index, track]);
  function download() {
    const url = URL.createObjectURL(
      new Blob(
        [
          JSON.stringify({
            type: "FeatureCollection",
            features: track.map((s) => ({
              type: "Feature",
              geometry: { type: "Point", coordinates: s.at },
              properties: {
                source: "SherpAI simulation",
                mode: traceMode,
                time_s: s.seconds,
                speed_kmh: s.kmh,
                altitude_above_rendered_ground_m: s.agl,
                heading_deg: s.heading,
              },
            })),
          }),
        ],
        { type: "application/geo+json" },
      ),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "sherpai-simulated-track.geojson";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return {
    capture,
    begin,
    finish,
    capturing,
    track,
    index,
    setIndex,
    replay,
    setReplay,
    traceMode,
    download,
  };
}

export function SessionTrace({
  session,
  mode,
}: {
  session: ReturnType<typeof useSessionTrace>;
  mode: Mode;
}) {
  const { track, index } = session,
    sample = track[index];
  return (
    <details className="rw-card rw-settings">
      <summary>Session recorder</summary>
      <div>
        <p className="rw-hint">
          Record up to 3,600 positions for minimap replay or GeoJSON export.
          Timestamps follow simulation time and exclude pauses.
        </p>
        <button
          disabled={!session.capturing && mode === "Overview"}
          onClick={() =>
            session.capturing ? session.finish() : session.begin(mode)
          }
        >
          {session.capturing
            ? "Stop recording"
            : track.length
              ? "Record new track"
              : "Record track"}
        </button>
        {sample && (
          <>
            <div className="rw-timeline-label">
              <span>{session.traceMode} replay</span>
              <span>{sample.seconds.toFixed(1)} s</span>
            </div>
            <input
              className="rw-timeline"
              aria-label="Recorded sample"
              type="range"
              min={0}
              max={track.length - 1}
              value={index}
              onChange={(e) => {
                session.setReplay(false);
                session.setIndex(Number(e.target.value));
              }}
            />
            <div className="rw-playback">
              <button
                disabled={track.length < 2}
                onClick={() => {
                  if (index === track.length - 1) session.setIndex(0);
                  session.setReplay(!session.replay);
                }}
              >
                {session.replay ? "Pause replay" : "Replay on minimap"}
              </button>
              <button onClick={session.download}>Export GeoJSON</button>
            </div>
          </>
        )}
      </div>
    </details>
  );
}
