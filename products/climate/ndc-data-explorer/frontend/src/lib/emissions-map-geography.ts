/* Pair emissions map regions with boundary features and initial camera bounds. */
import type { FeatureCollection } from "geojson";
import { EMISSIONS_MAP_COUNTRIES } from "../../../shared/emissionsMapCountries.js";
import emissionsMapStates from "../../../shared/emissionsMapStates.json";
import nationalBoundaries from "@/data/emissions-map-country-boundaries.json";
import stateBoundaries from "@/data/emissions-map-state-boundaries.json";
import ugandaDistricts from "@/data/uganda-adm2.geo.json";

export type EmissionsMapCountryId = typeof EMISSIONS_MAP_COUNTRIES[number]["id"];

type Bounds = [west: number, south: number, east: number, north: number];

const bounds: Record<EmissionsMapCountryId, Bounds> = {
  USA: [-190, 18, -64, 72],
  CAN: [-142, 41, -52, 83.3],
  MEX: [-119, 14, -86, 33],
  UGA: [29.5, -1.6, 35.1, 4.3],
  NPL: [79.9, 26.2, 88.4, 30.6],
};

// 2025 Census cartographic boundaries, joined to the Climate TRACE subdivision IDs.
const usBoundary = stateBoundaries as FeatureCollection;
const boundaries = { ...nationalBoundaries, USA: usBoundary, UGA: ugandaDistricts };

export const EMISSIONS_MAP_VIEWS = EMISSIONS_MAP_COUNTRIES.map((country) => ({
  ...country,
  bounds: bounds[country.id],
  boundary: boundaries[country.id] as FeatureCollection,
  pitch: country.id === "UGA" ? 55 : 30,
}));

export const EMISSIONS_MAP_STATE_VIEWS = emissionsMapStates.map((state) => ({
  ...state,
  bounds: state.bounds as Bounds,
  boundary: {
    type: "FeatureCollection",
    features: usBoundary.features.filter(({ id }) => id === state.id),
  } satisfies FeatureCollection,
  pitch: 30,
}));

export type EmissionsMapView = typeof EMISSIONS_MAP_VIEWS[number] | typeof EMISSIONS_MAP_STATE_VIEWS[number];
