"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  geodata,
  pathId,
  simulationLink,
  useMappingResource,
  type Ingestion,
  type MapRow,
  type Observation,
  type Page,
  type Snapshot,
} from "./data";
import { downloadGeoJson } from "./download";
import { IngestForm, type EtlStage, type Review } from "./geodata-ingest";
import { GeoDataLibrary } from "./geodata-library";
import { sourceFeatures, type SourcePreview } from "./geodata-preview";
import type { MapLayer } from "./feature-map";
import { mapFeatures, MapView } from "./map-view";
import styles from "./geodata-workspace.module.css";

const stages: { id: EtlStage; name: string; layer: MapLayer["id"] }[] = [
  { id: "input", name: "Input", layer: "original" },
  { id: "processing", name: "Processing", layer: "observation" },
  { id: "results", name: "Results", layer: "processed" },
];

function resultPath(result?: Ingestion) {
  if (result?.map_id && result.version_id)
    return `${geodata}/maps/${pathId(result.map_id)}/snapshot?version_id=${pathId(result.version_id)}`;
  if (result?.observation_id)
    return `${geodata}/observations/${pathId(result.observation_id)}`;
  return null;
}

function downloadGeoJSON(result: Ingestion, output: Snapshot | Observation) {
  const payload = {
    type: "FeatureCollection",
    features: output.features.map(
      ({ id, feature_type, geometry, properties }) => ({
        type: "Feature",
        id,
        geometry,
        properties: { ...properties, feature_type },
      }),
    ),
  };
  downloadGeoJson(result.dataset_id + "-processed.geojson", payload);
}

export default function GeoDataWorkspace({ operator }: { operator: boolean }) {
  const [showSource, setShowSource] = useState(false);
  const [stage, setStage] = useState<EtlStage>(operator ? "input" : "results");
  const [source, setSource] = useState<SourcePreview>();
  const [review, setReview] = useState<Review>();
  const [result, setResult] = useState<Ingestion>();
  const [library, setLibrary] = useState(false);
  const [cityContext, setCityContext] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [formKey, setFormKey] = useState(0);
  const reload = () => setRefresh((value) => value + 1);
  const runtime = useMappingResource<{ status: string }>(
    geodata + "/health",
    refresh,
  );
  const maps = useMappingResource<Page<MapRow>>(
    operator ? geodata + "/maps?limit=500" : null,
    refresh,
  );
  const output = useMappingResource<Snapshot | Observation>(
    resultPath(result),
    refresh,
  );
  const input = useMemo(() => sourceFeatures(source), [source]);
  const processed = useMemo(() => mapFeatures(review?.preview), [review]);
  const published = useMemo(
    () => mapFeatures(output.data?.features),
    [output.data],
  );
  const current = stages.find(({ id }) => id === stage)!;
  const features =
    stage === "input" ? input : stage === "processing" ? processed : published;
  const comparable =
    stage !== "input" &&
    input.features.length > 0 &&
    features.features.length > 0;
  const layers = useMemo<MapLayer[]>(() => {
    const currentLayer = { id: current.layer, data: features, visible: true };
    return comparable
      ? [{ id: "original", data: input, visible: showSource }, currentLayer]
      : [currentLayer];
  }, [current.layer, features, comparable, input, showSource]);

  return (
    <section
      className={`mapping-workspace ${styles.workspace}`}
      aria-label="GeoData Engine workspace"
    >
      <nav className={styles.steps} aria-label="ETL stages">
        {stages.map(({ id, name }, i) => (
          <button
            type="button"
            key={id}
            disabled={
              id === "input"
                ? !operator
                : id === "processing" && !review && stage !== "processing"
            }
            aria-current={stage === id ? "step" : undefined}
            data-complete={
              id === "input"
                ? !!source
                : id === "processing"
                  ? review?.status === "ready"
                  : !!output.data
            }
            onClick={() => setStage(id)}
          >
            <span aria-hidden="true">{i + 1}</span>
            {name}
          </button>
        ))}
      </nav>
      {runtime.error && (
        <div className={styles.serviceNotice} role="alert">
          <div>
            <strong>GeoData service unavailable</strong>
            <p>{runtime.error}</p>
          </div>
          <button type="button" onClick={reload}>
            Retry connection
          </button>
        </div>
      )}
      <div className={styles.pipeline}>
        <section className={styles.stageMap} aria-label={current.name + " map"}>
          <div className={styles.stageMapHeading}>
            <h2>{current.name} map</h2>
            <span role="status">
              {features.features.length.toLocaleString()} features
            </span>
            {comparable && (
              <label className="mapping-check">
                <input
                  type="checkbox"
                  checked={showSource}
                  onChange={(event) => setShowSource(event.target.checked)}
                />
                Overlay input
              </label>
            )}
          </div>
          <MapView
            cityContext={cityContext}
            label={current.name + " geometry"}
            layers={layers}
          />
          <div className={styles.caption}>
            {comparable && showSource && (
              <div className="mapping-legend" aria-label="Stage colors">
                <span className="mapping-key-original">Input</span>
                <span
                  className={
                    stage === "results"
                      ? "mapping-key-added"
                      : "mapping-key-observation"
                  }
                >
                  {current.name}
                </span>
              </div>
            )}
            <p>
              {stage === "input"
                ? source
                  ? input.features.length
                    ? source.name + " · Geometry in the uploaded file"
                    : "No geometry to preview. Check coordinates and the source CRS, then validate for details."
                  : "Add a dataset to preview its geometry."
                : stage === "processing"
                  ? review
                    ? "Normalized geometry preview"
                    : "The preview appears after validation."
                  : output.data
                    ? "Geometry saved by the ETL pipeline"
                    : "The saved output appears here."}
            </p>
            <label className="mapping-check">
              <input
                type="checkbox"
                checked={cityContext}
                onChange={(event) => setCityContext(event.target.checked)}
              />
              City objects
            </label>
          </div>
        </section>
        <section
          className={styles.stageActions}
          aria-label="Ingestion pipeline"
        >
          <h2>
            {stage === "input"
              ? "Add a dataset"
              : stage === "processing"
                ? "Review validation"
                : "Processed dataset"}
          </h2>
          {operator && (
            <IngestForm
              key={formKey}
              maps={maps.data?.items ?? []}
              refresh={reload}
              loading={runtime.loading}
              stage={stage}
              setStage={setStage}
              onSource={setSource}
              onReview={setReview}
              completed={(run) => {
                setResult(run);
                setStage("results");
                reload();
              }}
            />
          )}
          {stage === "results" && (
            <div className={styles.resultActions}>
              {!result && (
                <p>Publish a dataset or browse existing maps below.</p>
              )}
              {output.loading && <p role="status">Loading saved output…</p>}
              {output.error && (
                <>
                  <p role="alert">{output.error}</p>
                  <button type="button" onClick={reload}>
                    Retry output
                  </button>
                </>
              )}
              {result && output.data && (
                <>
                  <p>
                    <strong>{result.dataset_id}</strong>
                  </p>
                  <p>
                    {output.data.features.length.toLocaleString()} features
                    saved in longitude and latitude.
                  </p>
                  <button
                    type="button"
                    className="mapping-primary"
                    onClick={() => downloadGeoJSON(result, output.data!)}
                  >
                    Download GeoJSON
                  </button>
                  {result.map_id && result.version_id && (
                    <Link
                      href={simulationLink(
                        result.map_id,
                        result.version_id,
                        output.data.coverage,
                      )}
                    >
                      Open in Driving Simulation
                    </Link>
                  )}
                </>
              )}
              {operator && (
                <button
                  type="button"
                  onClick={() => {
                    setShowSource(false);
                    setSource(undefined);
                    setReview(undefined);
                    setResult(undefined);
                    setFormKey((value) => value + 1);
                    setStage("input");
                  }}
                >
                  Start another import
                </button>
              )}
            </div>
          )}
        </section>
      </div>
      {stage === "results" && (
        <details
          className={styles.libraryDetails}
          onToggle={(event) => setLibrary(event.currentTarget.open)}
        >
          <summary>Published maps and history</summary>
          {library && <GeoDataLibrary operator={operator} />}
        </details>
      )}
    </section>
  );
}
