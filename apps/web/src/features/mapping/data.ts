"use client";

import { useEffect, useState } from "react";
import type { Geometry } from "geojson";

export const geodata = "/api/geodata/v1";
export const mapdiff = "/api/mapdiff/v1";
export const PAGE_SIZE = 12;
export type BBox = [number, number, number, number];
export type Provenance = {
  source: string;
  source_url?: string | null;
  license?: string | null;
  source_version?: string | null;
};
export type Feature = {
  id: string;
  feature_type: string;
  geometry: Geometry;
  properties: Record<string, unknown>;
};
export type MapRow = {
  map_id: string;
  version_id: string;
  coverage: BBox | null;
  feature_count: number;
  updated_at: string;
  provenance: Provenance;
};
export type ObservationRow = {
  observation_id: string;
  source: string;
  coverage: BBox | null;
  feature_count: number;
  captured_at: string | null;
  provenance: Provenance;
};
export type Snapshot = {
  map_id: string;
  version_id: string;
  coverage: BBox | null;
  features: Feature[];
  provenance: Provenance;
};
export type Observation = {
  observation_id: string;
  coverage: BBox | null;
  features: Feature[];
  provenance: Provenance;
  quality: Record<string, unknown>;
};
export type ReviewStatus =
  "pending_review" | "accepted" | "rejected" | "flagged";
export type ChangeType = "added" | "removed" | "modified";
export type Proposal = {
  proposal_id: string;
  map_id: string;
  map_version_id: string;
  observation_id: string;
  feature_id: string;
  feature_type: string;
  change_type: ChangeType;
  geometry: Geometry;
  confidence: number;
  evidence: Record<string, unknown>;
  model_version: string;
  review_status: ReviewStatus;
};
export type Page<T> = {
  items: T[];
  limit: number;
  offset: number;
  total: number;
};
export type Quality = {
  input_count: number;
  valid_count: number;
  duplicate_count: number;
  issues: unknown[];
  metrics?: Record<string, unknown> & {
    spark_version?: string;
    partitions?: number;
    parse_ms?: number;
    transform_ms?: number;
    load_ms?: number;
    categories?: Record<string, number>;
    profile?: {
      output_crs: string;
      bounds: BBox | null;
      geometry_counts: Record<string, number>;
      feature_types: Record<string, number>;
      distinct_types: number;
      positions_checked: number;
    };
  };
  issue_count?: number;
  rejected_count?: number;
  repaired_count?: number;
};
export type Ingestion = {
  id: string;
  dataset_id: string;
  format: string;
  purpose: string;
  status: string;
  created_at: string;
  source_crs: string;
  sha256: string;
  map_id: string | null;
  version_id: string | null;
  observation_id: string | null;
  quality: Quality;
};
export const pathId = encodeURIComponent;
export const compactId = (value: string) =>
  value.length > 22 ? `${value.slice(0, 10)}…${value.slice(-6)}` : value;
export const displayTime = (value: string | null) =>
  value ? new Date(value).toLocaleString() : "Unknown";
export const displayWord = (value: string) => value.replaceAll("_", " ");
export const percent = (value: number) => `${(value * 100).toFixed(1)}%`;

export function safeLink(value: string | null | undefined) {
  try {
    const url = new URL(value ?? "");
    return ["https:", "http:"].includes(url.protocol) &&
      !url.username &&
      !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
}

// Pin the overlay to the reviewed map version even if a newer one is published.
// Coverage supplies an optional starting point in longitude, latitude order.
export function simulationLink(
  mapId: string,
  versionId: string,
  coverage?: BBox | null,
) {
  if (!coverage)
    return `/maps/realworld-simulation?${new URLSearchParams({ geodataMap: mapId, geodataVersion: versionId })}`;
  const [west, south, east, north] = coverage;
  const at = `${((west + east) / 2).toFixed(6)},${((south + north) / 2).toFixed(6)}`;
  return `/maps/realworld-simulation?${new URLSearchParams({ geodataMap: mapId, geodataVersion: versionId, geodataAt: at })}`;
}

export async function mappingFetch<T>(
  url: string,
  options?: RequestInit,
): Promise<T> {
  const response = await fetch(url, options);
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = body?.detail;
    const summary =
      typeof detail === "string"
        ? detail
        : Array.isArray(detail)
          ? detail
              .slice(0, 3)
              .map(({ msg }) => String(msg))
              .join(". ")
          : typeof detail?.message === "string"
            ? detail.message
            : null;
    throw new Error(summary || `Request failed (${response.status}).`);
  }
  return body as T;
}

export function mappingPost<T>(
  url: string,
  payload: unknown,
  signal?: AbortSignal,
): Promise<T> {
  return mappingFetch<T>(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal,
  });
}

export function useMappingResource<T>(url: string | null, refresh = 0) {
  const [state, setState] = useState<{
    url: string;
    data?: T;
    error?: string;
  }>();
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    mappingFetch<T>(url, { signal: controller.signal }).then(
      (data) => {
        if (!controller.signal.aborted) setState({ url, data });
      },
      (error: unknown) => {
        if (!controller.signal.aborted)
          setState({
            url,
            error: error instanceof Error ? error.message : "Request failed.",
          });
      },
    );
    return () => controller.abort();
  }, [url, refresh]);
  // Keep the current data visible during a refresh of the same URL. Switching
  // URLs must hide the previous result immediately, before the effect runs.
  const current = url && state?.url === url ? state : undefined;
  return {
    data: current?.data,
    error: current?.error,
    loading: Boolean(url && !current),
  };
}
