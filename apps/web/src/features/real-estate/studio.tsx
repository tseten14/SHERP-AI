"use client";
import Image from "next/image";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  inputs,
  looks,
  models,
  motions,
  selectModel,
  needsDiffusion,
  type Job,
  type Model,
} from "./visualization";
import type { Media } from "./model";

const endpoint = "/api/real-estate/visualizations";
const address = (id: string) => endpoint + "?id=" + encodeURIComponent(id);
async function read<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, init);
  const data = await response.json();
  if (!response.ok) throw Error(data.error || "Local renderer unavailable.");
  return data;
}
const message = (error: unknown) =>
  error instanceof Error ? error.message : "Check the local renderer.";

export default function Studio({
  media,
  property,
}: {
  media: Media;
  property: string;
}) {
  const sources = inputs(media);
  const [attempt, retry] = useState(0);
  const [available, setAvailable] = useState<Model[] | null>(null);
  const [model, setModel] = useState("auto"),
    [look, setLook] = useState("original"),
    [photo, setPhoto] = useState(sources[0]?.url);
  const [job, setJob] = useState<Job | null>(null),
    [sending, setSending] = useState(false),
    [error, setError] = useState("");
  const [missing, setMissing] = useState("");
  const [compare, setCompare] = useState(false);
  const running = job?.state === "running";
  const active = selectModel(model, look, available ?? []);
  const id = job?.id;
  const preview = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (job?.state === "ready") {
      const panel = preview.current?.closest(".re-detail-content");
      if (panel) panel.scrollTop = 0;
    }
  }, [job?.state]);
  useEffect(() => {
    const controller = new AbortController();
    void read<{ models: Model[] }>(endpoint, { signal: controller.signal })
      .then((data) => setAvailable(data.models))
      .catch((err) => {
        if (!controller.signal.aborted) setError(message(err));
      });
    return () => controller.abort();
  }, [attempt]);
  useEffect(() => {
    if (!id || !running) return;
    const controller = new AbortController();
    async function poll() {
      try {
        const next = await read<Job>(address(id!), {
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setJob(next);
        if (next.state === "running") timer = setTimeout(poll, 1200);
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(message(err));
          setJob(null);
        }
      }
    }
    let timer = setTimeout(poll, 700);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [id, running]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    setSending(true);
    setError("");
    setJob(null);
    setCompare(false);
    try {
      setJob(
        await read<Job>(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...values,
            property,
            seconds: Number(values.seconds),
          }),
        }),
      );
    } catch (err) {
      setError(message(err));
    } finally {
      setSending(false);
    }
  }
  async function cancel() {
    if (!id) return;
    try {
      setJob(await read<Job>(address(id), { method: "DELETE" }));
    } catch (err) {
      setError(message(err));
    }
  }
  return (
    <div className="re-studio">
      <figure>
        {job?.state === "ready" && !compare ? (
          <video
            ref={preview}
            onError={() =>
              setError("Video unavailable. Generate the preview again.")
            }
            aria-label="AI-generated concept"
            controls
            playsInline
            src={address(job.id) + "&asset=video"}
          />
        ) : missing === photo ? (
          <p role="alert">Photograph unavailable. Choose another source.</p>
        ) : (
          <Image
            onError={() => setMissing(photo)}
            unoptimized
            width={512}
            height={320}
            src={photo}
            alt={
              sources.find((s) => s.url === photo)?.name ?? "Source photograph"
            }
          />
        )}
        <figcaption>
          {job?.state === "ready" && !compare
            ? "AI-generated concept · " +
              models[job.model] +
              (job.cached ? " · Cached" : "")
            : "Authorized photo · " + media.source.name}
        </figcaption>
      </figure>
      {job?.state === "ready" && (
        <div className="re-chip-row">
          <button type="button" onClick={() => setCompare(!compare)}>
            {compare ? "View concept" : "Compare original"}
          </button>
          <a download="AI-concept.mp4" href={address(job.id) + "&asset=video"}>
            Save video
          </a>
          {job.model === "depth" && (
            <details>
              <summary>Estimated depth</summary>
              <Image
                unoptimized
                width={512}
                height={320}
                src={address(job.id) + "&asset=depth"}
                alt="Estimated relative depth. Lighter areas are closer."
              />
              <p>
                Light areas are closer. Depth is relative and cannot provide
                measurements.
              </p>
              <a
                download="estimated-relative-depth.ply"
                href={address(job.id) + "&asset=cloud"}
              >
                Save estimated point cloud
              </a>
            </details>
          )}
        </div>
      )}
      <form
        onSubmit={submit}
        onChange={() => {
          if (!running) {
            setJob(null);
            setError("");
          }
        }}
      >
        <fieldset disabled={running || sending}>
          <label>
            Source photograph
            <select
              name="photo"
              value={photo}
              onChange={(e) => setPhoto(e.target.value)}
            >
              {sources.map((s, i) => (
                <option value={s.url} key={i}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Local model
            <select
              name="model"
              value={model}
              onChange={(e) => setModel(e.target.value)}
            >
              <option value="auto">
                Auto{model === "auto" && active ? " · " + models[active] : ""}
              </option>
              {available?.map((m) => (
                <option key={m} value={m}>
                  {models[m]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Camera
            <select name="motion">
              {Object.entries(motions).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            Concept
            <select
              name="look"
              value={look}
              onChange={(e) => setLook(e.target.value)}
            >
              {Object.entries(looks).map(([k, v]) => (
                <option
                  key={k}
                  value={k}
                  disabled={
                    needsDiffusion(k) && !available?.some((m) => m !== "depth")
                  }
                >
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            Duration
            <select name="seconds">
              <option value="2">2 seconds</option>
              <option value="4">4 seconds</option>
            </select>
          </label>
          <label>
            Framing
            <select name="aspect">
              <option value="wide">Landscape</option>
              <option value="tall">Portrait</option>
            </select>
          </label>
          <label>
            Quality
            <select name="quality">
              <option value="preview">Preview</option>
              <option value="fine">Fine</option>
            </select>
          </label>
        </fieldset>
        {available === null && !error && (
          <p role="status">Checking local models…</p>
        )}
        {available?.length === 0 ? (
          <p>
            Local rendering is offline. This installation needs a configured
            Python worker and model weights.
          </p>
        ) : active ? (
          <p>
            {active === "depth"
              ? "Estimated depth drives parallax. Lighting changes are color adjustments."
              : "Generative video can change walls, windows and room layouts."}{" "}
            Concepts do not establish property conditions.
          </p>
        ) : (
          available && <p>Choose Auto or a video model for this concept.</p>
        )}
        {running ? (
          <div role="status">
            <progress value={job.progress} max={100} /> {job.progress}%{" "}
            <button type="button" onClick={cancel}>
              Cancel
            </button>
          </div>
        ) : (
          <button
            type="submit"
            className="re-primary"
            disabled={!active || sending || missing === photo}
          >
            {sending ? "Starting…" : "Generate concept"}
          </button>
        )}
        {job?.state === "failed" && (
          <p role="alert">
            Generation failed. Check the local weights and try Preview quality.
          </p>
        )}
        {job?.state === "cancelled" && (
          <p role="status">Generation cancelled.</p>
        )}
        {error && (
          <p role="alert">
            {error}{" "}
            <button
              type="button"
              onClick={() => {
                setError("");
                retry(attempt + 1);
              }}
            >
              Reconnect
            </button>
          </p>
        )}
      </form>
    </div>
  );
}
