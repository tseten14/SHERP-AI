# Ann Arbor building evidence

The near scene keeps original OSM footprint IDs, geometry, courtyards and mapping tags. Roof samples join only matching, intact polygons. Collision, picking and inspection use the same feature attributes, and a stable source ID lets the skyline renderer suppress distant duplicates.

## Sources and coverage

| Source | Application and limits |
| --- | --- |
| OSM archive revision `47367b58ca079b91` | Footprints, storey counts, roof tags and addresses. The OSM-derived database is available under ODbL. |
| USDA NAIP 2022 | High-resolution central imagery and the surrounding orthophoto supply historical roof colors for 5,399 buildings. Sun, shadows and parallax affect appearance. Explicit mapped colors retain precedence. |
| USGS 3DEP / NRCS Washtenaw 2016 survey | 125 estimates above nearby classified ground and four additional covered roof sections. Construction may have changed since acquisition. The collection identifier includes the later LAS publication year. |
| City of Ann Arbor building inventory | Local independent comparison using 35,112 municipal polygons. The CKAN record has no license and the ArcGIS layer names Woolpert and the City as copyright holders. City terms make a copyright exception. Distributed assets contain no municipal polygons, identifiers or per-record heights. |
| U-M Bentley Historical Library and Board of Regents | Verify landmarks, architecture and the published tower dimensions. Local model proportions are estimated. |
| w_lemay, architectural photographs | The 467 KiB atlas loads for matched landmarks. Static captured light and reflections remain visible alongside scene lighting. |

[USDA imagery](https://imagery.geoplatform.gov/iipp/rest/services/NAIP/NAIP2022_CONUS/ImageServer) · [USGS survey](https://s3-us-west-2.amazonaws.com/usgs-lidar-public/USGS_LPC_MI_31Co_Washtenaw_2016_LAS_2019/ept.json) · [City catalog](https://data.a2gov.org/@city-of-ann-arbor/building-footprints) · [Municipal field definitions](https://a2maps.a2gov.org/a2arcgis/rest/services/OSI/BuildingFootprints/MapServer/0/metadata) · [City terms](https://engage.a2gov.org/terms-use) · [OSM data licensing](https://www.openstreetmap.org/copyright)

## Architecture and materials

Burton Memorial Tower's published overall height is 58.52 m. The old OSM tag gives 65 m and remains available in the inspector. The model places the bell-chamber floor at the documented 36.58 m. Its five geometric bays, recessed piers, four photographic clocks and modeled bell reveal the carillon from oblique angles. The hands show the photographed time. [Bentley archive](https://bentley.umich.edu/discover/bentley-materials/campus-tour/building-index/burton-tower/) · [U-M Regents](https://regents.umich.edu/files/meetings/06-10/2010-6-IX-6.pdf)

Angell Hall's State Street frontage has eight freestanding fluted Doric columns, a recessed photographic back wall, capitals, steps and the photographed carved frieze. Its roof uses 1,469 interior laser cells. Hill Auditorium keeps its structural parts. Three qualified for independent roof reconstructions from 438, 109 and 668 cells respectively. Each source photograph covers one facade. Repeated adjacent bays and the tower's other sides use the same registered treatment. [Bentley archive](https://bentley.umich.edu/discover/bentley-materials/campus-tour/building-index/angell-hall/) · [U-M campus guide](https://sites.lsa.umich.edu/greekcampus/centralcampus/angell-hall/)

The photographic texture atlas and photographic portions of these renders adapt two photographs by **w_lemay** under **CC BY-SA 2.0**. Modifications include cropping, inverse projective rectification, opening masks and atlas packing. The licensed originals and license are linked in the distributed attribution. [Photography attribution](../../apps/web/public/realworld/capture/campus-facades-license.txt)

[Angell Hall before](geography-scenes/before/angell-portico.jpg) · [Angell Hall after](geography-scenes/after/angell-portico.jpg) · [Burton Tower before](geography-scenes/before/burton-carillon.jpg) · [Burton Tower after](geography-scenes/after/burton-carillon.jpg)

Commercial frames, sills, transoms and shop windows require a qualifying frontage facing a parallel named road. Address streets must agree when recorded. Storey spacing uses mapped level counts where plausible. Street-facing detail is illustrative. Recorded doors and businesses retain their independent source records.

## Independent geometry and height checks

The comparison examines **12,875** intact archival building polygons. Feature fragments sharing an OSM ID were dissolved first. A spatial index finds municipal candidates. Acceptance requires intersection-over-union ≥ 0.75, a lead of at least 0.20 over the runner-up and a one-to-one assignment. **3,330** polygon pairs met those criteria. Median IoU was **0.804**, with 10th and 90th percentiles of **0.759 and 0.881**. This measures agreement between these two sources. Their differences include new, missing, ambiguous and differently delineated buildings.

Among 79 uniquely matched roofs eligible for the area-based heuristic and the new laser estimator, median absolute difference from the municipal average fell from **4.037 m to 1.056 m**, and the 90th percentile fell from **9.092 m to 3.876 m**. Median signed difference changed from **−4.037 m to +0.453 m**. This uses identical buildings and the municipal average-height field, converted from feet. A historical surface 90th percentile and a municipal building average measure different physical quantities. Existing verified heights or prior LiDAR estimates retain precedence over the generic estimator. [Machine-readable measurements and source hashes](geography-validation.json)

Estimation erodes the footprint, requires well-supported neighboring ground, rejects steep perimeter terrain and compares alternating four-cell interior patches. Across the 125 accepted historical-height estimates the median disagreement between the two spatial supports was **0.06 m** and its 90th percentile was **0.592 m**. Roof color sampling removes deeply shadowed, overexposed and likely vegetated pixels and requires at least 12 valid pixels and 60% retained coverage.

An archive test at 42.2788 N, 83.7415 W loaded **1,367** building and part records in a 700 m window. **1,167** received historical roof colors and **106** received eligible relative heights. Regression tests compare inspector and collision surfaces, preserve mapped heights, reject moved footprints and verify footprint-registered architectural models.

## Reproduction

The GeoJSONSeq input is the z16 OSM export consumed by `data-pipeline/skyline.py`. The surface cache is produced by `data-pipeline/reality-capture.py`. The optional municipal input is the city catalog's original GeoJSON. Authoritative imagery controls and the required original photo dimensions are encoded in the bake. Python dependencies are NumPy, SciPy, Shapely 2 and Pillow.

```sh
python data-pipeline/building-evidence.py footprints.geojsonl surfaces.npz apps/web/public/realworld apps/web/public/realworld/capture/building-evidence.json docs/reality-plus/geography-validation.json --city city.geojson
python data-pipeline/landmark-roofs.py surfaces.npz footprints.geojsonl apps/web/src/features/realworld/landmark-survey.json
python data-pipeline/campus-facades.py Angell-original.jpg Burton-original.jpg apps/web/public/realworld/capture/campus-facades.webp
node docs/reality-plus/geography-capture.mjs http://127.0.0.1:3000 docs/reality-plus/geography-scenes/after Reality+
```

Open World samples roofs in `js/aerial.js`, builds footprint geometry in `js/buildings.js` and controls scene detail in `js/chunks.js`. SherpAI samples bounded, published imagery offline, rejects changed building footprints and separates photographic materials from procedural frontage detail.
