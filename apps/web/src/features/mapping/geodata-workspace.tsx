"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import type { FeatureCollection, Geometry } from "geojson";
import { Activity, pageQuery, Pager, ProvenanceDetails } from "./controls";
import {
  compactId,
  displayTime,
  displayWord,
  geodata,
  mappingPost,
  pathId,
  simulationLink,
  useMappingResource,
  type ChangeType,
  type Feature,
  type Ingestion,
  type MapRow,
  type Page,
  type Provenance,
  type Snapshot,
} from "./data";
import type { MapLayer } from "./feature-map";
import { IngestForm, type Validation } from "./geodata-ingest";
import {
  DatasetCatalog,
  RunDetails,
  QualityDetails,
  RunLog,
  type Dataset,
} from "./geodata-records";
import styles from "./geodata-workspace.module.css";
import { mapFeatures, MapView } from "./map-view";

type Version = {
  version_id: string;
  ingestion_id?: string;
  coverage: Snapshot["coverage"];
  restored_from_version_id?: string;
  parent_version_id: string | null;
  feature_count: number;
  created_at: string;
  operation: string;
  provenance: Provenance;
};

type VersionChange = { feature_id: string; change_type: ChangeType };
type ChangeMarker = VersionChange & { geometry: Geometry };

type Runtime = {
  status: string;
  etl_engine?: string;
  spark_version?: string;
  postgis?: string;
};

function versionLabel(version: Version, head?: string) {
  return `${compactId(version.version_id)} · ${displayWord(version.operation)}${version.version_id === head ? " · Current" : ""}`;
}

export default function GeoDataWorkspace({ operator }: { operator: boolean }) {
  const [identified, identify] = useState("");
  const [viewport, setViewport] = useState("");
  const [validationOffset, setValidationOffset] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [mapId, setMapId] = useState("");
  const [versionId, setVersionId] = useState("");
  const [compareId, setCompareId] = useState("");
  const [changeOffset, setChangeOffset] = useState(0);
  const [focusedChange, setFocusedChange] = useState<{ id: string }>();
  const [cityContext, setCityContext] = useState(false);
  const mapFrame = useRef<HTMLDivElement>(null);
  const [layersVisible, setLayersVisible] = useState({
    original: true,
    observation: false,
    changes: true,
  });
  const [ingestionId, setIngestionId] = useState("");
  const [lastIngestion, setLastIngestion] = useState<Ingestion>();
  const [datasetOffset, setDatasetOffset] = useState(0);
  const [runOffset, setRunOffset] = useState(0);
  const [bounds, setBounds] = useState("");
  const [spatialQuery, setSpatialQuery] = useState("");
  const [message, setMessage] = useState("");
  const [fault, setFault] = useState("");
  const [rollingBack, setRollingBack] = useState(false);

  const validations = useMappingResource<
    Page<{
      id: string;
      created_at: string;
      summary: Validation;
      version_id?: string;
      observation_id?: string;
    }>
  >(`${geodata}/validations?${pageQuery(validationOffset)}`, refresh);
  const runtime = useMappingResource<Runtime>(`${geodata}/health`, refresh);
  const datasets = useMappingResource<Page<Dataset>>(
    `${geodata}/datasets?${pageQuery(datasetOffset)}`,
    refresh,
  );
  const runs = useMappingResource<Page<Ingestion>>(
    `${geodata}/ingestions?${pageQuery(runOffset)}`,
    refresh,
  );
  const maps = useMappingResource<Page<MapRow>>(
    `${geodata}/maps?limit=500`,
    refresh,
  );
  const head =
    maps.data?.items.find((value) => value.map_id === mapId) ??
    maps.data?.items[0];
  const selection =
    head?.map_id === mapId && versionId ? versionId : head?.version_id;
  const mapPath = head ? `${geodata}/maps/${pathId(head.map_id)}` : null;
  const versions = useMappingResource<Page<Version>>(
    mapPath ? `${mapPath}/versions?limit=500` : null,
    refresh,
  );
  const selectedVersion = versions.data?.items.find(
    (item) => item.version_id === selection,
  );
  const comparisonActive = Boolean(
    mapPath && selection && compareId && selection !== compareId,
  );
  const comparisonSnapshot = useMappingResource<Page<Feature>>(
    comparisonActive
      ? `${geodata}/features?map_id=${pathId(head!.map_id)}&version_id=${pathId(compareId)}&limit=500`
      : null,
    refresh,
  );
  const comparison = useMappingResource<
    Page<ChangeMarker> & { counts?: Record<string, number> }
  >(
    comparisonActive && selection
      ? `${mapPath}/compare?include_geometry=true&${new URLSearchParams({ before_version_id: compareId, after_version_id: selection })}&${pageQuery(changeOffset)}`
      : null,
    refresh,
  );
  const [featurePage, setFeaturePage] = useState({ key: "", offset: 0 });
  const pageKey = JSON.stringify([selection, spatialQuery]);
  const featureOffset = featurePage.key === pageKey ? featurePage.offset : 0;
  const search = useMappingResource<Page<Feature>>(
    head && selection
      ? `${geodata}/features?${new URLSearchParams({ map_id: head.map_id, version_id: selection, ...(spatialQuery ? { bbox: spatialQuery } : {}), offset: String(featureOffset), limit: spatialQuery ? "100" : "500" })}`
      : null,
    refresh,
  );
  const features = search.data?.items;
  const inspected = features?.find((f) => f.id === identified);
  const versionRun = useMappingResource<Ingestion>(
    selectedVersion?.ingestion_id
      ? geodata + "/ingestions/" + pathId(selectedVersion.ingestion_id)
      : null,
  );
  const collection = useMemo(() => mapFeatures(features), [features]);
  const earlier = useMemo(
    () => mapFeatures(comparisonSnapshot.data?.items),
    [comparisonSnapshot.data],
  );
  const markers = useMemo(
    () => comparison.data?.items ?? [],
    [comparison.data],
  );
  const changed = useMemo<FeatureCollection>(
    () => ({
      type: "FeatureCollection",
      features: markers.map(({ feature_id, change_type, geometry }) => ({
        type: "Feature",
        id: feature_id,
        geometry,
        properties: { change_type },
      })),
    }),
    [markers],
  );
  const mapLayers = useMemo<MapLayer[]>(
    () => [
      {
        id: "original",
        data: collection,
        visible: !comparisonActive || layersVisible.original,
      },
      {
        id: "observation",
        data: earlier,
        visible: comparisonActive && layersVisible.observation,
      },
      {
        id: "changes",
        data: changed,
        visible: comparisonActive && layersVisible.changes,
      },
    ],
    [collection, earlier, changed, comparisonActive, layersVisible],
  );
  const focus = useMemo(() => {
    const match = markers.find((item) => item.feature_id === focusedChange?.id);
    return match && { ...match.geometry };
  }, [markers, focusedChange]);

  const selectedRunId = ingestionId || runs.data?.items[0]?.id || "";
  const cachedRun =
    lastIngestion?.id === selectedRunId
      ? lastIngestion
      : runs.data?.items.find((item) => item.id === selectedRunId);
  const run = useMappingResource<Ingestion>(
    selectedRunId && !cachedRun
      ? `${geodata}/ingestions/${pathId(selectedRunId)}`
      : null,
    refresh,
  );
  const activeRun = cachedRun ?? run.data;
  const changeRefresh = () => setRefresh((value) => value + 1);

  function chooseVersion(value: string) {
    setMapId(head?.map_id ?? "");
    setVersionId(value);
    if (compareId === value) setCompareId("");
    setChangeOffset(0);
    setFocusedChange(undefined);
  }

  function chooseComparison(value: string) {
    setCompareId(value);
    setChangeOffset(0);
    setFocusedChange(undefined);
  }

  function afterIngest(result: Ingestion) {
    setIngestionId(result.id);
    setLastIngestion(result);
    setRunOffset(0);
    if (result.map_id && result.version_id) {
      setMapId(result.map_id);
      setVersionId(result.version_id);
      chooseComparison("");
      setSpatialQuery("");
      setBounds("");
    }
    setFault("");
    changeRefresh();
  }

  async function restore() {
    if (!mapPath || !head || !selection) return;
    setFault("");
    if (
      !window.confirm(
        "Restore " +
          selection +
          " as a new version of " +
          head.map_id +
          "? Current head " +
          head.version_id +
          " will remain in history.",
      )
    )
      return;
    setRollingBack(true);
    try {
      await mappingPost(`${mapPath}/rollback`, {
        version_id: selection,
        expected_version_id: head.version_id,
      });
      setVersionId("");
      chooseComparison("");
      setMessage("Restored the selected contents as a new map version.");
      changeRefresh();
    } catch (reason) {
      changeRefresh();
      setFault(reason instanceof Error ? reason.message : "Rollback failed.");
    } finally {
      setRollingBack(false);
    }
  }

  return (
    <section
      className={`mapping-workspace ${styles.workspace}`}
      aria-label="GeoData Engine workspace"
    >
      <header className={styles.heading}>
        <div>
          <h2>Data Engineering</h2>
          <p>Import, validate, and version geospatial datasets.</p>
        </div>
        <div className={styles.headerActions}>
          {runtime.data?.etl_engine === "pyspark" && (
            <span className={styles.runtime} data-status={runtime.data.status}>
              PySpark {runtime.data.spark_version}
            </span>
          )}
          <Link href="/tools/mapdiff-ai" className={styles.workspaceLink}>
            Open MapDiff AI <span aria-hidden="true">↗</span>
          </Link>
        </div>
      </header>
      <div className={styles.toolbar}>
        <nav className={styles.sectionLinks} aria-label="GeoData sections">
          <a href="#geodata-map">Explore</a>
          <a href="#geodata-ingest">Import</a>
          <a href="#geodata-runs">History</a>
        </nav>
        <dl className={styles.totals}>
          <div>
            <dt>Maps</dt>
            <dd>{maps.data?.total.toLocaleString() ?? "—"}</dd>
          </div>
          <div>
            <dt>Datasets</dt>
            <dd>{datasets.data?.total.toLocaleString() ?? "—"}</dd>
          </div>
          <div>
            <dt>Runs</dt>
            <dd>{runs.data?.total.toLocaleString() ?? "—"}</dd>
          </div>
        </dl>
      </div>
      {runtime.error && (
        <div className={styles.serviceNotice} role="alert">
          <div>
            <strong>GeoData service unavailable</strong>
            <p>{runtime.error}</p>
          </div>
          <button type="button" onClick={changeRefresh}>
            Retry connection
          </button>
        </div>
      )}
      <div className={styles.workbench}>
        <div className={styles.mapColumn}>
          <section
            className={`mapping-map-card ${styles.panel} ${styles.mapPanel}`}
            aria-label="Map version preview"
            id="geodata-map"
          >
            <div className={`mapping-card-heading ${styles.panelHeading}`}>
              <h3>Map preview</h3>
              <span className="mapping-tag">OGC:CRS84</span>
            </div>
            <div className={`mapping-fields ${styles.mapFields}`}>
              <label>
                Map
                <select
                  value={head?.map_id ?? ""}
                  disabled={!maps.data?.items.length}
                  onChange={(event) => {
                    setMapId(event.target.value);
                    setVersionId("");
                    chooseComparison("");
                    setSpatialQuery("");
                    setBounds("");
                  }}
                >
                  <option value="" disabled>
                    Choose a map
                  </option>
                  {maps.data?.items.map((item) => (
                    <option key={item.map_id}>{item.map_id}</option>
                  ))}
                </select>
              </label>
              <label>
                Version
                <select
                  value={selection ?? ""}
                  disabled={!versions.data?.items.length}
                  onChange={(event) => chooseVersion(event.target.value)}
                >
                  <option value="" disabled>
                    Choose a version
                  </option>
                  {versions.data?.items.map((item) => (
                    <option key={item.version_id} value={item.version_id}>
                      {versionLabel(item, head?.version_id)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Compare with
                <select
                  value={compareId}
                  disabled={(versions.data?.items.length ?? 0) < 2}
                  onChange={(event) => chooseComparison(event.target.value)}
                >
                  <option value="">No comparison</option>
                  {versions.data?.items
                    .filter((item) => item.version_id !== selection)
                    .map((item) => (
                      <option key={item.version_id} value={item.version_id}>
                        {versionLabel(item, head?.version_id)}
                      </option>
                    ))}
                </select>
              </label>
            </div>
            {!head && maps.data?.total === 0 && (
              <div className={styles.review}>
                <h4>Start a versioned map</h4>
                <p>
                  Import GeoJSON or spatial CSV, review checks and publish when
                  ready. Observations stay separate.
                </p>
                {operator && <a href="#geodata-ingest">Import a dataset</a>}
                <a
                  download="survey.csv"
                  href="data:text/csv,id%2Cfeature_type%2Clongitude%2Clatitude%0A001%2Cbridge%2C-83.74%2C42.28"
                >
                  Download synthetic survey CSV
                </a>
              </div>
            )}
            <div ref={mapFrame} className={styles.mapViewport}>
              <MapView
                label="Map snapshot"
                onIdentify={identify}
                onBounds={setViewport}
                selection={{ original: inspected?.id }}
                layers={mapLayers}
                focus={focus}
                cityContext={cityContext}
              />
            </div>
            <div className={`mapping-map-footer ${styles.mapFooter}`}>
              <span role="status">
                {maps.loading || search.loading
                  ? "Loading map data…"
                  : head
                    ? `${features?.length ?? 0}${search.data && search.data.total > search.data.items.length ? " of " + search.data.total : ""} feature${(search.data?.total ?? 0) === 1 ? "" : "s"} shown`
                    : "Basemap preview"}
              </span>
              <div className={styles.mapActions}>
                <label className="mapping-check">
                  <input
                    type="checkbox"
                    checked={cityContext}
                    onChange={(event) => setCityContext(event.target.checked)}
                  />
                  City details
                </label>
                {head && selectedVersion && (
                  <Link
                    href={simulationLink(
                      head.map_id,
                      selectedVersion.version_id,
                      selectedVersion.coverage,
                    )}
                  >
                    Open in Driving Simulation →
                  </Link>
                )}
              </div>
            </div>
            {(versions.error ||
              (maps.error && maps.error !== runtime.error)) && (
              <Activity error={versions.error || maps.error} />
            )}
            <Pager
              page={search.data}
              change={(offset) => setFeaturePage({ offset, key: pageKey })}
            />
            {comparisonSnapshot.data && (
              <p className={styles.hint}>
                Earlier layer · {comparisonSnapshot.data.items.length} of{" "}
                {comparisonSnapshot.data.total} features. Change counts cover
                both full versions.
              </p>
            )}
            {search.error && <p role="alert">{search.error}</p>}
            {head && !search.loading && features?.length === 0 && (
              <p className={styles.hint}>
                No features match this view. Try clearing bounds.
              </p>
            )}
            {comparisonActive && (
              <div
                className={styles.layerBar}
                aria-label="Comparison map layers"
              >
                <label className="mapping-check mapping-key-original">
                  <input
                    type="checkbox"
                    checked={layersVisible.original}
                    onChange={(event) =>
                      setLayersVisible({
                        ...layersVisible,
                        original: event.target.checked,
                      })
                    }
                  />
                  Selected version
                </label>
                <label className="mapping-check mapping-key-observation">
                  <input
                    type="checkbox"
                    checked={layersVisible.observation}
                    onChange={(event) =>
                      setLayersVisible({
                        ...layersVisible,
                        observation: event.target.checked,
                      })
                    }
                  />
                  Comparison version
                </label>
                <label className="mapping-check">
                  <input
                    type="checkbox"
                    checked={layersVisible.changes}
                    onChange={(event) =>
                      setLayersVisible({
                        ...layersVisible,
                        changes: event.target.checked,
                      })
                    }
                  />
                  Show changes
                </label>
                {!!comparison.data?.total && (
                  <div
                    className={`mapping-legend ${styles.layerLegend}`}
                    aria-label="Change colors"
                  >
                    <span className="mapping-key-added">Added</span>
                    <span className="mapping-key-removed">Removed</span>
                    <span className="mapping-key-modified">Modified</span>
                  </div>
                )}
              </div>
            )}
            {head && selection && (
              <form
                className="mapping-spatial-filter"
                onSubmit={(event) => {
                  event.preventDefault();
                  setSpatialQuery(bounds.trim());
                }}
              >
                <label>
                  Spatial filter
                  <input
                    value={bounds}
                    onChange={(event) => setBounds(event.target.value)}
                    placeholder="west,south,east,north"
                  />
                </label>
                <button type="submit">Apply bounds</button>
                <button
                  type="button"
                  disabled={!viewport}
                  onClick={() => {
                    setBounds(viewport);
                    setSpatialQuery(viewport);
                  }}
                >
                  Use visible area
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBounds("");
                    setSpatialQuery("");
                  }}
                >
                  Clear
                </button>
              </form>
            )}
            {selectedVersion && (
              <div className={styles.review}>
                <p>
                  Active version · {selectedVersion.version_id} ·{" "}
                  {selectedVersion.feature_count} total
                </p>
                <label>
                  Inspect feature
                  <select
                    value={inspected?.id ?? ""}
                    onChange={(e) => identify(e.target.value)}
                  >
                    <option value="">Choose a feature or click the map</option>
                    {features?.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.id} · {f.feature_type}
                      </option>
                    ))}
                  </select>
                </label>
                {inspected && (
                  <>
                    <p>
                      {versionRun.data?.dataset_id ?? head?.map_id} ·{" "}
                      {inspected.id} · {inspected.geometry.type} ·{" "}
                      {selectedVersion.provenance.source}
                    </p>
                    {versionRun.data && (
                      <p>
                        {versionRun.data.quality.valid_count} valid ·{" "}
                        {versionRun.data.quality.issue_count ??
                          versionRun.data.quality.issues.length}{" "}
                        run findings ·{" "}
                        <a
                          href="#geodata-runs"
                          onClick={() => setIngestionId(versionRun.data!.id)}
                        >
                          Inspect run
                        </a>
                      </p>
                    )}
                    <pre>{JSON.stringify(inspected.properties, null, 2)}</pre>
                  </>
                )}
              </div>
            )}
            {spatialQuery && (
              <Activity loading={search.loading} error={search.error}>
                {search.data && (
                  <p className="mapping-message">
                    Showing {search.data.items.length} of {search.data.total}{" "}
                    {search.data.total === 1 ? "feature" : "features"} in
                    bounds.
                  </p>
                )}
              </Activity>
            )}
          </section>
          {head && selectedVersion && (
            <section className={styles.panel} aria-label="Map version history">
              <div className={`mapping-card-heading ${styles.panelHeading}`}>
                <h3>Map version history</h3>
                {operator && head && selection !== head.version_id && (
                  <button
                    type="button"
                    disabled={rollingBack}
                    onClick={restore}
                  >
                    {rollingBack
                      ? "Restoring…"
                      : "Restore selected as new version"}
                  </button>
                )}
              </div>
              {(message || fault) && (
                <p
                  className="mapping-message"
                  role={fault ? "alert" : "status"}
                >
                  {fault || message}
                </p>
              )}
              <div className={styles.versionMeta}>
                <ProvenanceDetails value={selectedVersion.provenance} />
                {selectedVersion?.parent_version_id && (
                  <p>
                    Parent{" "}
                    <code title={selectedVersion.parent_version_id}>
                      {compactId(selectedVersion.parent_version_id)}
                    </code>
                  </p>
                )}
              </div>
              {comparisonActive && (
                <section
                  className={styles.comparison}
                  aria-label="Version comparison"
                >
                  <h4>Version comparison</h4>
                  <p className={styles.comparisonRange}>
                    <span>
                      Before{" "}
                      <code title={compareId}>{compactId(compareId)}</code>
                    </span>
                    <span>
                      After{" "}
                      <code title={selection}>
                        {selection && compactId(selection)}
                      </code>
                    </span>
                  </p>
                  <Activity
                    loading={comparison.loading || comparisonSnapshot.loading}
                    error={comparison.error || comparisonSnapshot.error}
                  >
                    {comparison.data?.counts && (
                      <p className={styles.hint}>
                        {Object.entries(comparison.data.counts)
                          .map(([key, n]) => n + " " + key)
                          .join(" · ")}
                        . Changes include type, attributes, shape or line
                        direction. Polygon ring order is ignored.
                      </p>
                    )}
                    {comparison.data?.total === 0 && (
                      <p className="mapping-message">
                        No feature changes between these versions.
                      </p>
                    )}
                    {!!comparison.data?.items.length && (
                      <>
                        <p className={styles.comparisonHint}>
                          {comparison.data.total.toLocaleString()} changed
                          features. The map highlights the results on this page.
                          {spatialQuery &&
                            " Changes span both complete versions."}
                        </p>
                        <div className={styles.tableWrap}>
                          <table
                            className={styles.table}
                            aria-label="Changed features"
                          >
                            <thead>
                              <tr>
                                <th scope="col">Feature</th>
                                <th scope="col">Change</th>
                              </tr>
                            </thead>
                            <tbody>
                              {comparison.data.items.map((item) => (
                                <tr
                                  key={item.feature_id}
                                  data-selected={
                                    focusedChange?.id === item.feature_id
                                  }
                                >
                                  <th scope="row">
                                    <button
                                      type="button"
                                      className={styles.rowButton}
                                      aria-label={`Locate ${item.feature_id} on map`}
                                      aria-pressed={
                                        focusedChange?.id === item.feature_id
                                      }
                                      onClick={() => {
                                        setFocusedChange({
                                          id: item.feature_id,
                                        });
                                        mapFrame.current?.scrollIntoView({
                                          block: "nearest",
                                        });
                                      }}
                                    >
                                      {item.feature_id}
                                    </button>
                                  </th>
                                  <td>
                                    <span
                                      className={`mapping-change mapping-key-${item.change_type}`}
                                    >
                                      {item.change_type}
                                    </span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                        <Pager
                          page={comparison.data}
                          change={(offset) => {
                            setChangeOffset(offset);
                            setFocusedChange(undefined);
                          }}
                        />
                      </>
                    )}
                  </Activity>
                </section>
              )}
              <div className={styles.tableWrap}>
                <table className={styles.table} aria-label="Published versions">
                  <thead>
                    <tr>
                      <th scope="col">Version</th>
                      <th scope="col">Operation</th>
                      <th scope="col">Features</th>
                      <th scope="col">Created</th>
                    </tr>
                  </thead>
                  <tbody>
                    {versions.data?.items.map((item) => (
                      <tr
                        key={item.version_id}
                        data-selected={selection === item.version_id}
                      >
                        <th scope="row">
                          <button
                            type="button"
                            title={item.version_id}
                            className={styles.rowButton}
                            aria-pressed={selection === item.version_id}
                            onClick={() => chooseVersion(item.version_id)}
                          >
                            {compactId(item.version_id)}
                          </button>
                          {item.version_id === head?.version_id && (
                            <span className={styles.cellDetail}>Current</span>
                          )}
                        </th>
                        <td>
                          {displayWord(item.operation)}
                          <span className={styles.cellDetail}>
                            {item.provenance.source}
                          </span>
                          {item.ingestion_id && (
                            <a
                              href="#geodata-runs"
                              onClick={() => setIngestionId(item.ingestion_id!)}
                            >
                              View import
                            </a>
                          )}
                          {item.restored_from_version_id && (
                            <span>
                              {" "}
                              from {compactId(item.restored_from_version_id)}
                            </span>
                          )}
                        </td>
                        <td className={styles.number}>
                          {item.feature_count.toLocaleString()}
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
            </section>
          )}
        </div>
        <aside className={styles.rail} aria-label="Ingestion operations">
          <section
            className={styles.panel}
            aria-label="Ingestion pipeline"
            id="geodata-ingest"
          >
            <div className={`mapping-card-heading ${styles.panelHeading}`}>
              <h3>Import dataset</h3>
            </div>
            {operator ? (
              <IngestForm
                maps={maps.data?.items ?? []}
                refresh={changeRefresh}
                completed={afterIngest}
              />
            ) : (
              <p className={styles.hint}>
                A mapping operator account can create ingestion runs.
              </p>
            )}
            {lastIngestion && (
              <div className={styles.ingestResult} role="status">
                <span>Ingestion {lastIngestion.status}.</span>
                <span className="mapping-code">
                  {lastIngestion.observation_id || lastIngestion.version_id}
                </span>
                <a
                  href="#geodata-runs"
                  onClick={() => setIngestionId(lastIngestion.id)}
                >
                  View run <span aria-hidden="true">↓</span>
                </a>
              </div>
            )}
          </section>
        </aside>
      </div>
      <div className={styles.records}>
        <DatasetCatalog
          {...datasets}
          refresh={changeRefresh}
          page={setDatasetOffset}
        />
        <section
          className={styles.panel}
          aria-label="Ingestion history and quality"
          id="geodata-runs"
        >
          <div className={`mapping-card-heading ${styles.panelHeading}`}>
            <h3>History</h3>
          </div>
          <details className={styles.review}>
            <summary>
              Validation reports ({validations.data?.total ?? "…"})
            </summary>
            <Activity loading={validations.loading} error={validations.error}>
              {validations.data?.items.map((item) => (
                <details key={item.id}>
                  <summary>
                    {item.summary.dataset_id} · {item.summary.status} ·{" "}
                    {displayTime(item.created_at)}
                  </summary>
                  <p>
                    {item.id} ·{" "}
                    {item.version_id ||
                      item.observation_id ||
                      "No matching publication"}
                  </p>
                  <QualityDetails quality={item.summary.quality} />
                </details>
              ))}
              <Pager page={validations.data} change={setValidationOffset} />
            </Activity>
          </details>
          <h4>Published imports, observations and failed runs</h4>
          <RunLog
            {...runs}
            selection={selectedRunId}
            select={setIngestionId}
            page={setRunOffset}
          />
          <Activity loading={run.loading} error={run.error}>
            {activeRun && <RunDetails value={activeRun} />}
          </Activity>
        </section>
      </div>
    </section>
  );
}
