"use client";

import Link from "next/link";
import { StudioIcon } from "@/components/studio-icon";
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
import { downloadFeatures } from "./download";
import { crossings, exampleRowCount, exampleSource } from "./geodata-example";
import { IngestForm, type EtlStage, type Review } from "./geodata-ingest";
import { CsvChanges, PipelineProfile, sparkFailed } from "./geodata-records";
import { GeoDataLibrary } from "./geodata-library";
import { sourceFeatures, type SourcePreview } from "./geodata-preview";
import type { MapLayer } from "./feature-map";
import { mapFeatures, MapView } from "./map-view";
import styles from "./geodata-workspace.module.css";

const stages: {
  id: EtlStage;
  name: string;
  detail: string;
  layer: MapLayer["id"];
}[] = [
  {
    id: "input",
    name: "Input",
    detail: "Choose a file and preview locations",
    layer: "original",
  },
  {
    id: "processing",
    name: "Processing",
    detail: "Check repairs and download clean data",
    layer: "observation",
  },
  {
    id: "results",
    name: "Results",
    detail: "Download data or revisit a version",
    layer: "processed",
  },
];

const exampleMap = mapFeatures(
  crossings.map(({ id, kind, at }) => ({
    id,
    feature_type: kind,
    geometry: { type: "Point", coordinates: at },
    properties: {},
  })),
);

function resultPath(result?: Ingestion) {
  if (result?.map_id && result.version_id)
    return `${geodata}/maps/${pathId(result.map_id)}/snapshot?version_id=${pathId(result.version_id)}`;
  if (result?.observation_id)
    return `${geodata}/observations/${pathId(result.observation_id)}`;
  return null;
}

export default function GeoDataWorkspace({
  operator,
  initialError,
}: {
  operator: boolean;
  initialError: string | null;
}) {
  const [showSource, setShowSource] = useState(false);
  const [stage, setStage] = useState<EtlStage>(operator ? "input" : "results");
  const [source, setSource] = useState<SourcePreview>();
  const [review, setReview] = useState<Review>();
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<Ingestion>();
  const [library, setLibrary] = useState(false);
  const [cityContext, setCityContext] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [formKey, setFormKey] = useState(0);
  const [crossingId, setCrossingId] = useState("");
  const crossing = crossings.find(({ id }) => id === crossingId);
  const reload = () => setRefresh((value) => value + 1);
  const runtime = useMappingResource<{
    status: string;
    etl_engine?: string;
    spark_version?: string;
  }>(geodata + "/health", refresh);
  const serviceError = runtime.loading ? initialError : runtime.error;
  const maps = useMappingResource<Page<MapRow>>(
    operator ? geodata + "/maps?limit=500" : null,
    refresh,
  );
  const output = useMappingResource<Snapshot | Observation>(
    resultPath(result),
    refresh,
  );
  const input = useMemo(
    () => (source === exampleSource ? exampleMap : sourceFeatures(source)),
    [source],
  );
  const processed = useMemo(() => mapFeatures(review?.preview), [review]);
  const published = useMemo(
    () => mapFeatures(output.data?.features),
    [output.data],
  );
  const current = stages.find(({ id }) => id === stage)!;
  const workerFailed = review && sparkFailed(review.quality);
  const showingExample =
    stage === "input" && (!source || source === exampleSource);
  const features = showingExample
    ? exampleMap
    : stage === "input"
      ? input
      : stage === "processing"
        ? processed
        : published;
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
      aria-label="Data Ingestion Pipeline workspace"
    >
      <header className={styles.intro}>
        <div>
          <h2>
            {operator ? "Data Ingestion Pipeline" : "Explore published maps"}
          </h2>
          <p>
            {operator
              ? "Clean a CSV or GeoJSON file, remove duplicates and check locations on the map. Download the cleaned data or save it for your team."
              : "Inspect roads and survey features, compare map versions and see which source records changed. Only mapping operators can import or restore data."}
          </p>
        </div>
        {workerFailed ? (
          <span className={styles.runtime} data-status="failed" role="status">
            PySpark validation interrupted
          </span>
        ) : runtime.loading && !serviceError ? (
          <span className={styles.runtime} role="status">
            Checking PySpark…
          </span>
        ) : (
          runtime.data?.status === "ready" &&
          runtime.data.etl_engine === "pyspark" && (
            <span className={styles.runtime} data-status="ready" role="status">
              PySpark {runtime.data.spark_version} ready
            </span>
          )
        )}
      </header>
      {operator && (
        <nav className={styles.steps} aria-label="ETL stages">
          {stages.map(({ id, name, detail }, i) => (
            <button
              type="button"
              key={id}
              aria-label={name}
              disabled={
                pending ||
                (id === "processing" && !review && stage !== "processing")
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
              <span className={styles.stepText}>
                {name}
                <small>{detail}</small>
              </span>
            </button>
          ))}
        </nav>
      )}
      {serviceError && (
        <div className={styles.serviceNotice} role="alert">
          <div>
            <strong>Data Ingestion Pipeline unavailable</strong>
            <p>{serviceError}</p>
          </div>
          <button type="button" onClick={reload}>
            Retry connection
          </button>
        </div>
      )}
      {operator && (
        <div className={styles.pipeline}>
          <section
            className={styles.stageMap}
            aria-label={current.name + " map"}
          >
            <div className={styles.stageMapHeading}>
              <h2 className="studio-heading">
                <StudioIcon name="map" tone="blue" />
                {showingExample
                  ? "Ann Arbor bridges and culverts"
                  : current.name + " map"}
              </h2>
              <span role="status">
                {showingExample && !source && "Example · "}
                {features.features.length.toLocaleString()}{" "}
                {features.features.length === 1 ? "feature" : "features"}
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
              onIdentify={showingExample ? setCrossingId : undefined}
              selection={
                showingExample && crossing
                  ? { original: crossing.id }
                  : undefined
              }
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
                {showingExample
                  ? "2025 FHWA National Bridge Inventory" +
                    (source
                      ? " · " +
                        exampleRowCount +
                        " sample rows at " +
                        crossings.length +
                        " crossings"
                      : "")
                  : stage === "input"
                    ? source
                      ? input.features.length
                        ? source.name + " · Geometry in the uploaded file"
                        : "No geometry to preview. Check coordinates and the source CRS, then validate for details."
                      : "Add a dataset to preview its geometry."
                    : stage === "processing"
                      ? workerFailed
                        ? "PySpark could not finish checking this file. Edit the import to retry."
                        : review
                          ? "Previewing " +
                            review.preview.length +
                            " of " +
                            review.quality.valid_count +
                            " valid features in longitude and latitude."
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
            {stage === "processing" &&
              source?.format === "csv" &&
              !!review?.quality.repaired_count && (
                <CsvChanges text={source.text} review={review} />
              )}
            {showingExample && (
              <div className={styles.inspector}>
                <label>
                  Inspect a crossing
                  <select
                    value={crossingId}
                    onChange={(event) => setCrossingId(event.target.value)}
                  >
                    <option value="">Select a point or choose a road</option>
                    {crossings.map(({ id, facility, crosses }) => (
                      <option key={id} value={id}>
                        {facility} · {crosses} · {id}
                      </option>
                    ))}
                  </select>
                </label>
                <p aria-live="polite">
                  {crossing ? (
                    <>
                      <strong>{crossing.facility}</strong> over{" "}
                      {crossing.crosses} · {crossing.kind} · {crossing.lengthM}{" "}
                      m
                    </>
                  ) : (
                    "Each point represents a recorded crossing. Select one to see what it crosses and its length."
                  )}
                </p>
              </div>
            )}
          </section>
          <section
            className={styles.stageActions}
            aria-label="Ingestion pipeline"
          >
            <h2 className="studio-heading">
              <StudioIcon name="layers" tone="mint" />
              {stage === "input"
                ? source === exampleSource
                  ? "Review the example"
                  : "Add a dataset"
                : stage === "processing"
                  ? "Review validation"
                  : "Processed dataset"}
            </h2>
            <IngestForm
              key={formKey}
              input={source}
              pending={pending}
              setPending={setPending}
              maps={maps.data?.items ?? []}
              refresh={reload}
              loading={runtime.loading}
              stage={stage}
              setStage={setStage}
              onSource={setSource}
              onReview={(next) => {
                setReview(next);
                if (!next) {
                  setResult(undefined);
                  setShowSource(false);
                }
              }}
              completed={(run) => {
                setResult(run);
                setStage("results");
                reload();
              }}
            />
            {stage === "results" && (
              <div className={styles.resultActions}>
                {!result && (
                  <p>
                    Confirm a validated import to download its GeoJSON, or
                    browse published maps below.
                  </p>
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
                      {output.data.features.length.toLocaleString()}{" "}
                      {output.data.features.length === 1
                        ? "feature"
                        : "features"}
                      saved in longitude and latitude.
                    </p>
                    <p>
                      {result.observation_id
                        ? "Saved as an observation. Published maps are unchanged."
                        : "Published as a new map version. Earlier versions remain available in history."}
                    </p>
                    <PipelineProfile quality={result.quality} />
                    <button
                      type="button"
                      className="mapping-primary"
                      onClick={() =>
                        downloadFeatures(
                          result.dataset_id + "-processed.geojson",
                          output.data!.features,
                        )
                      }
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
                <button
                  type="button"
                  onClick={() => {
                    setShowSource(false);
                    setSource(undefined);
                    setReview(undefined);
                    setCrossingId("");
                    setResult(undefined);
                    setFormKey((value) => value + 1);
                    setStage("input");
                  }}
                >
                  Start another import
                </button>
              </div>
            )}
          </section>
        </div>
      )}
      {!operator ? (
        <GeoDataLibrary operator={false} />
      ) : (
        stage === "results" && (
          <details
            className={styles.libraryDetails}
            onToggle={(event) => setLibrary(event.currentTarget.open)}
          >
            <summary>Published maps and history</summary>
            {library && <GeoDataLibrary operator={operator} />}
          </details>
        )
      )}
    </section>
  );
}
