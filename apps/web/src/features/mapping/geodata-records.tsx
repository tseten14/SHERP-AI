import { Activity, Pager, ProvenanceDetails } from "./controls";
import {
  displayTime,
  displayWord,
  type Ingestion,
  type Page,
  type Provenance,
  type Quality,
} from "./data";
import styles from "./geodata-workspace.module.css";

export type Dataset = {
  dataset_id: string;
  format: string;
  purpose: string;
  provenance: Provenance;
  last_ingestion_at: string;
};

type Resource<T> = { data?: T; loading: boolean; error?: string };
type Issue = {
  severity: string;
  code: string;
  message: string;
  correction?: string;
  row?: number | null;
  feature_id?: string | null;
};

function formatName(value: string) {
  return value === "geojson"
    ? "GeoJSON"
    : value === "csv"
      ? "CSV"
      : displayWord(value);
}

function isIssue(value: unknown): value is Issue {
  if (!value || typeof value !== "object") return false;
  const issue = value as Partial<Issue>;
  return (
    typeof issue.code === "string" &&
    typeof issue.message === "string" &&
    typeof issue.severity === "string"
  );
}

export function DatasetCatalog({
  data,
  loading,
  error,
  page,
  refresh,
}: Resource<Page<Dataset>> & {
  page: (offset: number) => void;
  refresh: () => void;
}) {
  return (
    <section
      className={styles.panel}
      aria-label="Dataset catalog"
      id="geodata-datasets"
    >
      <div className={`mapping-card-heading ${styles.panelHeading}`}>
        <h3>Dataset catalog</h3>
        <button type="button" onClick={refresh}>
          Refresh
        </button>
      </div>
      <Activity
        loading={loading}
        error={error}
        empty="No datasets have been ingested."
      >
        {data?.items.length ? (
          <div className={styles.tableWrap}>
            <table className={styles.table} aria-label="Ingested datasets">
              <thead>
                <tr>
                  <th scope="col">Dataset and provenance</th>
                  <th scope="col">Input</th>
                  <th scope="col">Last ingestion</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((item) => (
                  <tr key={item.dataset_id}>
                    <th scope="row">
                      <details>
                        <summary>
                          <strong>{item.dataset_id}</strong>
                        </summary>
                        <ProvenanceDetails value={item.provenance} />
                      </details>
                    </th>
                    <td>
                      <strong>{formatName(item.format)}</strong>
                      <span className={styles.cellDetail}>
                        {displayWord(item.purpose)}
                      </span>
                    </td>
                    <td>
                      <time dateTime={item.last_ingestion_at}>
                        {displayTime(item.last_ingestion_at)}
                      </time>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : undefined}
      </Activity>
      <Pager page={data} change={page} />
    </section>
  );
}

export function RunLog({
  data,
  loading,
  error,
  selection,
  select,
  page,
}: Resource<Page<Ingestion>> & {
  selection: string;
  select: (id: string) => void;
  page: (offset: number) => void;
}) {
  return (
    <>
      <Activity
        loading={loading}
        error={error}
        empty="No ingestion runs recorded."
      >
        {data?.items.length ? (
          <div className={styles.tableWrap}>
            <table className={styles.table} aria-label="Ingestion runs">
              <thead>
                <tr>
                  <th scope="col">Dataset</th>
                  <th scope="col">Status</th>
                  <th scope="col">Recorded</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((item) => (
                  <tr key={item.id} data-selected={selection === item.id}>
                    <th scope="row">
                      <button
                        type="button"
                        className={styles.rowButton}
                        aria-pressed={selection === item.id}
                        onClick={() => select(item.id)}
                      >
                        {item.dataset_id}
                      </button>
                    </th>
                    <td>
                      <span className={styles.status} data-status={item.status}>
                        {displayWord(item.status)}
                      </span>
                    </td>
                    <td>
                      <time dateTime={item.created_at}>
                        {displayTime(item.created_at)}
                      </time>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : undefined}
      </Activity>
      <Pager page={data} change={page} />
    </>
  );
}

export function PipelineProfile({ quality }: { quality: Quality }) {
  const metrics = quality.metrics;
  const profile = metrics?.profile;
  if (!metrics || !profile) return null;
  const types = Object.entries(profile.feature_types).sort(
    (a, b) => b[1] - a[1],
  );
  const extra = profile.distinct_types - types.length;
  const ms = (value: number | undefined) =>
    value === 0 ? "<1 ms" : value + " ms";
  return (
    <section className={styles.profile} aria-label="Processing summary">
      <strong>
        PySpark · {metrics.partitions}{" "}
        {metrics.partitions === 1 ? "partition" : "partitions"}
      </strong>
      <p>
        Read {ms(metrics.parse_ms)} · Transform {ms(metrics.transform_ms)}
        {metrics.load_ms !== undefined && <> · Load {ms(metrics.load_ms)}</>}
      </p>
      {!!types.length && (
        <p>
          Valid features by type ·{" "}
          {types
            .map(
              ([name, count]) =>
                displayWord(name) + " (" + count.toLocaleString() + ")",
            )
            .join(", ")}
          {extra > 0 && " and " + extra + " more types"}
        </p>
      )}
      {!!quality.rejected_count && (
        <p>
          Resolve the errors and validate again. No features from this batch
          were published.
        </p>
      )}
    </section>
  );
}

export function QualityDetails({ quality }: { quality: Quality }) {
  const priority = (issue: unknown) =>
    isIssue(issue) && issue.severity === "error" ? 0 : 1;
  const findings = [...quality.issues].sort(
    (a, b) => priority(a) - priority(b),
  );
  const errorCount =
    "error_count" in quality && typeof quality.error_count === "number"
      ? quality.error_count
      : undefined;
  return (
    <>
      <dl className={styles.quality}>
        <div>
          <dt>Input</dt>
          <dd>{quality.input_count.toLocaleString()}</dd>
        </div>
        <div>
          <dt>Valid</dt>
          <dd>{quality.valid_count.toLocaleString()}</dd>
        </div>
        <div>
          <dt>Duplicates</dt>
          <dd>{quality.duplicate_count.toLocaleString()}</dd>
        </div>
        {errorCount !== undefined && (
          <div>
            <dt>Errors</dt>
            <dd>{errorCount.toLocaleString()}</dd>
          </div>
        )}
      </dl>
      <PipelineProfile quality={quality} />
      {!!quality.issue_count && (
        <p className={styles.hint}>
          Rejected {quality.rejected_count} · Repaired {quality.repaired_count}{" "}
          ·{" "}
          {quality.issues.length < quality.issue_count
            ? "Limited report · Findings"
            : "Findings"}{" "}
          {quality.issues.length} of {quality.issue_count}
        </p>
      )}
      {quality.metrics && (
        <details className={styles.metadata}>
          <summary>Processing and source metadata</summary>
          <pre>{JSON.stringify(quality.metrics, null, 2)}</pre>
        </details>
      )}
      {quality.issues.length ? (
        <div className={`${styles.tableWrap} ${styles.findings}`}>
          <table className={styles.table} aria-label="Quality findings">
            <thead>
              <tr>
                <th scope="col">Record</th>
                <th scope="col">Finding</th>
              </tr>
            </thead>
            <tbody>
              {findings.map((issue, index) =>
                isIssue(issue) ? (
                  <tr key={index}>
                    <td>
                      {issue.row == null ? "Batch" : `Row ${issue.row}`}
                      {issue.feature_id && (
                        <span className={styles.cellDetail}>
                          {issue.feature_id}
                        </span>
                      )}
                    </td>
                    <td>
                      <span
                        className={styles.status}
                        data-status={issue.severity}
                      >
                        {issue.severity}
                      </span>{" "}
                      <code>{issue.code}</code>
                      <span className={styles.cellDetail}>
                        {issue.message} {issue.correction}
                      </span>
                    </td>
                  </tr>
                ) : (
                  <tr key={index}>
                    <td>Batch</td>
                    <td>
                      <code>{JSON.stringify(issue)}</code>
                    </td>
                  </tr>
                ),
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <p className={styles.hint}>No quality issues reported.</p>
      )}
    </>
  );
}

export function RunDetails({ value }: { value: Ingestion }) {
  return (
    <div className={styles.runDetails}>
      <div className={styles.runTitle}>
        <h4>{value.dataset_id}</h4>
        <span className={styles.status} data-status={value.status}>
          {displayWord(value.status)}
        </span>
      </div>
      <dl className="mapping-details">
        <div>
          <dt>Run ID</dt>
          <dd className="mapping-code">{value.id}</dd>
        </div>
        <div>
          <dt>Input</dt>
          <dd>
            {formatName(value.format)} · {displayWord(value.purpose)}
          </dd>
        </div>
        <div>
          <dt>Source CRS</dt>
          <dd>{value.source_crs || "Unknown"}</dd>
        </div>
        <div>
          <dt>SHA-256</dt>
          <dd className="mapping-code">{value.sha256}</dd>
        </div>
        {value.map_id && (
          <div>
            <dt>Map</dt>
            <dd>{value.map_id}</dd>
          </div>
        )}
        {value.version_id && (
          <div>
            <dt>Version</dt>
            <dd className="mapping-code">{value.version_id}</dd>
          </div>
        )}
        {value.observation_id && (
          <div>
            <dt>Observation</dt>
            <dd className="mapping-code">{value.observation_id}</dd>
          </div>
        )}
      </dl>
      <QualityDetails quality={value.quality} />
    </div>
  );
}
