/* Share satellite imagery and terrain definitions between the two emissions maps. */
import type { StyleSpecification } from "maplibre-gl";

/** Keyless basemap + terrain sources.
 *  - Esri World Imagery: free satellite raster tiles (attribution required).
 *  - AWS "terrarium" DEM (Nextzen/Mapzen terrain tiles, AWS Open Data): free
 *    elevation tiles that give the map real 3-D relief with no API token. */
const SATELLITE_TILES =
  "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
const TERRAIN_TILES =
  "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";

export function imagerySources(): StyleSpecification["sources"] {
  return {
    satellite: {
      type: "raster",
      tiles: [SATELLITE_TILES],
      tileSize: 256,
      maxzoom: 19,
      attribution:
        'Imagery &copy; <a href="https://www.esri.com/">Esri</a>, Maxar, Earthstar Geographics',
    },
    terrain: {
      type: "raster-dem",
      tiles: [TERRAIN_TILES],
      tileSize: 256,
      maxzoom: 13,
      encoding: "terrarium",
      attribution: "Elevation: Nextzen / AWS Open Data",
    },
  };
}
