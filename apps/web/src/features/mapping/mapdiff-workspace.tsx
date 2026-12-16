"use client";

import Link from "next/link";
import { StudioIcon } from "@/components/studio-icon";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import type { Geometry } from "geojson";
import { downloadGeoJson } from "./download";
import { Activity, pageQuery, Pager, ProvenanceDetails } from "./controls";
import {
  compactId,
  displayTime,
  displayWord,
  geodata,
  mapdiff,
  mappingFetch,
  mappingPost,
  pathId,
  percent,
  simulationLink,
  useMappingResource,
  type ChangeType,
  type MapRow,
  type Observation,
  type ObservationRow,
  type Page,
  type Proposal,
  type ReviewStatus,
  type Snapshot,
} from "./data";
import { mapFeatures, MapView, proposalFeatures } from "./map-view";
import type { MapLayer, MapSelection } from "./feature-map";
import { ModelLab, TrainingResults } from "./mapdiff-lab";
import { report } from "./mapdiff-model";
import styles from "./mapdiff-workspace.module.css";

type Model = {
  version: string;
  architecture: string;
  training_source: string;
  trained_at: string;
  available: boolean;
};
type Scores = {
  accuracy: number;
  macro_f1: number;
  sample_count: number;
  geospatial?: {
    removed?: {
      correctly_classified_with_geometry: number;
      mean_centroid_error_m: number;
      mean_geometry_iou: number;
    };
  };
};
type Evaluation = { logs?: number; model: Scores; non_ml: Scores };
type Metrics = {
  model_version: string;
  splits: { test: Evaluation; oracle_test?: Evaluation };
};
type Prediction = {
  model_version: string;
  compared_features: number;
  unchanged: number;
  skipped_features: number;
  proposals: Proposal[];
};
type PredictionJob = {
  job_id: string;
  status: "queued" | "running" | "succeeded" | "failed";
  result: Prediction | null;
  error: { detail: string } | null;
};
type View = "combined" | "original" | "observation" | "changes";
type Comparison = { map: string; version: string; observation: string };
const labels: Record<View, string> = {
  combined: "Combined",
  original: "Original map",
  observation: "Observation",
  changes: "Detected changes",
};
const classes: ChangeType[] = ["added", "removed", "modified"];
const noProposals: Proposal[] = [];

function evidenceText(evidence: Proposal["evidence"] | undefined, key: string) {
  const value = evidence?.[key];
  return typeof value === "string" && value ? value : undefined;
}

function evidenceNumber(evidence: Proposal["evidence"], key: string) {
  const value = evidence[key];
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

function ProposalEvidence({
  proposal,
  operator,
  pending,
  currentVersion,
  onReview,
}: {
  proposal: Proposal;
  operator: boolean;
  pending: boolean;
  currentVersion: string | undefined;
  onReview: (
    proposal: Proposal,
    decision: Exclude<ReviewStatus, "pending_review">,
  ) => void;
}) {
  const before = evidenceText(proposal.evidence, "map_feature_id");
  const after = evidenceText(proposal.evidence, "observation_feature_id");
  const shift = evidenceNumber(proposal.evidence, "centroid_shift_m");
  const overlap = evidenceNumber(proposal.evidence, "geometry_iou");
  const registration = evidenceNumber(
    proposal.evidence,
    "registration_error_m",
  );
  const displacement = evidenceNumber(
    proposal.evidence,
    "hausdorff_distance_m",
  );
  const stale = currentVersion !== proposal.map_version_id;
  return (
    <>
      <div className={styles.evidenceTitle}>
        <strong
          className={`mapping-change mapping-key-${proposal.change_type}`}
        >
          {proposal.change_type} {displayWord(proposal.feature_type)}
        </strong>
        <span className={styles.state} data-state={proposal.review_status}>
          {displayWord(proposal.review_status)}
        </span>
      </div>
      <div className={styles.score}>
        <span>Model score</span>
        <meter
          min={0}
          max={1}
          value={proposal.confidence}
          aria-label="Model score"
        />
        <strong>{percent(proposal.confidence)}</strong>
      </div>
      <dl className={styles.geometryPair}>
        <div>
          <dt className="mapping-key-original">Original map</dt>
          <dd title={before}>
            {before
              ? compactId(before)
              : proposal.change_type === "added"
                ? "No matching feature"
                : "Feature reference unavailable"}
          </dd>
        </div>
        <div>
          <dt className="mapping-key-observation">Observation</dt>
          <dd title={after}>
            {after
              ? compactId(after)
              : proposal.change_type === "removed"
                ? "No matching feature"
                : "Feature reference unavailable"}
          </dd>
        </div>
      </dl>
      {(shift !== undefined ||
        overlap !== undefined ||
        registration !== undefined ||
        displacement !== undefined) && (
        <dl className={`mapping-details ${styles.evidenceMeasurements}`}>
          {shift !== undefined && (
            <div>
              <dt>Centroid shift</dt>
              <dd>{shift.toFixed(2)} m</dd>
            </div>
          )}
          {displacement !== undefined && (
            <div>
              <dt>Hausdorff distance</dt>
              <dd>{displacement.toFixed(2)} m</dd>
            </div>
          )}
          {overlap !== undefined && (
            <div>
              <dt>Geometry overlap (IoU)</dt>
              <dd>{percent(overlap)}</dd>
            </div>
          )}
          {registration !== undefined && (
            <div>
              <dt>Reported registration error</dt>
              <dd>{registration.toFixed(2)} m</dd>
            </div>
          )}
        </dl>
      )}
      <details className={styles.rawEvidence}>
        <summary>Evidence and proposed geometry</summary>
        <dl className="mapping-details">
          <div>
            <dt>Feature ID</dt>
            <dd>{proposal.feature_id}</dd>
          </div>
          <div>
            <dt>Model</dt>
            <dd>{proposal.model_version}</dd>
          </div>
        </dl>
        <pre className="mapping-log">
          {JSON.stringify(
            { evidence: proposal.evidence, geometry: proposal.geometry },
            null,
            2,
          )}
        </pre>
      </details>
      {operator &&
        ["pending_review", "flagged"].includes(proposal.review_status) && (
          <div className="mapping-review">
            <button
              className="mapping-primary"
              disabled={pending || stale}
              onClick={() => onReview(proposal, "accepted")}
            >
              Accept and publish
            </button>
            <button
              disabled={pending}
              onClick={() => onReview(proposal, "rejected")}
            >
              Reject
            </button>
            <button
              disabled={pending || proposal.review_status === "flagged"}
              onClick={() => onReview(proposal, "flagged")}
            >
              Flag
            </button>
          </div>
        )}
      {stale && (
        <p className="mapping-message">
          This proposal is based on a historical map version. Recompute against
          the current map to publish another change.
        </p>
      )}
    </>
  );
}

function EvaluationTable({ results }: { results: Evaluation }) {
  return (
    <table className="mapping-score-table">
      <thead>
        <tr>
          <th scope="col">Method</th>
          <th scope="col">Accuracy</th>
          <th scope="col">Macro F1</th>
        </tr>
      </thead>
      <tbody>
        {(
          [
            ["Trained model", results.model],
            ["Geometry rules", results.non_ml],
          ] as const
        ).map(([name, scores]) => (
          <tr key={name}>
            <th scope="row">{name}</th>
            <td>{percent(scores.accuracy)}</td>
            <td>{scores.macro_f1.toFixed(4)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function MapDiffWorkspace({ operator }: { operator: boolean }) {
  const [panel, setPanel] = useState<"lab" | "results" | "review">("lab");
  const reviewing = panel === "review";
  const [cityContext, setCityContext] = useState(false);
  // Decisions change the queue and possibly the published head, not the
  // pinned vectors, observation or model report. Retry reloads everything.
  const [refresh, setRefresh] = useState(0);
  const [revision, setRevision] = useState(0);
  const predictionRequest = useRef<AbortController | null>(null);
  useEffect(() => () => predictionRequest.current?.abort(), []);
  const [comparison, setComparison] = useState<Comparison>({
    map: "",
    version: "",
    observation: "",
  });
  const [filter, setFilter] = useState("");
  const [offset, setOffset] = useState(0);
  const [view, setView] = useState<View>("combined");
  const [focusTarget, setFocusTarget] = useState<"selection" | "inputs">(
    "selection",
  );
  const [focusRequest, setFocusRequest] = useState(0);
  const [changeType, setChangeType] = useState<ChangeType | "">("");
  const [selected, setSelected] = useState("");
  const [pending, setPending] = useState(false);
  const [fault, setFault] = useState("");
  const [notice, setNotice] = useState("");
  const [published, setPublished] = useState<{
    mapId: string;
    versionId: string;
  }>();
  const maps = useMappingResource<Page<MapRow>>(
    reviewing ? `${geodata}/maps?limit=100` : null,
    refresh + revision,
  );
  const observations = useMappingResource<Page<ObservationRow>>(
    reviewing ? `${geodata}/observations?limit=100` : null,
    refresh,
  );
  const model = useMappingResource<{
    items: Model[];
    active_version: string | null;
  }>(reviewing ? `${mapdiff}/models` : null, refresh);
  const metrics = useMappingResource<Metrics>(
    reviewing ? `${mapdiff}/metrics` : null,
    refresh,
  );
  const currentModel =
    model.data?.items.find(
      (item) => item.version === model.data?.active_version,
    ) ?? model.data?.items[0];
  const head =
    maps.data?.items.find(({ map_id }) => map_id === comparison.map) ??
    maps.data?.items[0];
  const mapId = head?.map_id;
  const versionId =
    comparison.map === mapId && comparison.version
      ? comparison.version
      : head?.version_id;
  const observationId =
    observations.data?.items.find(
      ({ observation_id }) => observation_id === comparison.observation,
    )?.observation_id ?? observations.data?.items[0]?.observation_id;
  const snapshot = useMappingResource<Snapshot>(
    mapId && versionId
      ? `${geodata}/maps/${pathId(mapId)}/snapshot?version_id=${pathId(versionId)}`
      : null,
    refresh,
  );
  const observation = useMappingResource<Observation>(
    observationId ? `${geodata}/observations/${pathId(observationId)}` : null,
    refresh,
  );
  const query = new URLSearchParams({
    map_id: mapId ?? "",
    map_version_id: versionId ?? "",
    observation_id: observationId ?? "",
  });
  if (filter) query.set("review_status", filter);
  const proposals = useMappingResource<Page<Proposal>>(
    mapId && observationId && versionId
      ? `${geodata}/proposals?${query}&${pageQuery(offset)}`
      : null,
    refresh + revision,
  );
  // Query constraints also keep the displayed overlay bound to the selected pair.
  const pageItems = useMemo(
    () =>
      proposals.data?.items.filter(
        (item) =>
          item.map_id === mapId &&
          item.map_version_id === versionId &&
          item.observation_id === observationId &&
          (!filter || item.review_status === filter),
      ) ?? noProposals,
    [proposals.data, mapId, versionId, observationId, filter],
  );
  const items = useMemo(
    () =>
      changeType
        ? pageItems.filter((item) => item.change_type === changeType)
        : pageItems,
    [pageItems, changeType],
  );
  const focusedIndex = items.findIndex(
    ({ proposal_id }) => proposal_id === selected,
  );
  const focused = items[focusedIndex];
  const originalLayer = useMemo(
    () => mapFeatures(snapshot.data?.features),
    [snapshot.data?.features],
  );
  const observationLayer = useMemo(
    () => mapFeatures(observation.data?.features),
    [observation.data?.features],
  );
  const changeLayer = useMemo(() => proposalFeatures(items), [items]);
  const layers = useMemo<MapLayer[]>(
    () => [
      {
        id: "original",
        data: originalLayer,
        visible: view === "original" || view === "combined",
      },
      {
        id: "observation",
        data: observationLayer,
        visible: view === "observation" || view === "combined",
      },
      {
        id: "changes",
        data: changeLayer,
        visible: view === "changes" || view === "combined",
      },
    ],
    [originalLayer, observationLayer, changeLayer, view],
  );
  const originalSelection =
    focused?.change_type !== "added" ? focused?.feature_id : undefined;
  const observationSelection = evidenceText(
    focused?.evidence,
    "observation_feature_id",
  );
  const changeSelection = focused?.proposal_id;
  const selection = useMemo<MapSelection>(
    () => ({
      original: originalSelection,
      observation: observationSelection,
      changes: changeSelection,
    }),
    [originalSelection, observationSelection, changeSelection],
  );
  const originalGeometry = useMemo(
    () =>
      originalSelection
        ? snapshot.data?.features.find(({ id }) => id === originalSelection)
            ?.geometry
        : undefined,
    [snapshot.data, originalSelection],
  );
  const proposedGeometry = focused?.geometry;
  const proposalFocus = useMemo<Geometry | undefined>(
    () =>
      originalGeometry &&
      proposedGeometry &&
      originalGeometry !== proposedGeometry
        ? {
            type: "GeometryCollection",
            geometries: [originalGeometry, proposedGeometry],
          }
        : proposedGeometry,
    [originalGeometry, proposedGeometry],
  );
  const mapCoverage = snapshot.data?.coverage;
  const observedCoverage = observation.data?.coverage;
  const inputsFocus = useMemo<Geometry | undefined>(() => {
    const coordinates = [mapCoverage, observedCoverage].flatMap((coverage) =>
      coverage
        ? [
            [coverage[0], coverage[1]],
            [coverage[2], coverage[3]],
          ]
        : [],
    );
    return coordinates.length ? { type: "MultiPoint", coordinates } : undefined;
  }, [mapCoverage, observedCoverage]);

  function focusInputPair() {
    setFocusTarget("inputs");
    setFocusRequest((value) => value + 1);
  }

  const focusProposal = useCallback((proposalId: string) => {
    setSelected(proposalId);
    setFocusTarget("selection");
    setFocusRequest((value) => value + 1);
  }, []);

  function exportPage() {
    downloadGeoJson("mapdiff-proposals.geojson", {
      type: "FeatureCollection",
      features: items.map(
        ({ proposal_id, geometry, evidence, ...properties }) => ({
          type: "Feature",
          id: proposal_id,
          geometry,
          properties: { ...properties, evidence },
        }),
      ),
    });
  }

  function updatePair(next: Comparison) {
    setChangeType("");
    setComparison(next);
    setSelected("");
    setFocusTarget("selection");
    setOffset(0);
    setFault("");
    setNotice("");
    setPublished(undefined);
  }

  async function predict(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!mapId || !versionId || !observationId) return;
    setPending(true);
    setFault("");
    setNotice("");
    setPublished(undefined);
    setComparison({
      map: mapId,
      version: versionId,
      observation: observationId,
    });
    setNotice("Comparing the selected map and observation…");
    const controller = new AbortController();
    predictionRequest.current = controller;
    const signal = controller.signal;
    const payload = {
      map_id: mapId,
      version_id: versionId,
      observation_id: observationId,
    };
    const background =
      (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") ===
      "background";
    try {
      let result: Prediction;
      if (background) {
        let job = await mappingPost<PredictionJob>(
          `${mapdiff}/jobs`,
          payload,
          signal,
        );
        while (job.status === "queued" || job.status === "running") {
          setNotice(`Comparison ${job.status} · ${compactId(job.job_id)}`);
          await new Promise((resolve) => setTimeout(resolve, 650));
          job = await mappingFetch<PredictionJob>(
            `${mapdiff}/jobs/${pathId(job.job_id)}`,
            { signal },
          );
        }
        if (!job.result)
          throw new Error(job.error?.detail ?? "Background comparison failed.");
        result = job.result;
      } else {
        result = await mappingPost<Prediction>(
          `${mapdiff}/predict`,
          payload,
          signal,
        );
      }
      setNotice(
        `${result.proposals.length} ${result.proposals.length === 1 ? "proposal" : "proposals"} · ${result.unchanged} unchanged · ${result.skipped_features} skipped.`,
      );
      setFilter("");
      setChangeType("");
      setSelected("");
      setOffset(0);
      setView("combined");
      setRevision((value) => value + 1);
    } catch (reason) {
      if (!signal.aborted)
        setFault(
          reason instanceof Error ? reason.message : "Prediction failed.",
        );
    } finally {
      if (!signal.aborted) setPending(false);
    }
  }

  async function review(
    proposal: Proposal,
    decision: Exclude<ReviewStatus, "pending_review">,
  ) {
    setPending(true);
    setFault("");
    setNotice("");
    setComparison({
      map: proposal.map_id,
      version: proposal.map_version_id,
      observation: proposal.observation_id,
    });
    try {
      const result = await mappingPost<{
        proposal: Proposal;
        version_id: string | null;
      }>(`${geodata}/proposals/${pathId(proposal.proposal_id)}/review`, {
        decision,
      });
      setNotice(
        `Proposal ${result.proposal.review_status}${result.version_id ? ". Published a new map version." : "."}`,
      );
      if (result.version_id)
        setPublished({ mapId: proposal.map_id, versionId: result.version_id });
      setRevision((value) => value + 1);
    } catch (reason) {
      setFault(
        reason instanceof Error ? reason.message : "Review could not be saved.",
      );
    } finally {
      setPending(false);
    }
  }

  const test = metrics.data?.splits.test;
  const oracle = metrics.data?.splits.oracle_test;
  const oracleRemoval = oracle?.model.geospatial?.removed;
  const observationRow = observations.data?.items.find(
    ({ observation_id }) => observation_id === observationId,
  );
  const loadError =
    maps.error ||
    observations.error ||
    model.error ||
    snapshot.error ||
    observation.error ||
    proposals.error ||
    metrics.error;
  const canPredict = Boolean(
    snapshot.data && observation.data && currentModel?.available && !pending,
  );

  const heading = (
    <header className="mapping-heading">
      <div>
        <h2>MapDiff AI</h2>
        <p>
          Find added, removed and moved road markings by comparing a map with a
          survey.
        </p>
      </div>
      <div role="group" aria-label="MapDiff views" className={styles.modes}>
        {(
          [
            ["lab", "Model lab"],
            ["results", "Training & results"],
            ["review", "Compare maps"],
          ] as const
        ).map(([key, label]) => (
          <button
            type="button"
            key={key}
            aria-pressed={panel === key}
            disabled={pending}
            onClick={() => setPanel(key)}
          >
            {label}
          </button>
        ))}
      </div>
    </header>
  );

  if (!reviewing) {
    return (
      <section
        className={`mapping-workspace ${styles.workspace}`}
        aria-label="MapDiff AI workspace"
      >
        {heading}
        <div hidden={panel !== "lab"}>
          <ModelLab />
        </div>
        <div hidden={panel !== "results"}>
          <TrainingResults />
        </div>
      </section>
    );
  }

  return (
    <section
      className={`mapping-workspace ${styles.workspace}`}
      aria-label="MapDiff AI workspace"
    >
      {heading}
      <div className="mapping-heading">
        <div>
          <h2>Map change review</h2>
          <p>Compare a map version with a registered observation.</p>
        </div>
        <div className="mapping-heading-actions">
          {loadError && (
            <>
              <p className="mapping-message" role="alert">
                {loadError}
              </p>
              <button
                type="button"
                disabled={pending}
                onClick={() => setRefresh((value) => value + 1)}
              >
                Retry loading data
              </button>
            </>
          )}
          <Link href="/tools/geodata-engine">Open Data Ingestion Pipeline →</Link>
        </div>
      </div>
      {currentModel?.available &&
        currentModel.version !== report.model_version && (
          <p className="mapping-message" role="status">
            Map comparisons use <code>{currentModel.version}</code>. The lab and
            training results use <code>{report.model_version}</code>.
          </p>
        )}
      {(notice || fault) && (
        <p className="mapping-message" role={fault ? "alert" : "status"}>
          {fault || notice}
        </p>
      )}
      {published && (
        <div className="mapping-publication">
          <span>
            Published version <code>{compactId(published.versionId)}</code>
          </span>
          <Link
            href={simulationLink(
              published.mapId,
              published.versionId,
              snapshot.data?.coverage,
            )}
          >
            Open in Driving Simulation →
          </Link>
          <button
            type="button"
            onClick={() =>
              updatePair({
                map: published.mapId,
                version: published.versionId,
                observation: observationId ?? "",
              })
            }
          >
            Compare published version
          </button>
        </div>
      )}
      <div className={styles.layout}>
        <section
          className={`mapping-card mapping-map-card ${styles.map}`}
          aria-label="Before and after map"
        >
          <div className="mapping-card-heading">
            <h3 className="studio-heading">
              <StudioIcon name="compare" tone="violet" />
              Before and after
            </h3>
            <button
              type="button"
              disabled={!inputsFocus}
              onClick={focusInputPair}
            >
              Fit to inputs
            </button>
          </div>
          <dl className={styles.sourceStrip}>
            <div className="mapping-key-original">
              <dt>Map version</dt>
              <dd>
                <code title={versionId}>
                  {versionId ? compactId(versionId) : "—"}
                </code>
              </dd>
            </div>
            <div className="mapping-key-observation">
              <dt>Observation</dt>
              <dd>
                <code title={observationId}>
                  {observationId ? compactId(observationId) : "—"}
                </code>
              </dd>
            </div>
          </dl>
          <div
            className={`mapping-segments ${styles.layers}`}
            role="group"
            aria-label="Map layers"
          >
            {(Object.keys(labels) as View[]).map((key) => (
              <button
                key={key}
                type="button"
                aria-pressed={view === key}
                onClick={() => setView(key)}
                onKeyDown={(event) => {
                  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight")
                    return;
                  event.preventDefault();
                  const order = Object.keys(labels) as View[];
                  const step = event.key === "ArrowLeft" ? -1 : 1;
                  const next =
                    (order.indexOf(key) + step + order.length) % order.length;
                  setView(order[next]);
                  event.currentTarget.parentElement
                    ?.querySelectorAll("button")
                    [next]?.focus();
                }}
              >
                {labels[key]}
              </button>
            ))}
          </div>
          <div className={styles.mapViewport}>
            <MapView
              label="Comparison of original map, observation, and changes"
              focus={focusTarget === "inputs" ? inputsFocus : proposalFocus}
              focusRequest={focusRequest}
              cityContext={cityContext}
              onProposal={focusProposal}
              selection={selection}
              layers={layers}
            />
            <div className={styles.mapStatus}>
              <Activity
                loading={snapshot.loading || observation.loading}
                error={snapshot.error || observation.error}
              />
            </div>
          </div>
          <div
            className={`mapping-legend ${styles.legend}`}
            role="group"
            aria-label="Map legend"
          >
            {(view === "original" || view === "combined") && (
              <span className="mapping-key-original">Original</span>
            )}
            {(view === "observation" || view === "combined") && (
              <span className="mapping-key-observation">Observation</span>
            )}
            {(view === "changes" || view === "combined") &&
              classes.map((value) => (
                <span key={value} className={`mapping-key-${value}`}>
                  {value}
                </span>
              ))}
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
          className={`mapping-card ${styles.inputs}`}
          aria-label="Compare inputs"
          aria-busy={maps.loading || observations.loading}
        >
          <div className="mapping-card-heading">
            <h3 className="studio-heading">
              <StudioIcon name="layers" tone="mint" />
              Compare inputs
            </h3>
          </div>
          <form className="mapping-form" onSubmit={predict}>
            <div className="mapping-fields mapping-fields-one">
              <label>
                Map
                <select
                  value={mapId ?? ""}
                  disabled={pending}
                  onChange={(event) =>
                    updatePair({
                      map: event.target.value,
                      version: "",
                      observation: observationId ?? "",
                    })
                  }
                >
                  <option value="" disabled>
                    {maps.loading ? "Loading maps…" : "Choose a map"}
                  </option>
                  {maps.data?.items.map((item) => (
                    <option key={item.map_id}>{item.map_id}</option>
                  ))}
                </select>
              </label>
              <label>
                Observation
                <select
                  value={observationId ?? ""}
                  disabled={pending}
                  onChange={(event) =>
                    updatePair({
                      map: mapId ?? "",
                      version: versionId ?? "",
                      observation: event.target.value,
                    })
                  }
                >
                  <option value="" disabled>
                    {observations.loading
                      ? "Loading observations…"
                      : "Choose an observation"}
                  </option>
                  {observations.data?.items.map((item) => (
                    <option
                      value={item.observation_id}
                      key={item.observation_id}
                    >
                      {item.source} · {compactId(item.observation_id)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {operator ? (
              <div className="mapping-review">
                <button
                  className="mapping-primary"
                  type="submit"
                  disabled={!canPredict}
                >
                  {pending ? "Working…" : "Run comparison"}
                </button>
                <button type="submit" value="background" disabled={!canPredict}>
                  Queue comparison
                </button>
              </div>
            ) : (
              <p className="mapping-message">
                A mapping operator account can run predictions and review
                proposals.
              </p>
            )}
          </form>
          <details className={styles.inputDetail}>
            <summary>Observation provenance</summary>
            <Activity
              loading={observations.loading || observation.loading}
              error={observations.error || observation.error}
              empty="Choose an observation to inspect its provenance."
            >
              {observation.data && (
                <>
                  <ProvenanceDetails value={observation.data.provenance} />
                  {observationRow?.captured_at && (
                    <small>
                      Captured {displayTime(observationRow.captured_at)}
                    </small>
                  )}
                </>
              )}
            </Activity>
          </details>
          <details className={styles.inputDetail}>
            <summary>
              Model{" "}
              <span>
                {model.loading
                  ? "Loading…"
                  : currentModel?.available
                    ? "Ready"
                    : "Unavailable"}
              </span>
            </summary>
            <Activity
              loading={model.loading}
              error={model.error}
              empty="No model is configured."
            >
              {currentModel && (
                <>
                  <p>{currentModel.architecture}</p>
                  <code className="mapping-code">{currentModel.version}</code>
                  {!currentModel.available && (
                    <p className="mapping-message">
                      The checkpoint is unavailable.
                    </p>
                  )}
                </>
              )}
            </Activity>
          </details>
          <Activity
            error={maps.error || observations.error}
            empty={
              !maps.loading &&
              !observations.loading &&
              (!mapId || !observationId)
                ? "Ingest a map and a registered observation in Data Ingestion Pipeline."
                : undefined
            }
          />
        </section>

        <section
          className={`mapping-card ${styles.queue}`}
          aria-label="Change proposals"
        >
          <div className="mapping-card-heading">
            <h3 className="studio-heading">
              <StudioIcon name="footprints" tone="blue" />
              Change proposals
            </h3>
            <label className={styles.filter}>
              State{" "}
              <select
                value={filter}
                onChange={(event) => {
                  setFilter(event.target.value);
                  setChangeType("");
                  setOffset(0);
                  setSelected("");
                }}
              >
                <option value="">All</option>
                <option value="pending_review">Pending review</option>
                <option value="flagged">Flagged</option>
                <option value="accepted">Accepted</option>
                <option value="rejected">Rejected</option>
              </select>
            </label>
          </div>
          {!!pageItems.length && (
            <div className={styles.pageTools}>
              <label className={styles.filter}>
                This page
                <select
                  value={changeType}
                  onChange={(event) => {
                    setChangeType(event.target.value as ChangeType | "");
                    setSelected("");
                  }}
                >
                  <option value="">All changes ({pageItems.length})</option>
                  {classes.map((value) => (
                    <option key={value} value={value}>
                      {value[0].toUpperCase() + value.slice(1)} (
                      {
                        pageItems.filter((item) => item.change_type === value)
                          .length
                      }
                      )
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                disabled={!items.length}
                onClick={exportPage}
              >
                Export visible GeoJSON ({items.length})
              </button>
            </div>
          )}
          <Activity
            {...proposals}
            empty={
              changeType
                ? "No changes of this type on this page."
                : "No proposals match this comparison."
            }
          >
            {items.length ? (
              <ul className={`mapping-list ${styles.queueList}`}>
                {items.map((item) => (
                  <li key={item.proposal_id}>
                    <button
                      type="button"
                      className={`mapping-item ${styles.queueRow}`}
                      aria-pressed={selected === item.proposal_id}
                      onClick={() => focusProposal(item.proposal_id)}
                    >
                      <span className={styles.queueFeature}>
                        <strong
                          className={`mapping-change mapping-key-${item.change_type}`}
                        >
                          {item.change_type} {displayWord(item.feature_type)}
                        </strong>
                        <small title={item.feature_id}>
                          {compactId(item.feature_id)}
                        </small>
                      </span>
                      <span className={styles.queueScore}>
                        {percent(item.confidence)} <small>score</small>
                      </span>
                      <span
                        className={styles.state}
                        data-state={item.review_status}
                      >
                        {displayWord(item.review_status)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : undefined}
          </Activity>
          <Pager page={proposals.data} change={setOffset} />
        </section>

        <section
          className={`mapping-card ${styles.evidence}`}
          aria-label="Proposal evidence"
        >
          <div className="mapping-card-heading">
            <h3 className="studio-heading">
              <StudioIcon name="search" tone="amber" />
              Proposal evidence
            </h3>
            {!!items.length && (
              <div
                className={styles.sequence}
                role="group"
                aria-label="Review proposals on this page"
              >
                <button
                  type="button"
                  disabled={focusedIndex <= 0}
                  onClick={() =>
                    focusProposal(items[focusedIndex - 1].proposal_id)
                  }
                  aria-label="Previous proposal"
                >
                  ←
                </button>
                <span role="status">
                  {focusedIndex < 0 ? "—" : focusedIndex + 1} / {items.length}
                </span>
                <button
                  type="button"
                  disabled={focusedIndex === items.length - 1}
                  onClick={() =>
                    focusProposal(items[focusedIndex + 1].proposal_id)
                  }
                  aria-label="Next proposal"
                >
                  →
                </button>
              </div>
            )}
          </div>
          {focused ? (
            <ProposalEvidence
              proposal={focused}
              operator={operator}
              pending={pending}
              currentVersion={head?.version_id}
              onReview={review}
            />
          ) : (
            <p className="mapping-muted">
              Select a change on the map or in the list to inspect its geometry
              and review status.
            </p>
          )}
        </section>
      </div>

      <section
        className={`mapping-card ${styles.evaluation}`}
        aria-label="Held-out model evaluation"
      >
        <div className="mapping-card-heading">
          <h3 className="studio-heading">
            <StudioIcon name="code" tone="violet" />
            Held-out model evaluation
          </h3>
          {metrics.data && (
            <code className="mapping-tag" title={metrics.data.model_version}>
              {compactId(metrics.data.model_version)}
            </code>
          )}
        </div>
        <Activity
          loading={metrics.loading}
          error={metrics.error}
          empty="Evaluation metrics are unavailable."
        >
          {test && (
            <>
              <div className={styles.evalGrid}>
                <div>
                  <h4>Controlled geometry edits</h4>
                  <p className="mapping-muted">
                    {test.model.sample_count.toLocaleString()} city-held-out
                    vector pairs
                    {test.logs ? ` · ${test.logs} logs` : ""}
                  </p>
                  <EvaluationTable results={test} />
                </div>
                {oracle && (
                  <div>
                    <h4>Annotated crosswalk events</h4>
                    <p className="mapping-muted">
                      {oracle.model.sample_count.toLocaleString()} candidates
                      {oracle.logs ? ` · ${oracle.logs} logs` : ""} ·
                      observations reconstructed from annotations
                    </p>
                    <EvaluationTable results={oracle} />
                    {oracleRemoval && (
                      <p className={styles.evalGeometry}>
                        {oracleRemoval.correctly_classified_with_geometry}{" "}
                        removals ·{" "}
                        {oracleRemoval.mean_centroid_error_m.toFixed(2)} m mean
                        centroid error ·{" "}
                        {percent(oracleRemoval.mean_geometry_iou)} geometry IoU
                      </p>
                    )}
                  </div>
                )}
              </div>
              <p className={`mapping-muted ${styles.evalScope}`}>
                Scores cover registered vectors. Raw camera and LiDAR detection
                remain unevaluated.
              </p>
            </>
          )}
        </Activity>
      </section>
    </section>
  );
}
