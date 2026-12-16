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

import { QualityDetails, sparkFailed } from "./geodata-records";
import {
  crossings,
  exampleRequest,
  exampleRowCount,
  exampleSource,
} from "./geodata-example";
import {
  downloadCleanCsv,
  downloadCsv,
  downloadFeatures,
  downloadJson,
} from "./download";
import type { SourcePreview } from "./geodata-preview";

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
export type Review = Validation & { preview: Feature[]; rows: number[] };
export type EtlStage = "input" | "processing" | "results";

export function IngestForm({
  input,
  maps,
  refresh,
  completed,
  stage,
  setStage,
  onSource,
  onReview,
  loading,
  pending,
  setPending,
}: {
  input?: SourcePreview;
  maps: MapRow[];
  refresh: () => void;
  completed: (result: Ingestion) => void;
  stage: EtlStage;
  setStage: (stage: EtlStage) => void;
  onSource: (source?: SourcePreview) => void;
  onReview: (review?: Review) => void;
  loading: boolean;
  pending: boolean;
  setPending: (pending: boolean) => void;
}) {
  const [purpose, setPurpose] = useState("map");
  const [example, setExample] = useState(false);
  const [error, setError] = useState("");
  const [review, setReview] = useState<Review>();
  const [saved, setSaved] = useState(false);
  const [exporting, setExporting] = useState(false);
  const reportTitle = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (review) reportTitle.current?.focus();
  }, [review]);
  const [estimate, setEstimate] = useState<number>();
  const [source, setSource] = useState("");
  const selected = useRef<{ name: string; text: string } | undefined>(
    undefined,
  );
  function updatePreview(form: HTMLFormElement) {
    const value = selected.current;
    if (!value) return onSource();
    const format = form.elements.namedItem("format") as HTMLSelectElement;
    const crs = form.elements.namedItem("crs") as HTMLInputElement;
    onSource({
      ...value,
      format: format.value,
      crs: crs.value,
    });
  }
  function edit() {
    setReview(undefined);
    setSaved(false);
    onReview();
    setError("");
    setStage("input");
  }
  async function exportReview(format: "csv" | "geojson") {
    if (!review || pending || review.status !== "ready") return;
    setPending(true);
    setExporting(true);
    setError("");
    try {
      // The review preview is capped. Export all rows from the same validation used to publish.
      const { features } = await mappingPost<{ features: Feature[] }>(
        geodata + "/validations/" + review.id + "/export",
        { fingerprint: review.fingerprint },
        AbortSignal.timeout(40000),
      );
      if (format === "csv" && input?.format === "csv")
        downloadCleanCsv(review.dataset_id, features, input.text);
      else downloadFeatures(review.dataset_id + "-clean.geojson", features);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Download failed. Try again.",
      );
    } finally {
      setExporting(false);
      setPending(false);
    }
  }
  // Confirm the exact validation the user reviewed. Retrying with its ID
  // and fingerprint lets the service recover a result after a lost response.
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
      setSaved(true);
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
    if (
      !example &&
      (!(file instanceof File) || !file.size || file.size > 2_000_000)
    ) {
      setError("Choose a UTF-8 source file between 1 byte and 2 MB.");
      return;
    }
    const get = (name: string) =>
      String(form.get(name) ?? "").trim() || undefined;
    const coverage = example ? undefined : get("coverage");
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
    setStage("processing");
    try {
      const current = maps.find((item) => item.map_id === get("map"));
      if (!example && purpose === "update" && !current)
        throw new Error("Choose a published map from the list.");
      if (!example && purpose === "map" && current)
        throw new Error("This map exists. Choose Update existing map.");
      const result = await mappingPost<Review>(
        geodata + "/validations",
        example
          ? exampleRequest
          : {
              dataset_id: get("dataset"),
              format: get("format"),
              attribution: get("attribution"),
              description: get("description"),
              source_date: get("date"),
              purpose: purpose === "update" ? "map" : purpose,
              content: new TextDecoder("utf-8", {
                fatal: true,
                ignoreBOM: true,
              }).decode(await (file as File).arrayBuffer()),
              map_id: get("map"),
              source_crs: get("crs"),
              captured_at: get("captured"),
              expected_version_id: current?.version_id,
              clean_csv: get("format") === "csv" && form.has("clean_csv"),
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
      onReview(result);
      if (sparkFailed(result.quality)) refresh();
    } catch (reason) {
      refresh();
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
      hidden={stage === "results"}
      onChange={(event) => {
        if (
          event.target instanceof HTMLElement &&
          (event.target.getAttribute("name") === "format" ||
            event.target.getAttribute("name") === "crs")
        )
          updatePreview(event.currentTarget);
      }}
    >
      {stage === "input" && !source && (
        <div className={styles.tryExample}>
          <strong>Ann Arbor bridge sample</strong>
          <p>
            {exampleRowCount} CSV rows for {crossings.length} crossings. We
            added duplicate rows, extra spaces and mixed-case feature types for
            practice.
          </p>
          <div className={styles.sampleActions}>
            <button
              type="button"
              disabled={pending || !!review}
              onClick={() => {
                setError("");
                setExample(!example);
                onSource(example ? undefined : exampleSource);
              }}
            >
              {example ? "Use my own file" : "Use bridge example"}
            </button>
            <button
              type="button"
              onClick={() =>
                downloadCsv(exampleSource.name, exampleSource.text)
              }
            >
              Download sample CSV
            </button>
          </div>
        </div>
      )}
      <fieldset
        className={styles.inputs}
        disabled={example || loading || pending || !!review}
        hidden={example || stage !== "input"}
      >
        <fieldset className={styles.formGroup}>
          <div className="mapping-fields">
            <label className={`mapping-wide ${styles.fileField}`}>
              Source file
              <input
                onChange={(event) => {
                  const file = event.target.files?.[0],
                    form = event.target.form;
                  if (!form) return;
                  selected.current = undefined;
                  onSource();
                  setEstimate(undefined);
                  setSource("");
                  setError("");
                  if (!file) return;
                  onSource({ name: file.name, text: "", format: "", crs: "" });
                  if (!file.size || file.size > 2_000_000)
                    setError(
                      "Choose a UTF-8 source file between 1 byte and 2 MB.",
                    );
                  if (file.size <= 2000000) {
                    const input = event.target;
                    void file
                      .text()
                      .then((text) => {
                        if (input.files?.[0] !== file) return;
                        selected.current = { name: file.name, text };
                        updatePreview(form);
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
                  setSource(file.size.toLocaleString() + " bytes");
                  const dataset = form.elements.namedItem(
                    "dataset",
                  ) as HTMLInputElement;
                  const filenameId =
                    file.name
                      .replace(/\.[^.]+$/, "")
                      .replace(/[^a-zA-Z0-9_.-]/g, "-")
                      .replace(/^[^a-zA-Z0-9]+/, "")
                      .slice(0, 120) || "dataset";
                  if (!dataset.value) dataset.value = filenameId;
                  const destination = form.elements.namedItem(
                    "map",
                  ) as HTMLInputElement | null;
                  if (purpose === "map" && destination && !destination.value)
                    destination.value = filenameId;
                  const provider = form.elements.namedItem(
                    "source",
                  ) as HTMLInputElement;
                  if (!provider.value) provider.value = file.name.slice(0, 200);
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
            <details className={`mapping-wide ${styles.fileGuide}`}>
              <summary>What should my file contain?</summary>
              <p>For CSV points, use these headers and one row per location.</p>
              <code>
                id,feature_type,longitude,latitude
                <br />
                001,bridge,-83.74,42.28
              </code>
              <p>
                For GeoJSON, use a FeatureCollection. Give each feature a unique
                ID, geometry and a <code>properties.feature_type</code> such as{" "}
                <code>road</code>.
              </p>
              <p>
                Use longitude first. For projected coordinates in meters, use x
                and y with EPSG:3857 in Advanced options.
              </p>
            </details>
          </div>
        </fieldset>
        <fieldset className={styles.formGroup}>
          <div className="mapping-fields">
            <label>
              Format
              <select name="format">
                <option value="geojson">GeoJSON</option>
                <option value="csv">Spatial CSV</option>
              </select>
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
            {input?.format === "csv" && (
              <label className="mapping-check mapping-wide">
                <input name="clean_csv" type="checkbox" defaultChecked />
                Trim extra spaces and lowercase feature types
              </label>
            )}
            <label
              className={purpose === "observation" ? "mapping-wide" : undefined}
            >
              Dataset ID
              <input
                required
                name="dataset"
                pattern="[a-zA-Z0-9][a-zA-Z0-9_.\-]*"
                title="Start with a letter or number. Use letters, numbers, dots, underscores or hyphens."
                placeholder="ann-arbor-roads"
                maxLength={120}
              />
            </label>
            {purpose !== "observation" && (
              <>
                <label>
                  Map ID
                  <input
                    required
                    list={purpose === "update" ? "map-heads" : undefined}
                    name="map"
                    pattern="[a-zA-Z0-9][a-zA-Z0-9_.\-]*"
                    title="Start with a letter or number. Use letters, numbers, dots, underscores or hyphens."
                    placeholder="ann-arbor"
                    maxLength={120}
                  />
                </label>
                <datalist id="map-heads">
                  {maps.map((item) => (
                    <option key={item.map_id} value={item.map_id} />
                  ))}
                </datalist>
              </>
            )}
            <p className={`mapping-wide ${styles.hint}`}>
              {purpose === "observation"
                ? "Save field evidence for comparison without changing a published map."
                : purpose === "update"
                  ? "Select the map ID to replace its entire contents. Earlier versions stay in history."
                  : "Dataset ID groups imports. Map ID groups versions of the same map."}
            </p>
          </div>
        </fieldset>
        <details
          className={styles.advanced}
          onInvalid={(event) => {
            event.currentTarget.open = true;
          }}
        >
          <summary>Source metadata</summary>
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
        </details>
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
      {stage === "processing" && review && (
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
            {[
              review.provenance.source,
              review.source_crs || "Unknown CRS",
              review.geometry_types.join(", "),
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {review.status === "ready" && (
            <div className={styles.cleanOutput}>
              <strong>
                {review.quality.valid_count.toLocaleString()} clean{" "}
                {review.quality.valid_count === 1 ? "record" : "records"} ready
              </strong>
              <p>
                Download the full dataset without publishing a map or saving an
                observation.
              </p>
              <div className={styles.reviewActions}>
                {input?.format === "csv" && (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => exportReview("csv")}
                  >
                    Download clean CSV
                  </button>
                )}
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => exportReview("geojson")}
                >
                  Download clean GeoJSON
                </button>
              </div>
            </div>
          )}
          <QualityDetails quality={review.quality} />
          {!!review.preview.length && (
            <details>
              <summary>
                Preview rows · {review.preview.length} of{" "}
                {review.quality.valid_count} valid
              </summary>
              {review.preview.map((f, i) => (
                <details key={f.id}>
                  <summary>
                    Row {review.rows[i]} · {f.id} · {f.geometry.type}
                  </summary>
                  <pre>{JSON.stringify(f.properties, null, 2)}</pre>
                </details>
              ))}
            </details>
          )}
          <div className={styles.reviewActions}>
            <button
              type="button"
              onClick={() =>
                downloadJson(review.dataset_id + "-quality.json", {
                  validation_id: review.id,
                  dataset_id: review.dataset_id,
                  status: review.status,
                  source_crs: review.source_crs,
                  quality: review.quality,
                })
              }
            >
              Download quality report
            </button>
            <button type="button" disabled={pending} onClick={edit}>
              Edit import
            </button>
          </div>
        </section>
      )}
      {error && (
        <p role="alert" className="mapping-message">
          {error}
        </p>
      )}
      {pending && (
        <p role="status" className="mapping-message">
          {exporting
            ? "Preparing cleaned data…"
            : review
              ? "Saving reviewed data…"
              : "Running validation and normalization in PySpark…"}
        </p>
      )}
      {stage === "input" ? (
        review ? (
          <button type="button" onClick={edit}>
            Edit input
          </button>
        ) : (
          <>
            <p className={styles.hint}>
              Validation stores the file and shares the report with signed-in
              users. Publishing requires confirmation.
            </p>
            <button
              type="submit"
              className="mapping-primary"
              disabled={loading || pending}
            >
              Validate dataset
            </button>
          </>
        )
      ) : (
        stage === "processing" &&
        review?.status === "ready" &&
        !saved && (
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
      {stage === "processing" && saved && (
        <button type="button" onClick={() => setStage("results")}>
          View results
        </button>
      )}
      {stage === "processing" && !review && !pending && (
        <button type="button" onClick={edit}>
          Back to input
        </button>
      )}
    </form>
  );
}
