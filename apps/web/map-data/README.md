# Ann Arbor city inventory

The packaged snapshot covers longitude −83.835 to −83.645 and latitude 42.205 to 42.345. The API serves generalized clusters at zooms 13–14 and object tiles at 15–16, overzoomed by MapLibre. The build expands the archive. Search and driving work with that snapshot on Node 22.13 or later. Run `npm run dev:local` from the repository root to use the laptop PostGIS inventory, or set `MAP_DATABASE_URL` to the generated local connection. Set `MAP_RECORD_RUNS=1` to persist completed trips.

## Sources and redistribution

| Source | Coverage and terms |
| --- | --- |
| [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) via [Geofabrik Michigan](https://download.geofabrik.de/north-america/us/michigan.html) | ODbL 1.0. Roads, buildings, land use, businesses, transit, signals, crossings and furniture. The distributed derived database is available under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). |
| [City street trees](https://data.a2gov.org/city-of-ann-arbor/street-trees) and [park amenities](https://data.a2gov.org/city-of-ann-arbor/park-amenities) | City-owned inventory, including species and diameter where recorded, park benches, bicycle racks, fountains, playgrounds and parking. The [City terms](https://engage.a2gov.org/terms-use) identify public-domain city material subject to specified exceptions. |
| [Ann Arbor Transportation Map](https://data.a2gov.org/city-of-ann-arbor/transportation-map), [Washtenaw County](https://www.washtenaw.org/maps) | Other published viewers exist. The snapshot uses OSM for bike infrastructure, signals and bus stops. Layer-specific redistribution rights for third-party transit and county assets were not established here. |
| [Mapillary map features](https://help.mapillary.com/hc/en-us/articles/4407521157138-Downloading-map-data-via-the-Mapillary-web-app) | Optional authenticated v4 point/sign tile import. Mapillary applies its map-data and commercial terms. The public snapshot excludes these records. Image licensing is distinct from feature licensing. |

The manifest at `/api/map/city` records exact class counts, extraction bounds, source names and the OSM input checksum and timestamp. The ingestion script preserves cross-source point matches by subclass within five metres. The scheduled GitHub workflow downloads the Michigan extract and both City inventories each Monday and builds a snapshot artifact. The workflow builds an archive artifact. The laptop database loads the packaged inventory on its first startup. [Local database guide](../../../data-pipeline/README.md)

For an authorized Mapillary refresh, install `mercantile` and `mapbox-vector-tile` alongside `osmium`, supply `MAP_MAPILLARY_TOKEN`, and add `--mapillary` to the ingestion command in the workflow. Use a separate database/archive if the intended distribution differs. The OSM extract supplies way and node data and turn restriction references. Rendering beyond the extraction bounds uses OpenFreeMap.

## Imagery verification

Run `python -m pip install -r services/map-detect/requirements.txt` in the detector environment, then `python services/map-detect/server.py`. It serves `/api/detect` on loopback port 8047. The first start downloads Torchvision SSDLite COCO weights. Configure the web backend with `MAP_DETECT_URL`, `MAP_MAPILLARY_TOKEN`, `MAP_DATABASE_URL` and `MAP_ENABLE_CV=1`. A remote deployment needs a reachable authenticated detector service. `MAP_DETECT_TOKEN` is shared by the web backend and detector.

The detector recognizes benches, hydrants, stop signs and traffic lights. It displays image boxes after inference and estimates positions from horizontal bearings across two perspective images of the same sequence. Ambiguous matches and poorly conditioned intersections stay image-only. This approximation is sensitive to camera pose, lens distortion and occlusion. Image checks cover supported classes in the estimated field of view. “Not seen” describes a single image. Unmatched geolocated detections enter the PostGIS `cv_review_queue` with `verified=false`.

Map simulation separately uses local feature tiles and the routing profile. A stop at a mapped signal is a simulated stop, independent of the real signal phase.
