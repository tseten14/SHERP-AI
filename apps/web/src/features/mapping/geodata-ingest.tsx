"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  geodata,
  mappingPost,
  type Ingestion,
  type Feature,
  type MapRow,
  type Quality,
  type Provenance,
} from "./data";
import styles from "./geodata-workspace.module.css";

import { QualityDetails } from "./geodata-records";
import { mapFeatures, MapView } from "./map-view";

export type Validation = {
  id: string;
  fingerprint: string;
  dataset_id: string;
  map_id: string | null;
  expected_version_id: string | null;
  status: string;
  quality: Quality;
  geometry_types: string[];
  source_crs: string | null;
  provenance: Provenance;
};
type Review = Validation & { preview: Feature[]; rows: number[] };

export function IngestForm({
  maps,
  refresh,
  completed,
}: {
  maps: MapRow[];
  refresh: () => void;
  completed: (result: Ingestion) => void;
}) {
  const [purpose, setPurpose] = useState("map");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [review, setReview] = useState<Review>();
  const reportTitle = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (review) reportTitle.current?.focus();
  }, [review]);
  const [estimate, setEstimate] = useState<number>();
  const [source, setSource] = useState("");
  async function confirmReview() {
    if (!review || pending || review.status !== "ready") return;
    setPending(true);
    setError("");
    try {
      const result = await mappingPost<Ingestion>(
        geodata + "/validations/" + review.id + "/confirm",
        { fingerprint: review.fingerprint },
        AbortSignal.timeout(40000),
      );
      completed(result);
      setReview(undefined);
    } catch (reason) {
      refresh();
      setError(
        (reason instanceof Error
          ? reason.message
          : "Confirmation interrupted.") +
          " Retry this confirmation to recover a saved result. If the map changed, edit and validate again.",
      );
    } finally {
      setPending(false);
    }
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (review || pending) return;
    const form = new FormData(event.currentTarget);
    const file = form.get("data");
    if (!(file instanceof File) || !file.size || file.size > 2_000_000) {
      setError("Choose a UTF-8 source file between 1 byte and 2 MB.");
      return;
    }
    const get = (name: string) =>
      String(form.get(name) ?? "").trim() || undefined;
    const coverage = get("coverage");
    if (
      coverage &&
      (coverage.split(",").length !== 4 ||
        coverage
          .split(",")
          .some((item) => !item.trim() || !Number.isFinite(Number(item))))
    ) {
      setError(
        "Coverage needs four comma-separated numbers in west, south, east, north order.",
      );
      return;
    }
    setError("");
    setPending(true);
    try {
      const current = maps.find((item) => item.map_id === get("map"));
      if (purpose === "update" && !current)
        throw new Error("Choose a published map from the list.");
      if (purpose === "map" && current)
        throw new Error("This map exists. Choose Update existing map.");
      const result = await mappingPost<Review>(
        geodata + "/validations",
        {
          dataset_id: get("dataset"),
          format: get("format"),
          attribution: get("attribution"),
          description: get("description"),
          source_date: get("date"),
          purpose: purpose === "update" ? "map" : purpose,
          content: new TextDecoder("utf-8", {
            fatal: true,
            ignoreBOM: true,
          }).decode(await file.arrayBuffer()),
          map_id: get("map"),
          source_crs: get("crs"),
          captured_at: get("captured"),
          expected_version_id: current?.version_id,
          repair_invalid: form.has("repair"),
          coverage: coverage?.split(",").map(Number),
          ...(purpose === "observation" && {
            quality: {
              registration_error_m:
                get("registration") === undefined
                  ? undefined
                  : Number(get("registration")),
              complete_feature_types: get("types")
                ?.split(",")
                .map((item) => item.trim())
                .filter(Boolean),
            },
          }),
          provenance: {
            source: get("source"),
            source_url: get("url"),
            license: get("license"),
            source_version: get("sourceVersion"),
          },
        },
        AbortSignal.timeout(40000),
      );
      setReview(result);
      refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Ingestion failed.");
    } finally {
      setPending(false);
    }
  }
  return (
    <form
      className={`mapping-form ${styles.ingestForm}`}
      onSubmit={submit}
      aria-busy={pending}
    >
      <fieldset className={styles.inputs} disabled={pending || !!review}>
        <fieldset className={styles.formGroup}>
          <legend>1 · Choose source</legend>
          <div className="mapping-fields">
            <label className={`mapping-wide ${styles.fileField}`}>
              Source file
              <input
                onChange={(event) => {
                  const file = event.target.files?.[0],
                    form = event.target.form;
                  if (!file || !form) return;
                  setEstimate(undefined);
                  if (file.size <= 2000000) {
                    const input = event.target;
                    void file
                      .text()
                      .then((text) => {
                        if (input.files?.[0] !== file) return;
                        if (/\.csv$/i.test(file.name))
                          setEstimate(
                            Math.max(0, text.trim().split(/\r?\n/).length - 1),
                          );
                        else {
                          const items = JSON.parse(text)?.features;
                          if (Array.isArray(items)) setEstimate(items.length);
                        }
                      })
                      .catch(() => {
                        /* The service reports malformed input during validation. */
                      });
                  }
                  setSource(
                    file.name + " · " + file.size.toLocaleString() + " bytes",
                  );
                  const dataset = form.elements.namedItem(
                    "dataset",
                  ) as HTMLInputElement;
                  if (!dataset.value)
                    dataset.value = file.name
                      .replace(/\.[^.]+$/, "")
                      .replace(/[^a-zA-Z0-9_.-]/g, "-")
                      .slice(0, 120);
                  (
                    form.elements.namedItem("format") as HTMLSelectElement
                  ).value = /\.csv$/i.test(file.name) ? "csv" : "geojson";
                }}
                required
                name="data"
                type="file"
                accept=".geojson,.json,.csv"
                aria-describedby="geodata-file-help"
              />
              <span className={styles.hint} id="geodata-file-help">
                {source && estimate !== undefined
                  ? source + " · about " + estimate + " records"
                  : source ||
                    "GeoJSON or spatial CSV · up to 2 MB · 2,000 records"}
              </span>
            </label>
            <label>
              Format
              <select name="format">
                <option value="geojson">GeoJSON</option>
                <option value="csv">Spatial CSV</option>
              </select>
            </label>
          </div>
        </fieldset>
        <fieldset className={styles.formGroup}>
          <legend>2 · Destination</legend>
          <div className="mapping-fields">
            <label>
              Dataset ID
              <input
                required
                name="dataset"
                placeholder="ann-arbor-roads"
                maxLength={120}
              />
            </label>
            <label>
              Purpose
              <select
                name="purpose"
                value={purpose}
                onChange={(event) => setPurpose(event.target.value)}
              >
                <option value="map">Create new map</option>
                <option value="update">Update existing map</option>
                <option value="observation">Observation</option>
              </select>
            </label>
            {purpose !== "observation" && (
              <>
                <label>
                  Map ID
                  <input
                    required
                    list={purpose === "update" ? "map-heads" : undefined}
                    name="map"
                    placeholder="ann-arbor"
                    maxLength={120}
                  />
                </label>
                <datalist id="map-heads">
                  {maps.map((item) => (
                    <option key={item.map_id} value={item.map_id} />
                  ))}
                </datalist>
                {purpose === "update" && (
                  <p className={styles.hint}>
                    Search by map ID. Publishing replaces the complete snapshot.
                  </p>
                )}
              </>
            )}
          </div>
        </fieldset>
        <fieldset className={styles.formGroup}>
          <legend>3 · Source metadata</legend>
          <div className="mapping-fields">
            {" "}
            <label>
              Source name
              <input
                required
                name="source"
                maxLength={200}
                placeholder="Data provider"
              />
            </label>
            <label>
              Attribution
              <input name="attribution" maxLength={500} />
            </label>
            <label>
              Source date
              <input name="date" maxLength={100} />
            </label>
            <label>
              Description
              <input name="description" maxLength={2000} />
            </label>
            <label>
              Capture time
              <input name="captured" placeholder="2025-06-01T12:00:00Z" />
            </label>
          </div>
        </fieldset>
        <details
          className={styles.advanced}
          onInvalid={(event) => {
            event.currentTarget.open = true;
          }}
        >
          <summary>Advanced options</summary>
          <div className="mapping-fields">
            <label>
              Source CRS
              <input name="crs" placeholder="OGC:CRS84" />
            </label>
            <label>
              License
              <input name="license" />
            </label>
            <label>
              Source URL
              <input name="url" type="url" />
            </label>
            <label>
              Source version
              <input name="sourceVersion" />
            </label>
            <label className="mapping-wide">
              Declared coverage
              <input name="coverage" placeholder="west, south, east, north" />
            </label>
            {purpose === "observation" && (
              <>
                <label>
                  Registration error (m)
                  <input name="registration" type="number" min="0" step="any" />
                </label>
                <label>
                  Fully surveyed types
                  <input name="types" placeholder="crosswalk, lane_boundary" />
                </label>
              </>
            )}
            <label className={`mapping-check mapping-wide ${styles.repair}`}>
              <input name="repair" type="checkbox" />
              Repair invalid polygon geometry
            </label>
          </div>
        </details>
      </fieldset>
      {review && (
        <section className={styles.review} aria-label="Validation report">
          <h4 ref={reportTitle} tabIndex={-1} role="status">
            {review.status === "ready"
              ? "Review before saving"
              : "Validation failed"}
          </h4>
          <p>
            {review.dataset_id} → {review.map_id || "Observation"}{" "}
            {review.expected_version_id &&
              " · replacing " + review.expected_version_id}
          </p>
          <p>
            {review.provenance.source} · {review.source_crs || "Unknown CRS"} ·{" "}
            {review.geometry_types.join(", ")}
          </p>
          <QualityDetails quality={review.quality} />
          {!!review.preview.length && (
            <>
              <p>
                Preview of {review.preview.length} of{" "}
                {review.quality.valid_count} valid features
              </p>
              <MapView
                label="Validation preview"
                layers={[
                  {
                    id: "original",
                    data: mapFeatures(review.preview),
                    visible: true,
                  },
                ]}
              />
              <details>
                <summary>Preview rows</summary>
                {review.preview.map((f, i) => (
                  <details key={f.id}>
                    <summary>
                      Row {review.rows[i]} · {f.id} · {f.geometry.type}
                    </summary>
                    <pre>{JSON.stringify(f.properties, null, 2)}</pre>
                  </details>
                ))}
              </details>
            </>
          )}
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              setReview(undefined);
              setError("");
              refresh();
            }}
          >
            Edit import
          </button>
        </section>
      )}
      {error && (
        <p role="alert" className="mapping-message">
          {error}
        </p>
      )}
      {pending && (
        <p role="status" className="mapping-message">
          {review
            ? "Saving reviewed data…"
            : "Running validation and normalization in PySpark…"}
        </p>
      )}
      {!review && (
        <p className={styles.hint}>
          Validation stores your source and shares the report with signed-in
          readers. You choose when to publish or save.
        </p>
      )}
      {!review ? (
        <button type="submit" className="mapping-primary" disabled={pending}>
          Validate dataset
        </button>
      ) : (
        review.status === "ready" && (
          <button
            type="button"
            onClick={confirmReview}
            disabled={pending}
            className="mapping-primary"
          >
            {review.map_id ? "Publish map version" : "Save observation"}
          </button>
        )
      )}
    </form>
  );
}
