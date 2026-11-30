import type {
  ExpressionSpecification,
  FilterSpecification,
  Map as CityMap,
  StyleSpecification,
} from "maplibre-gl";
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
const palettes = {
  streets: {
    ground: "#e8e6dc",
    park: "#c5d7ba",
    water: "#99c5cb",
    road: "#fffdf3",
    arterial: "#edce99",
    minor: "#f6f4eb",
    building: "#b9b8ac",
    label: "#243632",
    halo: "#fffdf3",
  },
  dark: {
    ground: "#202d2d",
    park: "#324e42",
    water: "#345e6b",
    road: "#83918e",
    arterial: "#b78f58",
    minor: "#617372",
    building: "#536362",
    label: "#f5f4ea",
    halo: "#233430",
  },
} as const;

function roadColor(
  palette: (typeof palettes)[keyof typeof palettes],
): ExpressionSpecification {
  return [
    "match",
    ["get", "class"],
    ["motorway", "trunk", "primary"],
    palette.arterial,
    ["path", "track", "service"],
    palette.minor,
    palette.road,
  ];
}

function widthAtZoom(
  major: number,
  street: number,
  path: number,
): ExpressionSpecification {
  return [
    "match",
    ["get", "class"],
    ["motorway", "trunk", "primary"],
    major,
    ["path", "track", "service"],
    path,
    street,
  ];
}

export function applyBasemap(map: CityMap, style: string) {
  const p = style === "Dark" ? palettes.dark : palettes.streets;
  const satellite = style === "Satellite";
  map.setPaintProperty("paper", "background-color", p.ground);
  map.setPaintProperty("landcover", "fill-color", p.park);
  map.setPaintProperty("landuse", "fill-opacity", satellite ? 0.25 : 0.9);
  map.setPaintProperty("park", "fill-color", p.park);
  map.setPaintProperty("water", "fill-color", p.water);
  map.setPaintProperty("waterway", "line-color", p.water);
  map.setPaintProperty("road-case", "line-color", style === "Dark" ? "#1a2424" : "#d5d3c8");
  map.setPaintProperty("roads", "line-color", roadColor(p));
  map.setPaintProperty("roads", "line-opacity", satellite ? 0.45 : 1);
  map.setPaintProperty("building-footprints", "fill-color", p.building);
  map.setPaintProperty("buildings", "fill-extrusion-color", p.building);
    for (const id of ["names", "places", "landmarks"]) {
      map.setPaintProperty(
        id,
        "text-color",
        satellite ? palettes.dark.label : p.label,
      );
      map.setPaintProperty(
        id,
        "text-halo-color",
        satellite ? palettes.dark.halo : p.halo,
      );
    }
  map.setLayoutProperty(
    "satellite",
    "visibility",
    satellite ? "visible" : "none",
  );
}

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
        paint: { "background-color": palettes.streets.ground },
      },
      {
        id: "landcover",
        type: "fill",
        source: "city",
        "source-layer": "landcover",
        paint: {
          "fill-color": [
            "match",
            ["get", "class"],
            ["wood", "grass", "farmland", "scrub"],
            palettes.streets.park,
            palettes.streets.ground,
          ],
        },
      },
      {
        id: "landuse",
        type: "fill",
        source: "city",
        "source-layer": "landuse",
        paint: {
          "fill-color": [
            "match",
            ["get", "class"],
            [
              "park",
              "grass",
              "wood",
              "forest",
              "cemetery",
              "recreation_ground",
              "pitch",
            ],
            "#b7d7a8",
            ["residential", "neighbourhood"],
            "#f4f1e6",
            ["commercial", "retail", "industrial"],
            "#efe4d4",
            ["school", "university", "college", "hospital"],
            "#f3ebdd",
            "rgba(0,0,0,0)",
          ],
          "fill-opacity": 0.9,
        },
      },
      {
        id: "park",
        type: "fill",
        source: "city",
        "source-layer": "park",
        paint: { "fill-color": palettes.streets.park },
      },
      {
        id: "water",
        type: "fill",
        source: "city",
        "source-layer": "water",
        paint: { "fill-color": palettes.streets.water },
      },
      {
        id: "waterway",
        type: "line",
        source: "city",
        "source-layer": "waterway",
        paint: {
          "line-color": palettes.streets.water,
          "line-width": ["interpolate", ["linear"], ["zoom"], 10, 1, 16, 4],
        },
      },
      {
        id: "satellite",
        type: "raster",
        source: "imagery",
        layout: { visibility: "none" },
      },
      {
        id: "road-case",
        type: "line",
        source: "city",
        "source-layer": "transportation",
        paint: {
          "line-color": "#d5d3c8",
          "line-width": [
            "interpolate",
            ["linear"],
            ["zoom"],
            12,
            widthAtZoom(3.4, 1.8, 0.6),
            16,
            widthAtZoom(11, 6.5, 2.4),
          ],
          "line-opacity": [
            "match",
            ["get", "class"],
            ["path", "track"],
            0,
            1,
          ],
        },
      },
      {
        id: "roads",
        type: "line",
        source: "city",
        "source-layer": "transportation",
        paint: {
          "line-color": roadColor(palettes.streets),
          "line-width": [
            "interpolate",
            ["linear"],
            ["zoom"],
            12,
            widthAtZoom(2.2, 1, 0.4),
            16,
            widthAtZoom(8, 4.5, 2),
            19,
            widthAtZoom(18, 12, 6),
          ],
        },
      },
      {
        id: "building-footprints", type: "fill", source: "city", "source-layer": "building", minzoom: 13,
        filter: outsideLocalBuildings, layout: { visibility: "none" },
        paint: { "fill-color": palettes.streets.building, "fill-outline-color": "#655f55" },
      },
      {
        id: "buildings",
        type: "fill-extrusion",
        source: "city",
        "source-layer": "building",
        minzoom: 13,
        filter: outsideLocalBuildings,
        paint: {
          "fill-extrusion-color": palettes.streets.building,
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
          "text-color": palettes.streets.label,
          "text-halo-color": palettes.streets.halo,
          "text-halo-width": 1.4,
        },
      },
      {
        id: "places",
        type: "symbol",
        source: "city",
        "source-layer": "place",
        minzoom: 9,
        layout: {
          "text-field": ["coalesce", ["get", "name:en"], ["get", "name"]],
          "text-font": ["Noto Sans Regular"],
          "text-size": [
            "match",
            ["get", "class"],
            "city",
            18,
            ["town", "suburb"],
            14,
            12,
          ],
        },
        paint: {
          "text-color": palettes.streets.label,
          "text-halo-color": palettes.streets.halo,
          "text-halo-width": 1.5,
        },
      },
      {
        id: "landmarks",
        type: "symbol",
        source: "city",
        "source-layer": "poi",
        minzoom: 13,
        filter: [
          "match",
          ["get", "class"],
          [
            "park",
            "stadium",
            "hospital",
            "college",
            "school",
            "university",
            "museum",
            "attraction",
            "golf",
            "cemetery",
            "lodging",
          ],
          true,
          false,
        ],
        layout: {
          "text-field": ["coalesce", ["get", "name:en"], ["get", "name"]],
          "text-font": ["Noto Sans Regular"],
          "text-size": 12,
          "text-optional": true,
        },
        paint: {
          "text-color": "#5c4d86",
          "text-halo-color": palettes.streets.halo,
          "text-halo-width": 1.3,
        },
      },
    ],
  };
}
