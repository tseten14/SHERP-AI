# Ann Arbor data coverage

Local release measured November 28, 2026. PostGIS revision `5b376d0f5ba4f8e66f38b823` uses the bundled November 23 archive and height pilot `2970c983878b36709bdb3082`. The original OSM snapshot date is November 22. Counts use one feature per stable ID within each table after unioning tile fragments. The buffered extent supports driving near city limits. The city column applies the legal city polygon to each feature's representative point. Counts for line and polygon features are feature counts, without clipping and recounting at the city boundary. [City boundary metadata](https://services8.arcgis.com/CBiB2HwHGXUi8D4Y/arcgis/rest/services/Ann_Arbor_City_Boundary/FeatureServer/0/metadata?f=html&format=default) · [OSM licensing](https://www.openstreetmap.org/copyright)

## Building height pilot

The Stage 1 tile census counted 50,675 building features, including 209 parts. The local PostGIS buffered load counts 50,622 building features and parts, using its representative-point filter. The paired height comparison uses the same 1,423 downtown features before and after enrichment.

| Height evidence | Before | After |
| --- | ---: | ---: |
| Explicit OSM height | 45 | 45 |
| Lidar estimate | 0 | 800 |
| Estimate from OSM levels | 411 | 220 |
| Estimate from footprint area | 967 | 358 |
| Missing height | 0 | 0 |
| Exactly 5 m, across methods | 18 | 8 |

The input was 288 USGS EPT nodes. The survey metadata describes the original Washtenaw LAS elevations in international feet. At the downtown control point, the EPT median was 259.958 m across 850 nearby ground returns and the USGS 1 m DEM cell measured 259.919 m. That check established metre units for the EPT derivative. The algorithm used first returns inside the footprint, edge and spread filters, and nearby ground-cell estimates. The method changed 609 area estimates and 191 level estimates. It kept explicit tags and flagged strong disagreements with levels. Building parts retained their existing heights and bases. [USGS EPT dataset](https://s3-us-west-2.amazonaws.com/usgs-lidar-public/USGS_LPC_MI_31Co_Washtenaw_2016_LAS_2019/ept.json) · [NOAA survey metadata](https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/laz/geoid18/8660/metadata_2017_30county.xml)

Examples include Ann Arbor City Hall at 9.4 → 20.7 m and the University of Michigan Museum of Art at 8.7 → 14.8 m. The Legacy at Ann Arbor retained its 60.8 m level estimate after the 2016 lidar suggested 7.7 m. Roof-level variation, vegetation beside buildings, newer construction and parts require further checks before citywide use. [Before preview](screens/stage-2-lidar-before.png) · [After preview](screens/stage-2-lidar-after.png)

The screenshots use the same production app camera and show the local Martin height layer injected for comparison. The laptop map now serves the complete base inventory with the selected lidar height overrides from local PostGIS. Navigate's current basemap height coverage is outside the paired counts.

## Local PostGIS inventory

| Layer | Buffer | City limits |
| --- | ---: | ---: |
| Buildings | 50,413 | 32,314 |
| Building parts | 209 | 186 |
| Roads | 17,848 | 9,486 |
| Lanes | 0 | 0 |
| Sidewalks | 9,411 | 7,631 |
| Crossings | 11,462 | 9,130 |
| Signals | 327 | 207 |
| Signs | 1,190 | 695 |
| Street lights | 950 | 706 |
| Poles | 1,954 | 1,914 |
| Hydrants | 696 | 554 |
| Trees and tree rows | 2,014 | 1,510 |
| Shops and places | 3,276 | 2,367 |
| Transit stops and platforms | 689 | 576 |
| Parks | 325 | 255 |
| Water and waterways | 978 | 494 |
| Parking | 3,453 | 1,956 |
| Barriers | 3,947 | 3,940 |
| Terrain metadata | 0 | 0 |
| SAM 3 mirror | 0 | 0 |

Road records retain available source lane attributes. Lane centerline geometry, terrain tiles, canopy heights and roof color remain pending. The original archive still supplies City trees and park amenities, EPA facilities and inventory classes outside the normalized catalog.

## Other sources evaluated

| Source | Coverage or pending condition |
| --- | --- |
| City building footprints | Retrieved 35,112 records with height fields. The item lists its license as unspecified. City terms describe conditions for modified data. Publication needs item-level terms and confirmed height units. [City dataset](https://data.a2gov.org/@city-of-ann-arbor/building-footprints) · [City terms](https://engage.a2gov.org/terms-use) |
| City and county infrastructure | The archive already contains City trees and park amenities. Additional parcels, zoning, sidewalks, addresses, signals, signs, lighting and utilities require individual export and reuse checks. [City GIS](https://www.a2gov.org/services/gis-maps-and-resources/) · [County maps](https://www.washtenaw.org/maps) |
| Overture | Versioned releases are available. Buildings and parts require a geometry and attribute lineage filter to respect the Microsoft exclusion. Additional places, transportation and base records still need a source-specific loader and comparison. [Overture building guide](https://docs.overturemaps.org/guides/buildings/) · [Attribution](https://docs.overturemaps.org/attribution/) |
| USGS DEM and NAIP | Confirmed the 1 m terrain product intersects downtown and read a DEM sample. Imagery vintage, roof color and a terrain tile product need validation. [USGS downloads](https://www.usgs.gov/the-national-map-data-delivery/gis-data-download) · [USDA imagery](https://www.fsa.usda.gov/sites/default/files/documents/howtoorderaerialimagery-rev2021_02.pdf) |
| Mapillary | Feature API needs a token and applicable map-data terms. Local run used the public OSM inventory for signs and fixtures. [Mapillary map data terms](https://help.mapillary.com/hc/en-us/articles/4407521157138-Downloading-map-data-via-the-Mapillary-web-app) |
| TheRide, MDOT and SEMCOG | TheRide offers a developer GTFS feed with freshness obligations. SEMCOG offers traffic count search. Open lane centerlines and signal timing were unverified. The local revision uses OSM stops and traffic controls. [TheRide developer data](https://www.theride.org/business/software-developers) · [SEMCOG traffic counts](https://data.semcog.org/traffic-counts) |
| EPA and FEMA | The current archive contains 552 EPA records. FEMA and Overture Places adapters exist in the legacy refresh and are absent from the bundled snapshot used here. [EPA FRS](https://www.epa.gov/frs) · [FEMA NFHL](https://www.fema.gov/flood-maps/national-flood-hazard-layer) |
| SAM 3 | The catalog defines a mirror table. A verified, authorized A2 export and map read-only publication are pending. |

## Verification

Local staging was repeated with identical release IDs and counts. Martin's dedicated role served 580 features in the downtown inventory tile and returned HTTP 204 outside the release. It had no write or private provenance access. The browser preview loaded the real Martin tiles and rendered the modified heights. The laptop PostGIS serving catalog contains 214,514 archived features and exposes all 800 verified height overrides. Further multi-source conflation remains pending. [Run commands](../data-pipeline/README.md)
