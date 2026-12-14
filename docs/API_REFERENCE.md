# SherpAI API reference

The studio uses same-origin HTTP. Workspace API calls require the opaque `sherpai_gate` session cookie issued by sign-in. Use a local test account and cookie jar for integration tests. Protected reads return 401 when the session is missing or expired. Cookie-authenticated mutations check the browser origin. Rate-limited responses use 429 and include `Retry-After` where a fixed retry window applies. Coordinates use longitude, latitude and bounding boxes use west, south, east, north.

## Account, maps and workspace

| Method and endpoint                   | Input                                                                                                                                                                   | Success and expected failures                                                                                                                                                                                                        |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `POST /api/login`                     | Browser form `username`, `password`, optional `next`. Request JSON with `Accept: application/json`.                                                                     | Browser navigation returns 303 and a session cookie. JSON sign-in returns the local destination. Invalid credentials and rate limits keep sign-in available for retry.                                                               |
| `POST /api/signup`                    | Browser form `username`, `password`, `confirm`, optional `next`.                                                                                                        | Starts a session upon successful registration when signup is open. Duplicate or reserved usernames and invalid input return a form error. Closed registration returns 403.                                                           |
| `POST /api/logout`                    | Current session cookie and same origin.                                                                                                                                 | Revokes the server session, expires the cookie and redirects.                                                                                                                                                                        |
| `GET /api/workspace/{tool}`           | Registered companion ID.                                                                                                                                                | `{ready, href, mounted, localWorkspace}`. An unknown ID returns 404. A failed local readiness probe yields `ready: false`.                                                                                                           |
| `GET /api/map/city`                   | No parameter for catalog. Optional `q` for a 2–80 character search or `bbox` for bounded road attributes.                                                               | Catalog with source provenance, or `{features, truncated?}`. Invalid bounds or query return 400. Missing inventory returns 503.                                                                                                      |
| `GET /api/map/city/tiles/{z}/{x}/{y}` | Integer tile coordinates at supported zooms.                                                                                                                            | Mapbox vector tile bytes from PostGIS or MBTiles. Invalid coordinates fail validation.                                                                                                                                               |
| `GET /api/map/route` | `from` and `to` as `lon,lat`. Optional `mode` is `auto` (default), `bicycle` or `pedestrian`. Driving accepts `vehicle=car` or `vehicle=truck` and an optional `avoid=lon,lat`. | `{routes, vehicle?}` with indexed shapes, offsets, duration and maneuvers. Invalid input returns 400. Disconnected truck, walking or cycling endpoints can return 422. Unusable upstream results return 503. |
| `GET /api/map/city/cv`                | None.                                                                                                                                                                   | `{enabled}` describes the optional imagery verification configuration.                                                                                                                                                               |
| `POST /api/map/city/cv`               | JSON `{at: [longitude, latitude], heading}`. Body limit 1,000 bytes.                                                                                                    | Imagery provenance and matched results when configured. 400 for invalid inputs, 403 for origin, 413 for size, 415 for content type and 503 when unavailable.                                                                         |
| `POST /api/map/city/runs`             | JSON `{id, distance, seconds, stops, events}`. Each event has `id`, `classification`, `time`, `distance` and `side`. Body limit 650,000 bytes and maximum 5,000 events. | 204 on save or when recording is disabled. Invalid fields or request envelopes fail validation. A retry with the same run ID preserves the first insert.                                                                             |

A walking or cycling no-path response (Valhalla 442) triggers one retry with a 125 m search radius. Truck routing uses a 100 m cutoff and excludes restricted roads. Requests share a 14-second deadline across attempts.

A request to `/api/map/route?from=-83.7447,42.2749&to=-83.7397,42.2756&mode=auto&vehicle=car` returns a `routes` array when the upstream can route the two endpoints. Treat the service as an online dependency.

## Driving scene and Real Estate

| Method and endpoint                             | Input                                                                                                                                 | Success and expected failures                                                                                                                                                                        |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/realworld/world`                      | `center`, `radius` in metres up to 5000. `offline=1` selects the archive. `detail=1` requires the pack center and 2000 or 5000 (local only for 5000). | `{features, source, sourceDates, quality, truncated}`. 400 for unsupported arguments, 404 outside Ann Arbor and 503 when inventory is unavailable.                                                   |
| `GET /api/realworld/tiles/{source}/{z}/{x}/{y}` | Supported terrain, vector or imagery `source` and integer tile coordinates.                                                           | Source-specific raster or vector tile bytes. Unknown sources and invalid coordinates fail validation. An unavailable source returns an error.                                                        |
| `GET /api/realworld/transit`                    | None.                                                                                                                                 | Source-labelled vehicle positions and status, including empty or unavailable coverage. Users may still use synthetic traffic.                                                                        |
| `GET /api/realworld/offline`                    | Local only. Omit parameters for manifest, use `streets` for JSON or `detail` for gzip with `radius=2000` (default) or `radius=5000`.                       | Release coverage and hashes, street tuples `[name, direction, coordinates, wayId?]` or the Reality+ pack. Only ways referenced by turn rules include an ID. A missing pack returns 404 and an invalid city archive returns 503.                                                       |
| `HEAD /api/realworld/offline?detail`            | Local only. Same radius options as GET.                                                                                               | 200 for an installed scene, 400 for an unsupported radius or 404 if missing. The detail response carries the active street archive hash in `X-Driving-Archive`. The worker checks the release and radius on read.                                                                                         |
| `GET /api/real-estate/properties`               | `id` for details or `q` and/or `bounds` for results.                                                                                  | Detailed property and authorized media when available, or `{records, marketConnected, enquiryEnabled, ...}`. 400 for invalid parameters, 404 for an unknown ID and 503 for unavailable city records. |
| `GET /api/real-estate/layer`                    | Supported `layer` and bounded rectangle as `bounds`.                                                                                  | Source metadata and a GeoJSON feature collection. 400 on invalid input and 503 with an unavailable state on a data failure.                                                                          |
| `GET /api/real-estate/history`                  | Comma-separated `ids`, up to 120 and at most 2,000 characters.                                                                        | Authorized history for the requested properties, with source metadata. Invalid IDs return 400.                                                                                                       |
| `POST /api/real-estate/enquiries`               | JSON `{propertyId, name, email, phone?, message}`.                                                                                    | 201 with a generated enquiry `id`. Invalid details return 400, a missing property returns 404, quota exhaustion returns 429 and unavailable delivery returns 503.                                    |

## Mapping gateway

The two gateways accept the following routes. Each catches one or more path segments and checks them against the allowlist below.

| Method and endpoint | Destination |
| --- | --- |
| `GET /api/geodata/v1/{...segments}` | GeoData reads |
| `POST /api/geodata/v1/{...segments}` | GeoData writes |
| `GET /api/mapdiff/v1/{...segments}` | MapDiff reads |
| `POST /api/mapdiff/v1/{...segments}` | MapDiff writes |

Signed-in users can read deployment-visible datasets. Mapping operators can perform same-origin JSON writes. The private service token is supplied by the server. Operators authenticate with their regular studio session.

| Prefix  | Method | Paths relative to prefix                                                                                                                                                                                                                                              |
| ------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GeoData | GET    | `health`, `validations`, `datasets`, `ingestions`, `ingestions/{id}`, `maps`, `maps/{id}/snapshot`, `maps/{id}/versions`, `maps/{id}/compare`, `maps/{id}/history`, `features`, `quality/reports`, `observations`, `observations/{id}`, `proposals`, `proposals/{id}` |
| GeoData | POST   | `validations`, `validations/{id}/confirm`, `validations/{id}/export`, `ingestions`, `maps/{id}/rollback`, `proposals/{id}/review`                                                                                                                                                                |
| MapDiff | GET    | `health`, `models`, `metrics`, `jobs/{id}`, `proposals`                                                                                                                                                                                                               |
| MapDiff | POST   | `predict`, `jobs`                                                                                                                                                                                                                                                     |

GeoData writes are limited to 4,500,000 request bytes at the gateway. MapDiff writes are limited to 16 KiB. For authorized JSON requests, an oversized declared length returns 413 before quota admission. The stream reader also enforces the actual byte limit after admission, including requests without a declared length. Upstream calls have a 35-second deadline. A disallowed route returns 404, an ineligible write returns 403 and an unconfigured service returns 503. The gateway passes through service status codes and valid JSON. A failed or non-JSON upstream response returns 502, and a gateway deadline returns 504.

| Write endpoint  | Requests per account per minute | Requests per installation per minute |
| --------------- | ------------------------------- | ------------------------------------ |
| City imagery CV | 100                             | 400                                  |
| City drive runs | 12                              | 120                                  |
| GeoData writes  | 16                              | 96                                   |
| MapDiff writes  | 12                              | 60                                   |

Use a snapshot and input suitable for a disposable mapping database. The GeoData guide gives validation and versioning examples. MapDiff's job contract describes queue statuses and ties every result to a map version and model identifier. [GeoData routes and payloads](GEODATA_ENGINE.md) · [MapDiff routes and payloads](MAPDIFF_AI.md)

## Companion APIs

Companion contracts are versioned with each product. For FastAPI apps, use the generated schemas from an isolated running service. Check each service's deployment settings before exposing docs or inference endpoints.

| Product           | API source and usage                                                                                 |
| ----------------- | ---------------------------------------------------------------------------------------------------- |
| A2                | [A2 service setup, model endpoints and review data](../products/a2-footprints/README.md)             |
| CV Scan Satellite | [Image inputs, health, detection and GIS export](../products/cv-scan-satellite/README.md)            |
| ThermalPredict AI | [Prediction, evaluation, readiness and model configuration](../products/thermalpredict-ai/README.md) |
| Traffic GeoAI     | [Traffic and authenticated contacts](../products/traffic-geoai/README.md)                            |
| NDC Data Explorer | [Emissions, targets, provenance and local data setup](../products/ndc-data-explorer/README.md)       |
| Autonomy Roadmate | [Routing, scoring and route storage](../products/autonomy-roadmate/README.md)                        |
