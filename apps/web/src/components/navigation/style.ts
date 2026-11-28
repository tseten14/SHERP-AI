import type { FilterSpecification, StyleSpecification } from "maplibre-gl";
import { cityBounds, citySource, objectLayers } from "./city-objects";
// Explore uses the local inventory in its extent. Navigate uses one continuous
// building source as its camera approaches and crosses tile boundaries.
export const outsideLocalBuildings: FilterSpecification = [
  "!",
  [
    "within",
    {
      type: "Polygon",
      coordinates: [
        [
          [cityBounds[0], cityBounds[1]],
          [cityBounds[2], cityBounds[1]],
          [cityBounds[2], cityBounds[3]],
          [cityBounds[0], cityBounds[3]],
          [cityBounds[0], cityBounds[1]],
        ],
      ],
    },
  ],
];
export function cityStyle(): StyleSpecification {
  const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN;
  return {
    version: 8,
    light: {
      anchor: "map",
      position: [1.3, 235, 38],
      color: "#fff4dd",
      intensity: 0.4,
    },
    glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
    sources: {
      [citySource]: {
        type: "vector",
        tiles: [window.location.origin + "/api/map/city/tiles/{z}/{x}/{y}"],
        minzoom: 13,
        maxzoom: 16,
        bounds: [...cityBounds],
        attribution:
          'City objects · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors (ODbL)</a> · <a href="https://data.a2gov.org/city-of-ann-arbor/street-trees">Ann Arbor trees</a> · <a href="https://data.a2gov.org/city-of-ann-arbor/park-amenities">Park amenities</a> · <a href="https://www.epa.gov/frs">US EPA FRS</a> · FEMA NFHL · <a href="/map-licenses/credits.html">Overture Places &amp; contributors</a>',
      },
      city: {
        type: "vector",
        url: "https://tiles.openfreemap.org/planet",
        attribution:
          '<a href="https://openfreemap.org">OpenFreeMap</a> · <a href="https://openmaptiles.org">OpenMapTiles</a> · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>',
      },
      imagery: {
        type: "raster",
        tileSize: 256,
        maxzoom: token ? 19 : 9,
        tiles: [
          token
            ? `https://api.mapbox.com/v4/mapbox.satellite/{z}/{x}/{y}.jpg90?access_token=${encodeURIComponent(token)}`
            : "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/MODIS_Terra_CorrectedReflectance_TrueColor/default/2025-05-15/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg",
        ],
        attribution: token
          ? "© Mapbox Satellites"
          : "NASA GIBS · MODIS Terra, 15 May 2025",
      },
    },
    layers: [
      {
        id: "paper",
        type: "background",
        paint: { "background-color": "#e6e5d9" },
      },
      {
        id: "park",
        type: "fill",
        source: "city",
        "source-layer": "park",
        paint: { "fill-color": "#b1cea9" },
      },
      {
        id: "water",
        type: "fill",
        source: "city",
        "source-layer": "water",
        paint: { "fill-color": "#91bfcb" },
      },
      {
        id: "satellite",
        type: "raster",
        source: "imagery",
        layout: { visibility: "none" },
      },
      {
        id: "roads",
        type: "line",
        source: "city",
        "source-layer": "transportation",
        paint: {
          "line-color": "#fafaf3",
          "line-width": [
            "interpolate",
            ["linear"],
            ["zoom"],
            12,
            1,
            16,
            5,
            19,
            14,
          ],
        },
      },
      {
        id: "buildings",
        type: "fill-extrusion",
        source: "city",
        "source-layer": "building",
        minzoom: 13,
        filter: outsideLocalBuildings,
        paint: {
          "fill-extrusion-color": "#bdbaaa",
          "fill-extrusion-height": ["coalesce", ["get", "render_height"], 0],
          "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
          "fill-extrusion-vertical-gradient": true,
          "fill-extrusion-opacity": 1,
        },
      },
      ...objectLayers(),
      {
        id: "names",
        type: "symbol",
        source: "city",
        "source-layer": "transportation_name",
        layout: {
          "symbol-placement": "line",
          "text-field": ["get", "name"],
          "text-font": ["Noto Sans Regular"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 15, 11, 19, 15],
          "symbol-spacing": 260,
        },
        paint: {
          "text-color": "#293531",
          "text-halo-color": "#fafaf3",
          "text-halo-width": 1.4,
        },
      },
    ],
  };
}
