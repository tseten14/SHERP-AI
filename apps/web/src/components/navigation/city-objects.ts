import type { Map as CityMap, LayerSpecification } from "maplibre-gl";
import type { Coord } from "./routes";

export const cityClasses = {
  greenery: { label: "Trees & vegetation", color: "#408159", icon: "T" },
  traffic: { label: "Traffic control", color: "#af4436", icon: "!" },
  places: { label: "Shops & places", color: "#6e4f9b", icon: "P" },
  transit: { label: "Transit & parking", color: "#265e8c", icon: "B" },
  furniture: { label: "Street furniture", color: "#88643c", icon: "•" },
  ground: { label: "Roads & land use", color: "#456c6f", icon: "R" },
  utilities: { label: "Utilities & infrastructure", color: "#765431", icon: "ϟ" },
  barriers: { label: "Barriers & gates", color: "#705952", icon: "║" },
  waterways: { label: "Waterways", color: "#26718b", icon: "≈" },
  recreation: { label: "Sport & recreation", color: "#446c40", icon: "★" },
  flood: { label: "FEMA flood zones", color: "#52779b", icon: "≋" },
  heritage: { label: "Historic features", color: "#795332", icon: "H" },
  landuse: { label: "Land use", color: "#73794b", icon: "▧" },
  addresses: { label: "Addresses & entrances", color: "#435c6a", icon: "#" },
  facilities: { label: "EPA registered facilities", color: "#58537e", icon: "F" },
  buildings: { label: "Buildings", color: "#928679", icon: "▦" },
} as const;
export type CityClass = keyof typeof cityClasses;
export const groups = Object.keys(cityClasses) as CityClass[];
export const citySource = "ann-arbor-objects";
export const cityBounds = [-83.835, 42.205, -83.645, 42.345] as const;

export type CityProperties = {
  id: string;
  class: CityClass;
  subclass: string;
  source: string;
  source_id: string;
  source_refs?: string;
  tags?: string;
  name?: string;
  brand?: string;
  verified?: boolean | number;
  confidence?: number;
  heading?: number;
  height_basis?: string;
  height_m?: number;
  drive?: boolean;
};
export type SensorGeometry = Extract<GeoJSON.Geometry, {type: "LineString" | "MultiLineString" | "Polygon" | "MultiPolygon"}>;
export type SensorObject = CityProperties & { at: Coord; geometry?: SensorGeometry };

export const extraGroups = ["utilities", "barriers", "waterways", "recreation", "heritage", "landuse", "addresses", "facilities", "flood"] as const;

/** Zoom-generalized dots that sit flat on the map and clip badly when pitched. */
export const cityCircleLowLayerIds = [
  "city-traffic-low",
  "city-places-low",
  "city-transit-low",
  "city-furniture-low",
] as const;

export const cityDetailSymbolLayerIds = [
  "city-trees",
  "city-traffic",
  "city-places",
  "city-transit",
  "city-furniture",
  "city-cv-review",
  ...extraGroups.map((group) => `city-${group}-symbol`),
] as const;

const cityMarkerLayout = {
  "icon-anchor": "bottom",
  "icon-pitch-alignment": "viewport",
  "icon-rotation-alignment": "viewport",
} as const;

function thematicIds(group: CityClass) {
  return ["area", "line", "low", "symbol"].map((kind) => "city-" + group + "-" + kind);
}

export const cityLayerIds: Record<CityClass, string[]> = {
  greenery: ["city-wood", "city-trees-low", "city-trees"],
  traffic: ["city-traffic-low", "city-traffic"],
  places: ["city-places-low", "city-places", "city-place-names"],
  transit: ["city-parking", "city-transit-low", "city-transit"],
  furniture: ["city-furniture-low", "city-furniture"],
  ground: [
    "city-land",
    "city-paths",
    "city-road-case",
    "city-road",
    "city-lanes",
  ],
  buildings: ["city-buildings", "city-building-footprints"],
  utilities: thematicIds("utilities"),
  barriers: thematicIds("barriers"),
  waterways: thematicIds("waterways"),
  recreation: thematicIds("recreation"),
  heritage: thematicIds("heritage"),
  landuse: thematicIds("landuse"),
  addresses: thematicIds("addresses"),
  flood: thematicIds("flood"),
  facilities: thematicIds("facilities"),

};

export const cityHitLayers = [
  "grove", "campus-names", "wing-footprints", "wings",
  ...extraGroups.flatMap(thematicIds),
  "city-cv-review",
  "city-wood",
  "city-traffic-low",
  "city-places-low",
  "city-transit-low",
  "city-furniture-low",
  "city-trees-low",
  "city-traffic",
  "city-places",
  "city-transit",
  "city-furniture",
  "city-trees",
  "city-place-names",
  "city-parking",
  "city-buildings",
  "city-building-footprints",
  "city-paths",
  "city-road",
  "city-land",
];

function pointLayers(group: CityClass): LayerSpecification[] {
  const mainId = cityLayerIds[group].find((id) => id.endsWith("-low"))!;
  const icon = mainId.replace("-low", "");
  // Tile-level generalized dots, then category symbols and place labels.
  return [
    ...(group === "greenery"
      ? [
          {
            id: mainId,
            type: "symbol",
            source: citySource,
            "source-layer": "objects",
            minzoom: 13,
            maxzoom: 15,
            filter: [
              "all",
              ["==", ["get", "class"], group],
              ["has", "point_count"],
            ],
            layout: {
              "text-field": ["concat", ["to-string", ["get", "point_count"]]],
              "text-font": ["Noto Sans Regular"],
              "text-size": 12,
            },
            paint: {
              "text-color": "#225536",
              "text-halo-color": "#fffdf3",
              "text-halo-width": 2,
            },
          } as LayerSpecification,
        ]
      : [
          {
            id: mainId,
            type: "circle",
            source: citySource,
            "source-layer": "objects",
            minzoom: 13,
            maxzoom: 17,
            filter: [
              "all",
              ["==", ["get", "class"], group],
              ["==", ["geometry-type"], "Point"],
            ],
            paint: {
              "circle-color": cityClasses[group].color,
              "circle-radius": [
                "interpolate",
                ["linear"],
                ["zoom"],
                13,
                [
                  "case",
                  ["has", "point_count"],
                  [
                    "min",
                    10,
                    ["+", 3, ["sqrt", ["to-number", ["get", "point_count"]]]],
                  ],
                  1.5,
                ],
                16.9,
                4,
              ],
              "circle-opacity": 0.76,
              "circle-stroke-width": 0.7,
              "circle-stroke-color": "#fffdf3",
            },
          } as LayerSpecification,
        ]),
    {
      id: icon,
      type: "symbol",
      source: citySource,
      "source-layer": "objects",
      minzoom: 17,
      ...(group === "greenery" ? { maxzoom: 18.15 } : {}),
      filter: [
        "all",
        ["==", ["get", "class"], group],
        ["==", ["geometry-type"], "Point"],
      ],
      layout: {
        "icon-image":
          group === "traffic"
            ? [
                "match",
                ["get", "subclass"],
                "stop",
                "city-icon-stop",
                "traffic_signals",
                "city-icon-signal",
                "crossing",
                "city-icon-crossing",
                "city-icon-traffic",
              ]
            : group === "furniture"
              ? [
                  "case",
                  ["==", ["get", "subclass"], "street_lamp"],
                  "city-icon-lamp",
                  "city-icon-furniture",
                ]
              : group === "places"
                ? [
                    "match",
                    ["get", "subclass"],
                    ["cafe", "restaurant", "fast_food", "bar", "pub"],
                    "city-icon-food",
                    ["pharmacy", "clinic", "hospital"],
                    "city-icon-health",
                    ["bank", "atm"],
                    "city-icon-bank",
                    "city-icon-places",
                  ]
                : "city-icon-" + group,
        "icon-size": ["interpolate", ["linear"], ["zoom"], 17, 0.57, 20, 0.86],
        "icon-allow-overlap": false,
        "icon-ignore-placement": group === "greenery" || group === "traffic",
        ...cityMarkerLayout,
      },
    },
  ];
}

function thematicLayers(group: typeof extraGroups[number]): LayerSpecification[] {
  const [area, line, low, symbol] = thematicIds(group);
  const base = { source: citySource, "source-layer": "objects" };
  const color = cityClasses[group].color;
  return [
    { ...base, id: area, type: "fill", minzoom: 15,
      filter: ["all", ["==", ["get", "class"], group], ["==", ["geometry-type"], "Polygon"]],
      paint: {"fill-color": color, "fill-opacity": 0.14} },
    { ...base, id: line, type: "line", minzoom: 15,
      filter: ["all", ["==", ["get", "class"], group], ["!=", ["geometry-type"], "Point"]],
      paint: {"line-color": color, "line-opacity": 0.75, "line-width": ["interpolate", ["linear"], ["zoom"], 15, 0.7, 19, 2]} },
    { ...base, id: low, type: "symbol", minzoom: 13, maxzoom: 15,
      filter: ["all", ["==", ["get", "class"], group], ["has", "point_count"]],
      layout: {"text-field": ["concat", cityClasses[group].icon + " ", ["to-string", ["get", "point_count"]]], "text-size": 11, "text-font": ["Noto Sans Regular"]},
      paint: {"text-color": color, "text-halo-color":"#fffdf3", "text-halo-width":1.2} },
    { ...base, id: symbol, type: "symbol", minzoom: group === "addresses" ? 18 : 16,
      filter: ["all", ["==", ["get", "class"], group], ["==", ["geometry-type"], "Point"], ["!", ["has","point_count"]]],
      layout: {
        "icon-image": "city-icon-" + group,
        "icon-size": 0.68,
        "icon-padding": 4,
        ...cityMarkerLayout,
      } },
  ];
}

export function objectLayers(): LayerSpecification[] {
  const layers: LayerSpecification[] = [
    {
      id: "city-land",
      type: "fill",
      source: citySource,
      "source-layer": "objects",
      minzoom: 15,
      filter: [
        "all",
        ["==", ["get", "class"], "ground"],
        ["==", ["geometry-type"], "Polygon"],
      ],
      paint: {
        "fill-color": [
          "match",
          ["get", "subclass"],
          "water",
          "#83b9cc",
          [
            "park",
            "garden",
            "playground",
            "grass",
            "meadow",
            "pitch",
            "nature_reserve",
          ],
          "#a7c798",
          "#d6d9c6",
        ],
        "fill-opacity": 0.75,
      },
    },
    {
      id: "city-wood",
      type: "fill",
      source: citySource,
      "source-layer": "objects",
      minzoom: 15,
      filter: [
        "all",
        ["==", ["get", "class"], "greenery"],
        ["==", ["geometry-type"], "Polygon"],
      ],
      paint: { "fill-color": "#a2c293", "fill-opacity": 0.64 },
    },
    ...extraGroups.flatMap(thematicLayers),
    {
      id: "city-parking",
      type: "fill",
      source: citySource,
      "source-layer": "objects",
      minzoom: 16,
      filter: [
        "all",
        ["==", ["get", "class"], "transit"],
        ["==", ["geometry-type"], "Polygon"],
      ],
      paint: {
        "fill-color": "#c2c2b8",
        "fill-outline-color": "#a5aea4",
        "fill-opacity": 0.75,
      },
    },
    {
      id: "city-road-case",
      type: "line",
      source: citySource,
      "source-layer": "objects",
      minzoom: 16,
      filter: roadFilter(),
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": "#a8aaa0", "line-width": roadWidth(2) },
    },
    {
      id: "city-road",
      type: "line",
      source: citySource,
      "source-layer": "objects",
      minzoom: 16,
      filter: roadFilter(),
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": "#f4f2e7", "line-width": roadWidth(0) },
    },
    {
      id: "city-lanes",
      type: "line",
      source: citySource,
      "source-layer": "objects",
      minzoom: 18,
      filter: [
        "all",
        roadFilter(),
        [">=", ["coalesce", ["get", "lanes"], 0], 2],
        [
          "!",
          [
            "in",
            ["coalesce", ["get", "oneway"], ""],
            ["literal", ["yes", "1", "-1", "true"]],
          ],
        ],
      ],
      paint: {
        "line-color": "#c09536",
        "line-width": 1.15,
        "line-dasharray": [1, 3],
        "line-opacity": 0.72,
      },
    },
    {
      id: "city-paths",
      type: "line",
      source: citySource,
      "source-layer": "objects",
      minzoom: 16,
      filter: [
        "all",
        ["==", ["geometry-type"], "LineString"],
        ["==", ["get", "class"], "ground"],
        [
          "in",
          ["get", "subclass"],
          [
            "literal",
            [
              "cycleway",
              "sidewalk",
              "crossing",
              "footway",
              "steps",
              "path",
              "pedestrian",
              "railway",
            ],
          ],
        ],
      ],
      paint: {
        "line-color": [
          "match",
          ["get", "subclass"],
          "cycleway",
          "#438f89",
          "crossing",
          "#f7f6eb",
          "railway",
          "#697783",
          "#c2aa86",
        ],
        "line-width": ["interpolate", ["linear"], ["zoom"], 16, 1, 19, 3.2],
        "line-dasharray": [1.8, 1.3],
      },
    },
    {
      id: "city-building-footprints", type: "fill", source: citySource, "source-layer": "objects", minzoom: 13,
      filter: ["==", ["get", "class"], "buildings"], layout: { visibility: "none" },
      paint: { "fill-color": cityClasses.buildings.color, "fill-outline-color": "#655f55" },
    },
    {
      id: "city-buildings",
      type: "fill-extrusion",
      source: citySource,
      "source-layer": "objects",
      minzoom: 13,
      filter: [
        "all",
        ["==", ["get", "class"], "buildings"],
        [
          "!",
          [
            "any",
            ["==", ["get", "outline_only"], true],
            ["==", ["get", "outline_only"], "true"],
            ["==", ["get", "outline_only"], 1],
          ],
        ],
        // Ground-level OSM parts stack on the outer shell and z-fight in fill-extrusion.
        [
          "!",
          [
            "all",
            ["has", "tags"],
            ["<=", ["coalesce", ["get", "base_m"], 0], 0],
            [
              "!",
              [
                "in",
                ["coalesce", ["get", "tags"], ""],
                ["literal", ["", "{}", "{\"building:part\":\"no\"}"]],
              ],
            ],
            [
              "!=",
              ["index-of", "\"building:part\"", ["get", "tags"]],
              -1,
            ],
          ],
        ],
      ],
      paint: {
        "fill-extrusion-height": ["coalesce", ["get", "height_m"], 5],
        "fill-extrusion-base": ["coalesce", ["get", "base_m"], 0],
        "fill-extrusion-color": [
          "interpolate",
          ["linear"],
          ["coalesce", ["get", "height_m"], 5],
          4,
          "#c3b4a0",
          15,
          "#b7b2a1",
          45,
          "#a5b1ac",
          100,
          "#91a7a5",
        ],
        "fill-extrusion-vertical-gradient": false,
        "fill-extrusion-opacity": 1,
      },
    },
    ...(
      ["greenery", "places", "transit", "furniture", "traffic"] as CityClass[]
    ).flatMap(pointLayers),
    {
      id: "city-place-names",
      type: "symbol",
      source: citySource,
      "source-layer": "objects",
      minzoom: 17.4,
      filter: [
        "all",
        ["==", ["get", "class"], "places"],
        ["!=", ["get", "name"], ""],
      ],
      layout: {
        "text-field": ["get", "name"],
        "text-font": ["Noto Sans Regular"],
        "text-size": 11,
        "text-offset": [0, 1.2],
        "text-max-width": 13,
      },
      paint: {
        "text-color": "#443759",
        "text-halo-color": "#fffdf5",
        "text-halo-width": 1.4,
      },
    },
  ];
  for (const layer of layers) {
    if ("filter" in layer && layer.filter)
      layer.filter = [
        "all",
        layer.filter as import("maplibre-gl").ExpressionSpecification,
        ["!=", ["get", "source"], "cv"],
      ];
  }
  layers.push({
    id: "city-cv-review",
    type: "symbol",
    source: citySource,
    "source-layer": "objects",
    minzoom: 15,
    filter: ["==", ["get", "source"], "cv"],
    layout: {
      "icon-image": "city-icon-cv",
      "icon-size": ["interpolate", ["linear"], ["zoom"], 15, 0.62, 20, 0.88],
      "icon-allow-overlap": true,
      ...cityMarkerLayout,
    },
  });
  return layers;
}

const roadTypes = [
  "motorway",
  "trunk",
  "primary",
  "secondary",
  "tertiary",
  "residential",
  "unclassified",
  "living_street",
  "service",
  "motorway_link",
  "trunk_link",
  "primary_link",
  "secondary_link",
  "tertiary_link",
  "road",
  "track",
];
function roadFilter(): import("maplibre-gl").ExpressionSpecification {
  return [
    "all",
    ["==", ["geometry-type"], "LineString"],
    ["==", ["get", "class"], "ground"],
    ["in", ["get", "subclass"], ["literal", roadTypes]],
  ];
}
function roadWidth(
  casing: number,
): import("maplibre-gl").ExpressionSpecification {
  return [
    "interpolate",
    ["exponential", 1.8],
    ["zoom"],
    16,
    [
      "match",
      ["get", "subclass"],
      ["motorway", "trunk", "primary"],
      5 + casing,
      3 + casing,
    ],
    20,
    [
      "match",
      ["get", "subclass"],
      ["motorway", "trunk", "primary"],
      35 + casing,
      ["secondary", "tertiary"],
      28 + casing,
      "service",
      12 + casing,
      22 + casing,
    ],
  ];
}

function drawMapPin(
  c: CanvasRenderingContext2D,
  color: string,
  stroke = "#fffdf3",
) {
  c.fillStyle = color;
  c.strokeStyle = stroke;
  c.lineWidth = 2.2;
  c.beginPath();
  c.moveTo(16, 30.5);
  c.bezierCurveTo(5.8, 21.2, 5.8, 10.2, 16, 5.2);
  c.bezierCurveTo(26.2, 10.2, 26.2, 21.2, 16, 30.5);
  c.closePath();
  c.fill();
  c.stroke();
  c.beginPath();
  c.fillStyle = "#fffdf3";
  c.arc(16, 11.5, 5.2, 0, Math.PI * 2);
  c.fill();
}

export function cityIcons(map: CityMap, requested?: string) {
  const icons: { group: string; color: string; icon: string }[] =
    Object.entries(cityClasses).map(([group, { color, icon }]) => ({
      group,
      color,
      icon,
    }));
  icons.push(
    { group: "food", color: "#905c35", icon: "☕" },
    { group: "health", color: "#456f74", icon: "+" },
    { group: "bank", color: "#446f53", icon: "$" },
    { group: "stop", color: "#b53a34", icon: "—" },
    { group: "signal", color: "#2d4d4b", icon: "⋮" },
    { group: "crossing", color: "#3c626a", icon: "≡" },
    { group: "lamp", color: "#866037", icon: "✦" },
    { group: "cv", color: "#ac4a86", icon: "✓" },
  );
  let context: CanvasRenderingContext2D | undefined;
  for (const { group, color, icon } of icons) {
    const id = "city-icon-" + group;
    if ((requested && requested !== id) || map.hasImage(id)) continue;
    if (!context) {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 32;
      const created = canvas.getContext("2d", { willReadFrequently: true });
      if (!created) return;
      context = created;
    }
    const c = context;
    c.clearRect(0, 0, 32, 32);
    drawMapPin(c, color);
    c.fillStyle = color;
    c.font = "bold 14px system-ui";
    c.textAlign = "center";
    c.textBaseline = "middle";
    if (group === "greenery") {
      c.fillStyle = "#fffdf3";
      c.beginPath();
      c.moveTo(16, 5.5);
      c.lineTo(24.5, 14);
      c.lineTo(19, 14);
      c.lineTo(19, 16.5);
      c.lineTo(13, 16.5);
      c.lineTo(13, 14);
      c.lineTo(7.5, 14);
      c.closePath();
      c.fill();
    } else if (group === "stop") {
      c.fillStyle = "#fffdf3";
      c.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = ((i + 0.5) * Math.PI) / 4,
          x = 16 + 8.5 * Math.cos(a),
          y = 11.5 + 8.5 * Math.sin(a);
        if (i === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
      c.closePath();
      c.fill();
    } else {
      c.fillStyle = "#fffdf3";
      c.font = group === "crossing" ? "bold 16px system-ui" : "bold 14px system-ui";
      c.fillText(icon, 16, group === "lamp" ? 12 : 11.8);
    }
    map.addImage(id, c.getImageData(0, 0, 32, 32), { pixelRatio: 2 });
  }
}
