# Companion analysis verification

Local checks on November 29, 2026 used the production bundles, project Python environments and headless Chromium. Release builds succeeded for CV, Thermal, both Traffic frontends and NDC.

| Workflow | Evidence | Coverage limits |
| --- | --- | --- |
| CV time comparison | Live NASA tiles over Ann Arbor for June 15 and June 20, 2024. The two composites had distinct pixels on the same Web Mercator grid. Both responses identified the requested date. The unavailable-date test returned HTTP 404 for all tiles and cleared the view. [Screenshot](cv-dated-imagery.jpg) | This Terra MODIS daily composite has 250 m display pixels at the equator. Scene-level acquisition time, cloud-free coverage and building-level change detection are unavailable. The comparison disables map inference. [NASA product metadata](https://gis.earthdata.nasa.gov/portal/home/item.html?id=780c03ffe3dc42e8bb03ca3b07bb283e) |
| CV inference and export | Integrated YOLO API processed the repository’s 200 × 200 test image in 0.325 s and returned zero detections. Controlled responses verified model failure, retry, selection and a pixel-only footprint export. Six frontend assertions/tests and two Python tests passed, including high-latitude projection and mask-derived feature scores. | No local SMP checkpoint was installed. Feature scores measure model output. Positional accuracy and detection performance need independent labeled imagery. |
| Thermal | A live local checkpoint and refiner generated separate color and grayscale rasters for a 136 × 80 test image. Chromium inspected column 45, row 62 at 85/255. Two frontend and two Python tests passed, including a known PSNR result and mismatched reference dimensions. | Relative predicted intensity. No calibration to physical temperature, geographic registration, per-pixel uncertainty or measured surface temperature. Matching reference dimensions cannot verify alignment. |
| Traffic | Headless Chromium sent a map center, switched driving/radius mode and selected a mapped road. A deterministic OSM fixture through the real HTTP handler verified the displayed 30 mph tag. The HTTP regression checked ID deduplication and clipped 0.32 km of centerline within a 0.1 mile radius. One frontend test also passed. | Speed limits describe posted restrictions. Road density and the infrastructure index have no live flow or measured speed input. Index coverage depends on OSM completeness. |
| NDC and Contacts | All five patched production apps opened in Chromium. The NDC documentation tab rendered a Mermaid diagram. NDC passed 376 tests with one skip, plus its TypeScript project build. | No production writes or data migrations were used for these checks. |
| A2 study boundary | The bundled Ann Arbor TIGER 2025 place boundary is a valid MultiPolygon, GEOID 2603000. Its longitude bounds are −83.799564 to −83.675807 and latitude bounds are 42.222679 to 42.323968. | This check covers the study boundary. Parcel or roof accuracy requires independent survey or labeled data. |

## Dependency checks

Clean npm installs and production-only audits completed for all five packages. Counts below are npm's package-level advisory totals in this environment.

| Package | Production before | Production after | Including development after |
| --- | ---: | ---: | ---: |
| CV frontend | 6 | 0 | 0 |
| Thermal frontend | 14 | 0 | 0 |
| Traffic frontend | 15 | 0 | 0 |
| Contacts frontend | 3 | 0 | 0 |
| NDC application | 9 | 0 | 4 moderate |

NDC’s four development entries trace to the legacy esbuild loader in stable Drizzle Kit. npm proposed a breaking downgrade of the migration tool. The existing migration configuration remains on the stable release line.

## Python package advisories

On November 29, 2026 (Detroit time), a read-only inventory covered **266 installed distribution instances across four service environments**, representing **128 distinct public package/version pairs**. Every pair returned release-specific advisory metadata from PyPI. Seven package/version pairs matched 14 distinct advisory issues after deduplicating CVE aliases. The check establishes a version match. Application exploitability, OS libraries, model files, production hosts and optional services without an identified interpreter were outside its scope. [PyPI release advisory API](https://docs.pypi.org/api/json/)

| Local environment | Distributions checked | Distributions with advisories |
| --- | ---: | ---: |
| A2 review API | 58 | 2 |
| A2 model service | 48 | 4 |
| CV inference | 96 | 3 |
| Thermal inference | 64 | 2 |

| Installed versions | Affected issues and upgrade priority |
| --- | --- |
| PyTorch 2.10.0 in A2 model, 2.12.1 in CV | Prioritize the two inference environments. Both match CVE-2025-3000, for which the advisory lists 2.13.0 as fixed. The 2.10.0 release also matches CVE-2026-4538, whose PyPI record gives no fixed version. Qualify a supported Torch/Torchvision pair against current checkpoints and CPU/MPS inference. [2.10.0 records](https://pypi.org/pypi/torch/2.10.0/json) · [2.12.1 records](https://pypi.org/pypi/torch/2.12.1/json) |
| Transformers 5.3.0 in A2 model | CVE-2026-5241, CVE-2026-80047 and CVE-2026-9856 affect model-loading code. The initial A2 manifest pinned this release and both Torch packages. The isolated upgrade results are below. [5.3.0 records](https://pypi.org/pypi/transformers/5.3.0/json) |
| pip 26.0.1 in A2 API, A2 model and Thermal, 25.3 in CV | Both versions match CVE-2026-3219, CVE-2026-6357, CVE-2026-8643 and CVE-2026-13346. Version 25.3 also matches CVE-2026-1703. Update the packaging tool in the next environment rebuild. [26.0.1 records](https://pypi.org/pypi/pip/26.0.1/json) · [25.3 records](https://pypi.org/pypi/pip/25.3/json) |
| setuptools 82.0.0 in A2 API, A2 model and Thermal, 68.2.2 in CV | Both match CVE-2026-59890 and GHSA-xmj3-9gf7-h52w. The CV version also matches CVE-2024-6345 and CVE-2025-47273. The original CV manifest required setuptools below 69. The isolated rebuild identified a compatible replacement below. [82.0.0 records](https://pypi.org/pypi/setuptools/82.0.0/json) · [68.2.2 records](https://pypi.org/pypi/setuptools/68.2.2/json) |

PyPI returned zero advisory records for the candidate releases Torch 2.15.0, Transformers 5.24.1, pip 26.3 and setuptools 84.2.1 at check time. The installed service environments still match the audit above. The manifest updates below apply to subsequent environment builds.


### Isolated inference upgrade

The A2 and CV requirement files now pin Torch 2.13.0, Torchvision 0.28.0 and Transformers 5.24.1. Clean macOS ARM64 environments resolved all 47 A2 model packages on Python 3.11.15 and all 95 CV packages on Python 3.14.3. Both passed `uv pip check`. PyPI reported zero advisories for the pinned Torch and Transformers releases on this check date. [Torch release](https://pypi.org/pypi/torch/2.13.0/json) · [Transformers release](https://pypi.org/pypi/transformers/5.24.1/json)

| Check | Result |
| --- | --- |
| A2 SAM 3 | With model downloads disabled, the existing checkpoint returned 94 proposals each on CPU and MPS from the same 384 × 384 Ann Arbor aerial crop. The prior pinned MPS stack returned 98. The four-proposal difference means review queues can change on fresh scans. Detection accuracy requires independently labeled ground truth. [USGS source crop](https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer/exportImage?bbox=-83.746,42.279,-83.743,42.281&bboxSR=4326&imageSR=3857&size=384,384&format=jpg&f=image) |
| A2 review regression | 260 backend tests passed against a separate UTF-8 PostgreSQL 17/PostGIS test cluster. |
| CV inference | The local trained YOLO checkpoint returned one door on both CPU and MPS from the same 416 × 416 validation image. CV SAM 3 returned 94 satellite proposals on its default CPU path. The cached CLIP ViT-B/32 checkpoint produced finite 512-component embeddings on both devices. Both CV spatial regression tests passed. SMP checkpoint inference and end-to-end YOLO-World inference remain unverified. |

CV on Python 3.14 requires setuptools ≥77.0.3 for this Torch wheel. The existing OpenAI CLIP package imports `pkg_resources`, which failed with setuptools 84.2.1. The CV manifest pins the tested 80.9.0 bridge. It still has published packaging advisories CVE-2026-59890 and GHSA-xmj3-9gf7-h52w. [Release records](https://pypi.org/pypi/setuptools/80.9.0/json)

**Rollback.** The running environments were preserved. Build the new manifests in separate virtual environments before rollout and retain the previous pair. Roll back by selecting the previous environment and restarting the affected worker. Historical model versions and the original CV packaging constraint are in the package-audit table above. The captured aerial JPEG had SHA-256 `a0df6d79990aa7b4ca01f407987200041d8b421dfc275f565ea67ff4d7866109`.
