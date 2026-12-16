import type {
  ExpressionSpecification as Expr,
  LayerSpecification,
  Map as CityMap,
  StyleSpecification,
} from "maplibre-gl";
import { citySource } from "./city-objects";
import { cityStyle } from "./style";

const day = {
  ground: "#ecedf1",
  campus: "#e7e9f0",
  retail: "#fff0d9",
  parking: "#e2e5eb",
  lawn: "#ace2aa",
  wood: "#93d59a",
  tree: "#73bf78",
  water: "#77c9f4",
  street: "#ffffff",
  edge: "#cfd4dc",
  highway: "#ffd276",
  path: "#fffcf5",
  building: "#d9dfe8",
  outline: "#c3ccd8",
  school: "#c7d6ed",
  tower: "#b1c7df",
  roof: "#f5f5fa",
  highRoof: "#c4dfef",
  campusRoof: "#d2e1fa",
  civicRoof: "#ffe1be",
  ink: "#243654",
  streetName: "#505e71",
  halo: "#ffffff",
  shop: "#325b8d",
  green: "#137342",
  purple: "#734ca0",
  red: "#b73350",
  blue: "#2a60ad",
};
const night: typeof day = {
  ground: "#1a2331",
  campus: "#252b40",
  retail: "#352e31",
  parking: "#242d39",
  lawn: "#1f463d",
  wood: "#1a3935",
  tree: "#357459",
  water: "#124469",
  street: "#465367",
  edge: "#111c2b",
  highway: "#976b39",
  path: "#596576",
  building: "#37485e",
  outline: "#52627a",
  school: "#405575",
  tower: "#526888",
  roof: "#576a86",
  highRoof: "#7288a6",
  campusRoof: "#5977a1",
  civicRoof: "#b69975",
  ink: "#f4f7ff",
  streetName: "#d5ddea",
  halo: "#172031",
  shop: "#adceff",
  green: "#98edba",
  purple: "#debeff",
  red: "#ffafb9",
  blue: "#a6c7ff",
};

const major = ["motorway", "trunk", "primary"];
const walk = ["path", "track", "pedestrian"];
const lawn = [
  "park",
  "garden",
  "grass",
  "meadow",
  "playground",
  "pitch",
  "recreation_ground",
  "cemetery",
  "nature_reserve",
];
const school = ["university", "college", "school", "dormitory", "library"];
const civic = [
  "museum",
  "church",
  "arts_centre",
  "theatre",
  "stadium",
  "cathedral",
];
type MatchValue = string | number | Expr;
const match = (
  key: string,
  first: string | string[],
  value: MatchValue,
  ...rest: [...(MatchValue | string[])[], MatchValue]
): Expr => ["match", ["get", key], first, value, ...rest];
const scaled = (low: number, high: number, from = 16, to = 20): Expr => [
  "interpolate",
  ["exponential", 1.8],
  ["zoom"],
  from,
  low,
  to,
  high,
];
const height: Expr = ["coalesce", ["get", "height_m"], 6];
const ramp = (from: string, to: string): Expr => [
  "interpolate",
  ["linear"],
  height,
  6,
  from,
  45,
  to,
];

// Approximate cast shadows by height band. The offset doubles at each
// zoom step and stays fixed in map space while the camera orbits.
const shadeBands = [
  [0, 12, 4],
  [12, 26, 10],
  [26, 1000, 17],
];
function shades(): LayerSpecification[] {
  return shadeBands.map(([low, high, offset]) => ({
    id: "shade-" + low,
    type: "fill",
    source: citySource,
    "source-layer": "objects",
    minzoom: 15,
    filter: [
      "all",
      ["==", ["get", "class"], "buildings"],
      [">=", height, low],
      ["<", height, high],
      ["!=", ["get", "outline_only"], true],
      ["!=", ["get", "source"], "cv"],
      ["<=", ["coalesce", ["get", "base_m"], 0], 0],
    ],
    paint: {
      "fill-color": "#293c5c",
      "fill-opacity": 0.18,
      "fill-translate-anchor": "map",
      "fill-translate": [
        "interpolate",
        ["exponential", 2],
        ["zoom"],
        14,
        ["literal", [offset * 0.25, offset * 0.13]],
        20,
        ["literal", [offset * 16, offset * 8.32]],
      ],
    },
    layout: { visibility: "none" },
  }));
}

export function exploreStyle(basemap?: string): StyleSpecification {
  const style = cityStyle();
  // Finish all ground layers before any 3D depth is written. In particular,
  // a later circle layer would draw tree shadows on top of the roofs.
  const globalBlocks = style.layers.findIndex((l) => l.id === "buildings");
  const [blocks] = style.layers.splice(globalBlocks, 1);
  style.layers.splice(
    style.layers.findIndex((l) => l.id === "city-buildings"),
    0,
    blocks,
  );
  const imagery = style.sources.imagery;
  if (imagery.type === "raster")
    imagery.attribution +=
      ' · <a href="/realworld/NAIP_2024.txt">USDA NAIP 2024</a>';
  style.light = {
    anchor: "map",
    position: [1.15, 252, 38],
    color: "#fffcfb",
    intensity: 0.32,
  };
  style.transition = {
    duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? 0
      : 200,
    delay: 0,
  };
  // Explore is the only workspace with these badges and local cartography.
  for (const layer of style.layers) {
    if (layer.id === "city-buildings" && layer.type === "fill-extrusion") {
      // Hatcher's raised part shares its exterior wall with the main shell.
      // The raised Shapiro library parts also overlap its main shell.
      layer.filter = [
        "all",
        layer.filter as Expr,
        [
          "!",
          [
            "in",
            ["get", "id"],
            [
              "literal",
              [
                "osm/way/992531140",
                "osm/way/992816405",
                "osm/way/992816407",
                "osm/way/992816408",
                "osm/way/992816409",
                "osm/way/992816410",
                "osm/way/992816411",
              ],
            ],
          ],
        ],
      ];
    }
  }
  style.sources.campus = {
    type: "geojson",
    data: "/map-runtime/campus.geojson",
    maxzoom: 18,
    tolerance: 0.1,
  };
  const before = style.layers.findIndex(
    (l) => l.id === "city-building-footprints",
  );
  style.layers.splice(
    before,
    0,
    ...shades(),
    {
      id: "wing-footprints",
      type: "fill",
      source: "campus",
      minzoom: 14,
      filter: ["==", ["geometry-type"], "Polygon"],
      layout: { visibility: "none" },
    },
    {
      id: "grove",
      type: "circle",
      source: citySource,
      "source-layer": "objects",
      minzoom: 16,
      filter: [
        "all",
        ["==", ["get", "subclass"], "tree"],
        ["!=", ["get", "source"], "cv"],
        ["==", ["geometry-type"], "Point"],
      ],
      paint: {
        "circle-pitch-alignment": "map",
        "circle-pitch-scale": "map",
        "circle-radius": scaled(3.4, 48),
        "circle-color": day.tree,
        "circle-opacity": 0.54,
        "circle-blur": 0.35,
      },
    },
    {
      id: "wings",
      type: "fill-extrusion",
      source: "campus",
      minzoom: 14,
      filter: ["==", ["geometry-type"], "Polygon"],
      layout: { visibility: "none" },
      paint: { "fill-extrusion-height": height },
    },
  );
  style.layers.splice(
    style.layers.findIndex((l) => l.id === "names"),
    0,
    {
      id: "campus-names",
      type: "symbol",
      source: "campus",
      minzoom: 16.6,
      filter: ["==", ["geometry-type"], "Point"],
      layout: {
        "text-field": ["get", "name"],
        "text-font": ["Noto Sans Regular"],
        "text-size": 12.5,
        "text-max-width": 11,
        "text-padding": 13,
        "symbol-spacing": 300,
        "text-letter-spacing": 0.01,
        "symbol-sort-key": ["-", 0, height],
      },
    },
  );
  for (const layer of style.layers) {
    if (layer.type === "fill-extrusion" || layer.id === "satellite")
      layer.layout = { ...layer.layout, visibility: "none" };
    if (layer.type === "line" && ["roads", "road-case"].includes(layer.id))
      layer.layout = { "line-join": "round", "line-cap": "round" };
    if (layer.type !== "symbol") continue;
    if (layer.id === "names") {
      layer.filter = ["!", ["in", ["get", "class"], ["literal", walk]]];
      layer.layout = {
        ...layer.layout,
        "text-pitch-alignment": "viewport",
        "symbol-spacing": 370,
        "text-size": [
          "interpolate",
          ["linear"],
          ["zoom"],
          14,
          11,
          17,
          13,
          20,
          16,
        ],
        "text-padding": 6,
      };
    }
    if (layer.id === "landmarks") {
      layer.layout = {
        ...layer.layout,
        "icon-image": match(
          "class",
          ["park", "cemetery", "golf"],
          "badge-park",
          school,
          "badge-campus",
          "museum",
          "badge-museum",
          "stadium",
          "badge-stadium",
          "hospital",
          "badge-health",
          "lodging",
          "badge-bed",
          "badge-star",
        ),
        "icon-size": 0.88,
        "text-size": 13,
        "text-max-width": 11,
        "text-padding": 8,
        "icon-padding": 12,
        "text-optional": false,
        "text-anchor": "top",
        "text-offset": [0, 0.95],
        "symbol-sort-key": match(
          "class",
          ["museum", "park", "stadium"],
          0,
          school,
          1,
          2,
        ),
      };
    }
    if (layer.id === "city-place-names") {
      layer.filter = [
        "all",
        ["==", ["get", "class"], "places"],
        ["==", ["geometry-type"], "Point"],
        ["!=", ["get", "source"], "cv"],
        ["has", "name"],
        ["!=", ["get", "name"], ""],
      ];
      layer.layout = {
        ...layer.layout,
        "icon-image": match(
          "subclass",
          ["cafe", "restaurant", "bar", "pub", "fast_food"],
          "badge-food",
          "badge-shop",
        ),
        "icon-size": 0.72,
        "text-size": 12,
        "text-offset": [0, 0.88],
        "text-anchor": "top",
        "text-padding": 8,
        "icon-padding": 9,
      };
    }
  }
  if (basemap) {
    style.sky = basemapSky(basemap);
    const layers = new Map(style.layers.map((layer) => [layer.id, layer]));
    paintBasemap(basemap, (id, props) => {
      const layer = layers.get(id);
      if (layer && "paint" in layer)
        Object.assign(layer, { paint: { ...layer.paint, ...props } });
      else if (layer) Object.assign(layer, { paint: props });
    });
  }
  return style;
}

function localImagery(map: CityMap, enabled: boolean) {
  // Load the two bundled USDA images only on demand. Keep the global satellite
  // provider underneath the local coverage for users panning beyond downtown.
  for (const [id, url, west, south, east, north] of [
    [
      "aerial-city",
      "/realworld/ann-arbor-naip-2024.webp",
      -83.767,
      42.26,
      -83.721,
      42.294,
    ],
    [
      "aerial-campus",
      "/realworld/capture/naip-2024.webp",
      -83.753,
      42.272,
      -83.733,
      42.285,
    ],
  ] as const) {
    if (enabled && !map.getSource(id)) {
      map.addSource(id, {
        type: "image",
        url,
        coordinates: [
          [west, north],
          [east, north],
          [east, south],
          [west, south],
        ],
      });
      map.addLayer(
        {
          id,
          type: "raster",
          source: id,
          paint: { "raster-fade-duration": 0 },
        },
        "road-case",
      );
    }
    if (map.getLayer(id))
      map.setLayoutProperty(id, "visibility", enabled ? "visible" : "none");
  }
}

function basemapSky(style: string): NonNullable<StyleSpecification["sky"]> {
  const dark = style === "Dark";
  return {
    "sky-color": dark ? "#0e1729" : "#90c6ef",
    "horizon-color": dark ? "#31415a" : "#f5f9ff",
    "fog-color": dark ? "#233348" : "#e6f1ff",
    "sky-horizon-blend": 0.62,
    "horizon-fog-blend": 0.36,
    "fog-ground-blend": 0.75,
  };
}

type PaintProperty = Parameters<CityMap["setPaintProperty"]>;
type LayerPaint = Partial<Record<PaintProperty[1], PaintProperty[2]>>;

export function applyBasemap(map: CityMap, style: string) {
  const photo = style === "Satellite";
  map.setSky(basemapSky(style));
  map.setLayoutProperty("satellite", "visibility", photo ? "visible" : "none");
  localImagery(map, photo);
  paintBasemap(style, (id, props) => {
    for (const [key, value] of Object.entries(props))
      map.setPaintProperty(id, key as PaintProperty[1], value);
  });
}

function paintBasemap(
  style: string,
  paint: (id: string, props: LayerPaint) => void,
) {
  const dark = style === "Dark",
    photo = style === "Satellite";
  const p = dark ? night : day,
    text = photo ? night : p;
  const land = (key: string) =>
    match(
      key,
      lawn,
      p.lawn,
      ["wood", "forest", "scrub"],
      p.wood,
      school,
      p.campus,
      ["retail", "commercial"],
      p.retail,
      "water",
      p.water,
      "rgba(0,0,0,0)",
    );
  paint("paper", { "background-color": p.ground });
  for (const id of ["landuse", "landcover"])
    paint(id, { "fill-color": land("class") });
  paint("park", { "fill-color": p.lawn });
  paint("water", { "fill-color": p.water });
  paint("waterway", { "line-color": p.water });
  paint("city-land", {
    "fill-color": land("subclass"),
    "fill-opacity": photo ? 0 : 0.94,
  });
  paint("city-wood", {
    "fill-color": p.wood,
    "fill-opacity": photo ? 0 : 0.86,
  });
  paint("city-parking", {
    "fill-color": p.parking,
    "fill-outline-color": p.parking,
    "fill-opacity": photo ? 0 : 0.7,
  });
  for (const group of ["landuse", "recreation", "heritage", "waterways"]) {
    const color =
      group === "waterways"
        ? p.water
        : group === "recreation"
          ? p.tree
          : p.outline;
    paint("city-" + group + "-area", {
      "fill-color": color,
      "fill-opacity": photo ? 0 : group === "waterways" ? 0.9 : 0.08,
    });
    paint("city-" + group + "-line", {
      "line-color": color,
      "line-opacity": photo ? 0 : 0.35,
    });
  }
  for (const [id, key] of [
    ["road-case", "class"],
    ["roads", "class"],
    ["city-road-case", "subclass"],
    ["city-road", "subclass"],
  ]) {
    const casing = id.endsWith("case"),
      border = casing ? 1.8 : 0;
    const width = (scale: number) =>
      match(
        key,
        major,
        scale * 1.55 + border,
        walk,
        scale * 0.27,
        "service",
        scale * 0.49 + border * 0.45,
        scale + border,
      );
    paint(id, {
      "line-color": casing
        ? p.edge
        : match(key, major, p.highway, walk, p.path, p.street),
      "line-width": [
        "interpolate",
        ["exponential", 1.8],
        ["zoom"],
        11,
        width(0.8),
        16,
        width(9),
        20,
        width(114),
      ],
      "line-opacity": photo
        ? casing
          ? 0
          : 0.15
        : casing
          ? match(key, walk, 0, 0.85)
          : 1,
    });
  }
  paint("city-paths", {
    "line-width": scaled(2, 22),
    "line-dasharray": [1, 0],
    "line-color": match(
      "subclass",
      "cycleway",
      dark ? "#52afa8" : "#87ccbd",
      "railway",
      p.edge,
      p.path,
    ),
    "line-opacity": photo ? 0.16 : 0.88,
  });
  for (const id of ["city-building-footprints", "building-footprints"])
    paint(id, {
      "fill-color":
        id === "city-building-footprints"
          ? match(
              "subclass",
              school,
              p.school,
              civic,
              dark ? "#615970" : "#e9d9c9",
              ramp(p.building, p.tower),
            )
          : p.building,
      "fill-outline-color": p.outline,
    });
  paint("city-buildings", {
    "fill-extrusion-color": [
      "case",
      ["==", ["get", "id"], "osm/way/193357102"],
      "#d4ba8b",
      match(
        "subclass",
        school,
        p.campusRoof,
        civic,
        p.civicRoof,
        ramp(p.roof, p.highRoof),
      ),
    ],
  });
  paint("wing-footprints", {
    "fill-color": p.school,
    "fill-outline-color": p.outline,
  });
  paint("wings", { "fill-extrusion-color": p.campusRoof });
  paint("buildings", { "fill-extrusion-color": p.roof });
  for (const id of [
    "names",
    "places",
    "landmarks",
    "city-place-names",
    "campus-names",
  ]) {
    paint(id, {
      "text-color":
        id === "landmarks"
          ? match(
              "class",
              ["park", "stadium", "cemetery", "golf"],
              text.green,
              ["museum", "lodging", "attraction"],
              text.purple,
              "hospital",
              text.red,
              text.blue,
            )
          : id === "names"
            ? text.streetName
            : id === "places"
              ? text.ink
              : text.shop,
      "text-halo-color": text.halo,
      "text-halo-width": id === "names" ? 1.65 : 2,
      "text-halo-blur": 0.5,
    });
  }
}

export function setRelief(
  map: CityMap,
  style: string,
  three: boolean,
  opacity: number,
  trees: boolean,
  models: boolean,
) {
  map.setLayoutProperty(
    "campus-names",
    "symbol-height-offset",
    three ? height : 0,
  );
  for (const [low] of shadeBands) {
    const id = "shade-" + low;
    map.setLayoutProperty(
      id,
      "visibility",
      three && opacity > 0 ? "visible" : "none",
    );
    map.setPaintProperty(
      id,
      "fill-opacity",
      opacity * (style === "Dark" ? 0.46 : 0.225),
    );
  }
  map.setLayoutProperty("grove", "visibility", trees ? "visible" : "none");
  map.setPaintProperty(
    "grove",
    "circle-translate",
    models
      ? [
          "interpolate",
          ["exponential", 2],
          ["zoom"],
          16,
          ["literal", [2, 1]],
          20,
          ["literal", [32, 16]],
        ]
      : [0, 0],
  );
  map.setPaintProperty(
    "grove",
    "circle-color",
    models ? "#233f30" : style === "Dark" ? night.tree : day.tree,
  );
  map.setPaintProperty(
    "grove",
    "circle-opacity",
    models ? 0.28 : style === "Satellite" ? 0 : 0.48,
  );
}
