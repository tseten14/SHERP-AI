# Property data guide

Use the project’s PySpark pipeline for data preparation. The installed compatibility check used PySpark 4.1.2 and OpenJDK 17. Install the pinned requirements in your data environment, then run the commands from the repository root.

```sh
python -m pip install -r data-pipeline/real-estate/requirements.txt
python data-pipeline/real-estate/ingest.py city city-manifest.json /srv/sherpai/estate-city.sqlite
export SHERPAI_REAL_ESTATE_CITY_SNAPSHOT=/srv/sherpai/estate-city.sqlite
```

## City layers

Provide a manifest object keyed by `address`, `buildings`, `parcels`, `zoning`, `flood`, `historic`, `landUse`, `parks` or `cycling`. Each entry requires `file` (a WGS84 FeatureCollection relative to the manifest), `retrieved` (an ISO date), the applicable `license` and `reviewed: true`. Add the optional `updated` date when known. Use the public fields in [ingest.py](../../data-pipeline/real-estate/ingest.py). Preserve the positive integer `OBJECTID` across refreshes so links and listings still resolve. The importer also accepts the feature's numeric `id` when `OBJECTID` is absent.

The Spark job rejects invalid geometry and duplicate IDs within a feed before publishing the indexed SQLite database atomically. Different records may share geometry. Include `address`, `buildings` and `parcels` together for citywide apartment pins. Normal queries for a feed absent from the snapshot use its live source. An empty result from an included feed stays empty.

Review the City and third-party terms before serving a stored copy. For source changes, use the [data register](DATA_SOURCES.md) and inspect the municipal service schema before mapping new fields.

## Authorized listing providers

For CSV, put one listing per public record in a file with `propertyId,kind,status,price,bedrooms,bathrooms,area,taxes,hoa,listedAt`. The first three are required. GeoJSON imports use those same names in `properties`. `kind` is `sale` or `rent`. `status` is `active`, `pending` or `closed`. Area is square feet, money is USD, dates are ISO calendar dates. `propertyId` must be the actual `a-` address, `b-` building, or `p-` parcel key returned by the app. Blank optional data stays unavailable. A status needs its provider’s explicit classification.

Provide a source JSON object with `authorized: true`, `name`, an `https` `url`, `license`, `retrievedAt` and optional `updatedAt`. A provider adapter should collect data within its contract and emit these same inputs. It can run on an operator-approved refresh schedule. The browser never contacts a listing provider.

```sh
python data-pipeline/real-estate/ingest.py listings authorized-listings.csv source.json /srv/sherpai/estate-import.json --media property-media.json --transactions closed-sales.json
export SHERPAI_REAL_ESTATE_IMPORT=/srv/sherpai/estate-import.json
```

## Closed sales

The optional `--transactions` file is a JSON array. Each row requires `id` (stable within that source), `propertyId`, `kind: "closed-sale"`, `soldAt` (ISO date), `price` (USD), `authorized: true`, and its own `source` with the name, HTTPS URL, rights statement and retrieval date. Review scope and publication rights before import. The Market tab uses these records to calculate monthly median closing prices and counts. Active asking prices come from the listing file.

## Photos, floor plans and tours

Place reviewed JPEG, PNG or WebP files in `apps/web/public/real-estate-media/`, using simple filenames. The media input is an array keyed by `propertyId`. Each entry supplies `authorized: true`, its own `source` object, `photos`, optional `floorPlan` (image path) and `rooms`. A gallery item requires `url`, `caption` and `kind` (`photo` or `concept`). A room requires `id`, `name`, `image` and `kind: "photo"`. Set `panorama: true` only for an approved equirectangular panorama. Optionally add room `description` and `hotspots` with the destination `room` ID and numeric `yaw` and `pitch`. Preview each hotspot at actual screen sizes before publication. For buildings with multiple documented units, add an optional `units` array. Each unit uses a unique `id`, a public-facing `name`, and its own `rooms` and `floorPlan`. Hotspots connect rooms within a single tour. Use the gallery for labeled AI concepts.

Keep incoming files and provider credentials outside public paths. Verify consent, image rights, and dimensions before publishing. Strip embedded sensitive metadata and optimize source sizes. Listing photographs, tour files, currency figures, and downloads are operator inputs, not derived from publicly visible addresses.

## Enquiry intake

Set `SHERPAI_REAL_ESTATE_ENQUIRIES_DB` to an absolute path on private persistent storage, outside the workspace’s static directories. Give only the service account and intake operator filesystem access. The database is created with mode `0600`; existing files must already be private. Document the recipient, follow-up procedures and retention interval for your installation before enabling it. The module stores the form and a confirmed property identifier locally. No mail provider is invoked. Keep backups and exports subject to the same controls as the database.
