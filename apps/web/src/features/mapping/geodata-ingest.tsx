"use client";

import { useState, type FormEvent } from "react";
import { geodata, mappingPost, type Ingestion } from "./data";
import styles from "./geodata-workspace.module.css";

export function IngestForm({
  completed,
}: {
  completed: (result: Ingestion) => void;
}) {
  const [purpose, setPurpose] = useState("map");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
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
      const result = await mappingPost<Ingestion>(`${geodata}/ingestions`, {
        dataset_id: get("dataset"),
        format: get("format"),
        purpose,
        content: await file.text(),
        map_id: get("map"),
        source_crs: get("crs"),
        captured_at: get("captured"),
        expected_version_id: get("expected"),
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
      });
      completed(result);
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
      <fieldset className={styles.formGroup}>
        <legend>Destination</legend>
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
              <option value="map">Map version</option>
              <option value="observation">Observation</option>
            </select>
          </label>
          {purpose === "map" && (
            <>
              <label>
                Map ID
                <input
                  required
                  name="map"
                  placeholder="ann-arbor"
                  maxLength={120}
                />
              </label>
              <label>
                Expected head version
                <input name="expected" placeholder="For an existing map" />
              </label>
            </>
          )}
        </div>
      </fieldset>
      <fieldset className={styles.formGroup}>
        <legend>Source data</legend>
        <div className="mapping-fields">
          <label className={`mapping-wide ${styles.fileField}`}>
            Source file
            <input
              required
              name="data"
              type="file"
              accept=".geojson,.json,.csv"
              aria-describedby="geodata-file-help"
            />
            <span className={styles.hint} id="geodata-file-help">
              GeoJSON or spatial CSV · up to 2 MB
            </span>
          </label>
          <label>
            Format
            <select name="format">
              <option value="geojson">GeoJSON</option>
              <option value="csv">Spatial CSV</option>
            </select>
          </label>
          <label>
            Source name
            <input
              required
              name="source"
              maxLength={200}
              placeholder="Data provider"
            />
          </label>
          {purpose === "observation" && (
            <label className="mapping-wide">
              Capture time
              <input name="captured" placeholder="2025-06-01T12:00:00Z" />
            </label>
          )}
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
      {error && (
        <p role="alert" className="mapping-message">
          {error}
        </p>
      )}
      {pending && (
        <p role="status" className="mapping-message">
          Running validation and normalization in PySpark…
        </p>
      )}
      <button type="submit" className="mapping-primary" disabled={pending}>
        {pending ? "Ingesting…" : "Validate and ingest"}
      </button>
    </form>
  );
}
