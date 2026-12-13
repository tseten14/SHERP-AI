import { useEffect, useEffectEvent, useRef, useState } from "react";
import { sample, type Journey } from "./routes";

type Result = {
  status: string;
  imageId?: string;
  creator?: string;
  checks?: { id: string; subclass: string; result: string }[];
  imageUrl?: string;
  detections?: {
    box: [number, number, number, number];
    subclass: string;
    confidence: number;
    id: string;
    result: string;
  }[];
};

export function CVVerification({
  route,
  progress,
}: {
  route: Journey;
  progress: number;
}) {
  const [available, setAvailable] = useState(false),
    [active, setActive] = useState(false),
    [result, setResult] = useState<Result | null>(null),
    [running, setRunning] = useState(false);
  const cursor = useRef(0);
  useEffect(() => {
    const ctrl = new AbortController();
    fetch("/api/map/city/cv", { signal: ctrl.signal })
      .then((r) => r.json())
      .then((d) => setAvailable(d.enabled === true))
      .catch(() => {});
    return () => ctrl.abort();
  }, []);
  const atProgress = useEffectEvent(() => progress);
  useEffect(() => {
    if (!active || !available) return;
    const ctrl = new AbortController();
    const length = route.offsets.at(-1)!;
    let timeout: ReturnType<typeof setTimeout>;
    async function tick() {
      if (ctrl.signal.aborted) return;
      const carDistance = atProgress() * length;
      // Keep the photo beside the current car pose after a seek or a slow request.
      if (Math.abs(carDistance - cursor.current) > 25)
        cursor.current = Math.floor(carDistance / 10) * 10;
      if (cursor.current <= Math.min(carDistance, length)) {
        const pose = sample(route, cursor.current / length);
        setRunning(true);
        try {
          const response = await fetch("/api/map/city/cv", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ at: pose.at, heading: pose.bearing }),
            signal: ctrl.signal,
          });
          const data = await response.json();
          if (response.status === 429 && !ctrl.signal.aborted) {
            setResult({ status: data.error ?? "Imagery verification paused." });
            setRunning(false);
            const retry = Number(response.headers.get("Retry-After"));
            timeout = setTimeout(tick, (retry > 0 ? retry : 60) * 1000);
            return;
          }
          if (!ctrl.signal.aborted)
            setResult(
              response.ok
                ? data
                : { status: data.error ?? "Imagery verification failed." },
            );
        } catch {
          if (!ctrl.signal.aborted)
            setResult({ status: "Imagery verification failed." });
        }
        if (ctrl.signal.aborted) return;
        cursor.current += 10;
        setRunning(false);
      }
      timeout = setTimeout(tick, 650);
    }
    timeout = setTimeout(tick, 0);
    return () => {
      ctrl.abort();
      clearTimeout(timeout);
    };
  }, [active, available, route]);
  return (
    <details className="cv-details">
      <summary>Imagery verification</summary>
      <label className="inline-control">
        <input
          type="checkbox"
          checked={active}
          disabled={!available}
          onChange={(e) => {
            if (e.target.checked)
              cursor.current =
                Math.floor((progress * route.offsets.at(-1)!) / 10) * 10;
            setActive(e.target.checked);
            setRunning(false);
            setResult(null);
          }}
        />{" "}
        Verify with CV
      </label>
      {!available && (
        <small>
          Mapillary imagery, PostGIS and a configured CV detector are required.
        </small>
      )}
      {active && (
        <small role="status">
          {running
            ? "Checking the next route sample…"
            : (result?.status ?? "Waiting for an image sample.")}
        </small>
      )}
      {active && result?.imageUrl && (
        <div className="cv-image">
          {/* The provider serves the existing thumbnail at display resolution. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={result.imageUrl}
            alt="Mapillary street image used for CV verification"
          />
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {result.detections?.map((hit) => (
              <rect
                key={hit.id}
                x={hit.box[0] * 100}
                y={hit.box[1] * 100}
                width={(hit.box[2] - hit.box[0]) * 100}
                height={(hit.box[3] - hit.box[1]) * 100}
                fill="none"
                stroke="#d4f75f"
                vectorEffect="non-scaling-stroke"
                strokeWidth="2"
              />
            ))}
          </svg>
        </div>
      )}
      {active && result?.imageId && (
        <a
          href={"https://www.mapillary.com/app/?pKey=" + result.imageId}
          target="_blank"
          rel="noreferrer"
        >
          Mapillary image{result.creator ? " by " + result.creator : ""}
        </a>
      )}
      {active && result?.imageId && (
        <a
          href="https://creativecommons.org/licenses/by-sa/4.0/"
          target="_blank"
          rel="noreferrer"
        >
          CC BY-SA 4.0
        </a>
      )}
      {active &&
        result?.checks
          ?.filter((c) => c.result === "not_seen")
          .map((c) => (
            <small key={c.id}>
              {c.subclass.replaceAll("_", " ")} · Not seen in this image
            </small>
          ))}
      {active &&
        result?.detections?.map((hit) => (
          <small key={hit.id}>
            {hit.subclass.replaceAll("_", " ")} ·{" "}
            {Math.round(hit.confidence * 100)}% ·{" "}
            {hit.result === "needs_review"
              ? "Unverified · review queue"
              : hit.result === "image_only"
                ? "Detected in image · position unresolved"
                : "Seen in this image"}
          </small>
        ))}
    </details>
  );
}
