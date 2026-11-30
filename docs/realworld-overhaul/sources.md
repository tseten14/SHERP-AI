# Geographic inventory and validation

## What is in the scene

The simulation reads the configured PostGIS release first and can reconstruct Ann Arbor from the packaged, read-only MBTiles archive if the database is unavailable. Elsewhere it decodes OpenFreeMap vector tiles. The worker validates longitude, latitude, geometry nesting, distinct line vertices and closed polygon rings with nonzero area before constructing meshes and the object inspector. The inspector reports counts of invalid and duplicate source records excluded during normalization. Tags and historical text booleans are normalized once before rendering. These structural checks establish that a record can be drawn. Independent positional accuracy, completeness and acquisition dates remain unknown where the release supplies no evidence.

The local archive's search table stores many paths, areas and some places as representative points. The previous scene loader silently dropped much of the sidewalk network and retained only the largest tile fragment of each building. The revised loader uses full-resolution indexed road geometry, reconstructs other geometry from the released vector tiles and preserves the original point coordinates when available. Where a single tile contains a whole feature, it uses that version. Where a feature crosses tile seams, it unions matching polygon fragments and clips matching line fragments to their owning tile. Stable source IDs join tile attributes to the source geometry.

At the 22,000-record ceiling, streets used for driving and building footprints receive priority. Other categories share the remaining budget. The inspector uses a spatial index and measures distance to the actual local line or polygon, including courtyard holes. A clicked surface constrains the search to compatible objects. The returned geographic coordinate for a line or surface is a representative anchor. Per-feature attributes include physical tags supplied by the source, the provenance of a building height, source snapshot and available contributor information. The city release already reconciles matching point classes across publishers within five metres and retains the source references. Distinct nearby records with the same publisher stay separate.

## Sources and decisions

| Source | Integration decision and limitations |
| --- | --- |
| OpenStreetMap | The packaged release reports an OSM snapshot of November 22, 2026 at 21:20:48 UTC and a November 23 build. This dates the extract. Individual survey dates can be older. Roadways, distinct sidewalk lines, crossings, entrances, addresses where tagged, signage, hydrants, furniture, charging stations and building attributes retain their source IDs. OSM data is ODbL. [Copyright and attribution](https://www.openstreetmap.org/copyright) |
| OpenFreeMap / OpenMapTiles | The global fallback stitches buffered fragments using provider IDs, clips its inventory to the requested frame and handles coordinates across the antimeridian. It reads the POI layer and preserves available names, oneway, access, bridge, tunnel and surface fields. Named shops, cafés, schools and other POIs can be inspected. Railway centerlines never become driveable routes. Global scene detail depends on the source tile and mapped tags. A direct decode of San Francisco tile 14/2620/6332 from release 20261122_124456_pt yielded 6,242 tile records including 4,219 POI-class records before scene clipping. OSM data is ODbL and the OpenMapTiles schema is CC BY 4.0. [OpenFreeMap credits](https://openfreemap.org/quick_start/) · [OpenMapTiles schema](https://openmaptiles.org/docs/schema/) |
| Ann Arbor municipal inventories | The existing municipal tree and park amenity records retain their coordinates, source IDs and publisher names. The CKAN records for both inventory datasets returned “License not specified” on November 29, 2026. The inspector states that limitation. The implementation uses the existing packaged records. The current portal update time does not establish the date of this snapshot. [Street trees](https://data.a2gov.org/city-of-ann-arbor/street-trees) · [Park amenities metadata](https://ckan.a2gov.org/api/3/action/package_show?id=park-amenities) |
| FHWA National Bridge Inventory | Added 91 inventory reference points from the public-domain 2025 Michigan release within the local archive extent, comprising 82 bridge records and nine culverts. Each exposes its Michigan structure ID, facility, feature crossed and reported structure length in metres. FHWA coordinates can denote a point at one end or another consistent reference location along the structure. The fetched file provides no per-record horizontal accuracy or survey datum. The points support inspection. Existing mapped roads continue to define road geometry and driving paths. [FHWA 2025 download](https://www.fhwa.dot.gov/bridge/nbi/ascii2025.cfm) · [USDOT license](https://data.transportation.gov/Roadways-and-Bridges/National-Bridge-Inventory/pced-83j4) · [Coordinate coding guide](https://www.fhwa.dot.gov/bridge/mtguide.pdf) |
| Terrain and laser-derived heights | The existing Terrarium service supplies scene elevations. A zoom level is a tile sampling scale. It does not establish vertical accuracy or source resolution. The PostGIS release may supply derived heights for individual buildings with qualifying lidar coverage. A flat fallback has unknown absolute elevation. USGS 3DEP products have unrestricted access, with resolution and acquisition dates available per product. The renderer labels sensor visualizations as simulated. [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) · [USGS 3DEP](https://www.usgs.gov/3d-elevation-program/) |
| Overture Places | The existing optional importer retains release IDs and filters by upstream contributor licenses. The shipped archive manifest names OSM, municipal parks, municipal trees and EPA FRS. No Overture count is included in the measured coverage below. [Overture attribution](https://docs.overturemaps.org/attribution/) |
| TheRide GTFS | AAATA offers schedules and a developer API subject to purpose restrictions and a required permission credit. No agency feed was redistributed. Mapped stop and platform records have their own source identities. Scenario vehicles do not represent live transit service. [AAATA developer terms](https://www.theride.org/business/software-developers) |
| Additional land-cover and footprints | The national canopy product's 30 m cells describe canopy percentages, too coarse to position individual trees. Google Open Buildings v3's published geographic coverage excludes Michigan. Microsoft's predicted footprints would require reconciliation and a local accuracy evaluation before mixing them with the city geometry. [MRLC land cover](https://www.mrlc.gov/data) · [Google Open Buildings](https://sites.research.google/gr/open-buildings/) · [Microsoft GlobalMLBuildingFootprints](https://github.com/microsoft/GlobalMLBuildingFootprints) |

## 3D assets and licensing

The shipped pavement material uses locally compressed derivatives of Poly Haven's CC0 source. Its source record identifies the color and normal maps. Road shape, width and direction still come from geographic data. [Poly Haven licensing](https://polyhaven.com/license) · [Packaged material record](../../apps/web/public/realworld/ASPHALT_LICENSE.txt)

Kenney's CC0 City Kit offers modular road pieces, signs and traffic lights. Prefabricated road segments would require reshaping to match the source network and the terrain. This version builds pavement directly from the mapped geometry and places sign and signal geometry at sourced positions. [City Kit (Roads)](https://kenney.nl/assets/city-kit-roads)

Quaternius's eight-model CC0 Cars Pack is available in FBX, OBJ and Blender formats. It is an option for additional visual variants after conversion and verification of wheel positions, dimensions and axes. The shipped vehicle renderer retains its existing steerable wheel model. Downloadable Sketchfab models carry individual licenses, and its Download API ordinarily requires an authenticated user. The shipped simulator serves its assets locally and has no dependency on model-library accounts. [Quaternius Cars Pack](https://quaternius.com/packs/cars.html) · [Sketchfab Download API requirements](https://sketchfab.com/developers/download-api/guidelines)

## Reproduce the bridge extract

From the repository root, download the dated file and regenerate the extract in a temporary location.

```sh
curl --fail --location 'https://www.fhwa.dot.gov/bridge/nbi/2025/delimited/MI25.txt' -o /tmp/MI25.txt
python3 data-pipeline/ann-arbor-bridge-inventory.py /tmp/MI25.txt /tmp/ann-arbor-bridges-2025.json
cmp /tmp/ann-arbor-bridges-2025.json apps/web/map-data/ann-arbor-bridges-2025.json
```

The source file had 11,397 Michigan records and SHA-256 `34ace0463a50e03fa25d60b215f776c4016455ef256dc9712e1d7a9c31808d02`. The importer filters Michigan and Washtenaw County records to the archive bounds, validates DMS fields, preserves leading zeroes in IDs and rejects duplicate IDs. Both service backends add this small extract at query time. The extract ships with the application.

## Measured coverage

The full archived **source inventory** includes 3,022 entrance records, 106 traffic signs, 84 drinking-water fixtures, 55 post boxes and 35 charging stations. These totals describe the extract boundary. Physical completeness has not been measured. In an independent read of the **packaged archive**, the 250 m campus window yielded 1,526 records, including 86 entrances, 236 footways and 99 sidewalks. A 500 m Main/Huron window yielded 6,820 records, including three charging stations, four post boxes and 11 drinking-water fixtures, before the supplemental federal bridge inventory.

The table shows **one headless Chromium worker run per scene** on November 29, 2026. The packed simulation worker executed its real acquisition and meshing paths against the local application API and the configured external tile sources. Round-trip time includes acquisition, geometry construction and transfer back to the browser, with warm caches possible between adjacent scenes. It excludes upload to the GPU and presentation of a frame. Record counts are inspectable objects. Building counts refer to rendered polygons, which can differ from the number of source records.

| Scene center (longitude, latitude) | Radius | Source | Objects | Building polygons | Road/path pieces | Trees rendered | FHWA points | Terrain relief | Round trip |
| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Central campus (−83.73825, 42.27695) | 250 m | PostGIS | 1,519 | 113 | 457 | 243 | 0 | 6.2 m | 563 ms |
| Main and Huron (−83.7488, 42.2816) | 500 m | PostGIS | 6,812 | 922 | 1,323 | 2,955 | 1 | 29.2 m | 289 ms |
| Burns Park neighborhood (−83.729, 42.263) | 500 m | PostGIS | 4,533 | 1,221 | 657 | 2,167 | 0 | 21.4 m | 206 ms |
| US-23 / I-94 interchange (−83.68506944, 42.22554167) | 500 m | PostGIS | 281 | 40 | 195 | 0 | 3 | 14.4 m | 167 ms |
| Rural Lodi Township (−83.835, 42.173) | 500 m | OpenFreeMap | 17 | 25 | 5 | 0 | 0 | 11.1 m | 213 ms |
| Central campus (−83.73825, 42.27695) | 2,000 m | PostGIS, capped | 21,981 | 10,194 | 3,481 | 1,176 | 11 | 67.2 m | 1,070 ms |
| San Francisco hillside (−122.4194, 37.7749) | 250 m | OpenFreeMap | 393 | 192 | 254 | 0 | 0 | 9.9 m | 151 ms |

All seven requests completed with zero missing inventory tiles. The 2 km scene reported its cap. A separate clean worker received HTTP 503 for every DEM request. It delivered 1,519 inspectable records and a zero-relief campus grid in 97 ms, with unknown origin elevation. The terrain request has a separate timeout so a slow elevation service cannot exhaust the full inventory deadline.

Eight focused tests passed across `realworld-inventory.spec.ts` and `archive-quality.spec.ts`. They cover exact point bounds, source dates, recovery of real sidewalks and entrances, identity uniqueness, mixed-class budgets, geometry validation, polygon holes, picking on long roads, display of source metadata, the location of a known FHWA structure, rejection of malformed multi-geometries and collinear rings, legacy property normalization, plus feature anchoring and tile stitching across the antimeridian. Field context and footprint-height accuracy have not been independently surveyed.
