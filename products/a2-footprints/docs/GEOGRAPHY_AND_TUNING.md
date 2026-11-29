# Geography, imagery and model tuning

| Setting | Ann Arbor choice |
| --- | --- |
| Viewport | 42.2808° N, 83.7430° W, zoom 13 |
| Scan extent | 2025 Census TIGER/Line incorporated place 2603000. The grid is clipped to the city polygon, including its multipart boundaries and enclaves. |
| Exchange and storage CRS | EPSG:4326 for PostGIS geometry, GeoJSON, and imagery extent. |
| Measurement CRS | EPSG:32617 for grid placement, centroids used for assigning cells, areas, duplicate IoU, geometry simplification, and GIS exports. |
| Grid | 500 m square cores with 30 m of inference context on each side. The map shows the scan grid by default. Toggle it under Layers. |
| Imagery | Esri World Imagery basemap. Public-domain USGS NAIP Plus for segmentation with a minimum 160 m extent and 480 px floor. Fit image dimensions to WGS84 extent aspect. |
| Shape filters | 5–24,000 m² allows small garages and campus or industrial roofs. Minimum compactness of 0.07 keeps irregular buildings. Simplify with a 0.20 m tolerance. |
| Mask heuristics | Vegetation fraction 0.76, low-contrast cap 20, and conservative uniform-ground filtering. Tune on campus, downtown, and residential examples before unattended scans. |
| Duplicate matching | Initial IoU threshold 0.60. Existing overlap and containment safeguards catch near-identical or nested masks. Visually inspect adjacent and attached roofs before batch approval. |
| Baseline | Microsoft US Building Footprints v2 Michigan archive, polygon-clipped to the Census boundary. |
| Reference study data | Optional WGS84 polygons in `backend/pipeline/data/reference-strata/reference_strata.geojson`. Document its source, date and meaning before using the sampling frame. |

The app shows city-grid completion by count and computes area covered separately. City limits include edges and water. The inference service examines rectangular context around each clipped cell, then city and ownership rules decide what is saved. Supplemental imagery can be wired through `SCAN_IMAGERY_URL` in the backend and the frontend satellite tile setting. Use an Esri-compatible export endpoint and update attribution for the replacement layer.

Esri’s World Imagery extraction terms apply to its ArcGIS workflow. The app retains Esri for display and uses imagery from The National Map for segmentation. Map services and data available from U.S. Geological Survey, National Geospatial Program. Candidate missing means a confirmed detection appears absent from the comparison dataset. Baseline gap means a baseline polygon lacks a qualifying active detection. Either difference may reflect imagery vintage, a changed footprint, or model error.

Sources and alternative datasets.

- [Census TIGER/Line 2025 places](https://www2.census.gov/geo/tiger/TIGER2025/PLACE/)
- [Census Ann Arbor incorporated place map](https://www2.census.gov/geo/pvs/bas/bas25maps/st26_mi/incplace/p2603000_ann_arbor/BAS25P12600003000.pdf)
- [Microsoft US Building Footprints](https://github.com/Microsoft/USBuildingFootprints)
- [City of Ann Arbor building footprints](https://data.a2gov.org/%40city-of-ann-arbor/building-footprints)
- [Washtenaw County GIS](https://www.washtenaw.org/maps)
- [USGS NAIP Plus imagery service](https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer)
- [The National Map licensing](https://www.usgs.gov/faqs/what-are-terms-uselicensing-map-services-and-data-national-map)
- [Esri World Imagery extraction terms](https://www.esri.com/arcgis-blog/products/arcgis-living-atlas/imagery/learn-to-use-ai-to-extract-information-from-world-imagery)
