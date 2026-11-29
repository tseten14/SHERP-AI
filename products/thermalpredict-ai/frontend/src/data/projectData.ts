/**
 * Single source of truth for numbers and copy shown in the app.
 * Aligns with repo `train_test_split.json`, `backend/ml/thermalgen_end_to_end.ipynb` CFG
 * (`EMBED_VECTOR_DIM`, `IMAGE_SIZE`, `NUMERIC_META_COLS`), and processed manifests.
 * Update when your dataset or notebook defaults change.
 */

/** Count of keys in `train_test_split.json` at repo root (paired RGB/thermal ids). */
export const TRAIN_PAIR_COUNT = 418;

/** Rows in `backend/ml/artifacts/test_manifest_processed.csv` when generated (smoke setup often mirrors train paths). */
export const TEST_MANIFEST_ROW_COUNT = 418;

/** `NUMERIC_META_COLS.length` in the end-to-end notebook (weather + time cyclics + lat/lng norms). */
export const NUMERIC_CONDITIONING_FEATURES = 15;

/** `EMBED_VECTOR_DIM` in notebook CFG (learned/placeholder embedding channel). */
export const EMBEDDING_DIM = 128;

/** `IMAGE_SIZE` in notebook CFG (letterboxed RGB and thermal). */
export const IMAGE_SIZE_CFG = 256;

export const datasetCards = [
  {
    label: "Training pairs",
    value: String(TRAIN_PAIR_COUNT),
    desc: "Entries in `train_test_split.json` (paired RGB + thermal filenames).",
  },
  {
    label: "Test-manifest rows",
    value: String(TEST_MANIFEST_ROW_COUNT),
    desc: "RGB rows in `test_manifest_processed.csv` from the notebook pipeline (current smoke split; not a separate held-out set unless you define one).",
  },
  {
    label: "Numeric conditioning",
    value: String(NUMERIC_CONDITIONING_FEATURES),
    desc: "Notebook `NUMERIC_META_COLS`: weather scalars, hour/day cyclics, wind direction sin/cos, normalized lat/lng.",
  },
  {
    label: "Embedding dim",
    value: `${EMBEDDING_DIM}-dim`,
    desc: "Notebook `EMBED_VECTOR_DIM` passed to the conditional head (AlphaEarth off in default CFG; vector is still allocated).",
  },
  {
    label: "Location",
    value: "Per capture",
    desc: "Lat/lng and timestamp in `Weather_data_and_code/drone_and_weather_metadata.json` (stubs from `scripts/prepare_end_to_end_data.py` unless you replace them).",
  },
  {
    label: "Weather source",
    value: "Open-Meteo-style",
    desc: "Field names align with Open-Meteo-style historical weather used for conditioning experiments.",
  },
] as const;

/** Representative weather row shown on the Dataset page (from project metadata template, not random). */
export const representativeWeather = {
  title: "Weather metadata (representative capture)",
  subtitle:
    "Example fields aligned with the demo API payload and drone_and_weather_metadata.json schema.",
  fields: [
    { label: "Temperature", value: "32°F", accent: "text-thermal-orange" as const },
    { label: "Humidity", value: "65%", accent: "text-thermal-purple" as const },
    { label: "Wind speed", value: "8 mph", accent: "text-foreground" as const },
    { label: "Wind direction", value: "180° (S)", accent: "text-foreground" as const },
    { label: "Solar radiation", value: "850 W/m²", accent: "text-thermal-yellow" as const },
    { label: "Cloud cover", value: "20%", accent: "text-muted-foreground" as const },
  ],
} as const;

/** Landing page stat strip — same constants as `datasetCards` / notebook CFG. */
export const landingStats = [
  {
    key: "pairs",
    label: "Training pairs",
    value: String(TRAIN_PAIR_COUNT),
    desc: "Paired RGB + thermal (`train_test_split.json`)",
  },
  {
    key: "emb",
    label: "Embedding dim",
    value: String(EMBEDDING_DIM),
    desc: "Notebook `EMBED_VECTOR_DIM`",
  },
  {
    key: "meta",
    label: "Numeric meta",
    value: String(NUMERIC_CONDITIONING_FEATURES),
    desc: "Notebook `NUMERIC_META_COLS`",
  },
  {
    key: "res",
    label: "Input size",
    value: String(IMAGE_SIZE_CFG),
    desc: "Letterboxed px (`IMAGE_SIZE` in CFG)",
  },
] as const;

/** Deterministic thermal-style tile colors for the hero (inferno-like, no Math.random). */
export const heroThermalTileColors: string[] = [
  "#2c115f", "#51127c", "#721f81", "#932b80", "#b73779", "#d3436e", "#e75263", "#f46f44",
  "#f99555", "#fcbc57", "#f0f921", "#2c115f", "#721f81", "#b73779", "#e75263", "#fcbc57",
  "#51127c", "#932b80", "#d3436e", "#f46f44", "#f0f921", "#2c115f", "#721f81", "#e75263",
  "#932b80", "#d3436e", "#f99555", "#fcbc57", "#51127c", "#b73779", "#f46f44", "#f0f921",
  "#2c115f", "#721f81", "#b73779", "#e75263", "#f99555", "#51127c", "#932b80", "#d3436e",
  "#f46f44", "#fcbc57", "#f0f921", "#2c115f", "#721f81", "#e75263", "#f99555", "#fcbc57",
];

export interface LeaderboardRow {
  team_name: string;
  psnr: number;
  ssim: number;
  lpips: number;
  note?: string;
}

/** Only evaluated / reported runs — no placeholder teams. */
export const leaderboardRows: LeaderboardRow[] = [
  {
    team_name: "ThermalGen baseline (xjh19972)",
    psnr: 24.37,
    ssim: 0.743,
    lpips: 0.198,
    note: "Pretrained ThermalGen checkpoint; metrics on project test split.",
  },
];

/** Default metadata sent with `/api/predict` from the Demo page (Ann Arbor reference capture). */
export const demoApiMetadata = {
  lat: 42.2808,
  lng: -83.743,
  weather: {
    temp: 32,
    humidity: 65,
    windspeed: 8,
    wind_dir: 180,
    radiation: 850,
    cloud_cover: 20,
  },
} as const;
