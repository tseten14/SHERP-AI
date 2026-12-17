import { APP_TITLE, LAYERS, MAP_CENTER, MAP_ZOOM, STUDY_AREA } from "./config";

export interface AreaLayers {
  candidates: string;
  confirmedCellsScanDone: string;
  confirmedCellsScanLive: string;
}
export interface AreaConfig {
  slug: string;
  label: string;
  mapCenter: [number, number];
  mapZoom: number;
  layers: AreaLayers;
  dataAvailable: boolean;
}

export const DEFAULT_AREA = STUDY_AREA;
export const AREAS: Record<string, AreaConfig> = {
  [DEFAULT_AREA]: {
    slug: DEFAULT_AREA,
    label: APP_TITLE,
    mapCenter: MAP_CENTER,
    mapZoom: MAP_ZOOM,
    layers: LAYERS,
    dataAvailable: true,
  },
};
