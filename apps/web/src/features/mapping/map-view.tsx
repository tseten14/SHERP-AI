"use client";

import dynamic from "next/dynamic";
import type { FeatureCollection } from "geojson";
import type { Feature, Proposal } from "./data";

export const MapView = dynamic(() => import("./feature-map"), {
  ssr: false,
  loading: () => (
    <div className="mapping-map-frame mapping-map-loading">
      <label>
        Opening map…
        <progress />
      </label>
    </div>
  ),
});

export const emptyCollection: FeatureCollection = {
  type: "FeatureCollection",
  features: [],
};

export function mapFeatures(
  features: Feature[] | undefined,
): FeatureCollection {
  return features
    ? {
        type: "FeatureCollection",
        features: features.map(({ id, feature_type, geometry }) => ({
          type: "Feature",
          id,
          geometry,
          properties: { id, feature_type },
        })),
      }
    : emptyCollection;
}

export function proposalFeatures(items: Proposal[]): FeatureCollection {
  return {
    type: "FeatureCollection",
    features: items.map(({ proposal_id, change_type, geometry }) => ({
      type: "Feature",
      id: proposal_id,
      geometry,
      properties: { proposal_id, change_type },
    })),
  };
}
