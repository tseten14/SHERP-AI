# SherpAI API reference

Send requests to the website origin. A signed-in session uses the opaque `sherpai_gate` cookie with a seven-day lifetime, `HttpOnly`, `SameSite=Lax` and `Secure` on HTTPS. The [proxy](../apps/web/src/proxy.ts) returns 401 for protected API calls with a missing or expired session. Account forms have separate entry rules. Use a test account and a private cookie jar. Keep cookies and player tokens out of URLs and logs.

Use same-origin browser requests for writes. City CV, run recording and Real Estate writes require an accepted `Origin` header. Game launches require the exact local origin. Coordinates use longitude then latitude. Bounding boxes use west, south, east, north.

## Account, maps and workspace

Login and signup accept URL-encoded or multipart forms up to 16 KiB. The `next` destination must be a safe local path. The server limits login to 10 attempts per normalized username in 15 minutes and 120 total per minute. A successful sign-in clears that username's attempts. Signup allows 20 attempts per minute across the installation.

| Method and endpoint | Input | Success and expected failures |
| --- | --- | --- |
| `POST /api/login` | Form with `username`, `password` and optional `next`. Set `Accept: application/json` for a JSON response. | Success sets the cookie. Browser forms redirect with 303. JSON returns `{next}` or `{error}` with 400, 401, 403, 413, 415, 429 or 503. |
| `POST /api/signup` | Form with `username`, `password`, `confirm` and optional `next`. | Success starts a session and redirects. Invalid input, reserved names and throttling redirect to the form with an error. Closed registration returns 403. |
| `POST /api/logout` | Same-origin POST with the session cookie. | Revokes the session, clears the cookie and redirects to login with 303. Rejected origins return 403. Revocation failures return 503. |
| `POST /api/chat` | JSON with `page`, `question` and `history` up to 64,000 bytes total. | Returns `answer` and an optional site `link`. See [Ask SherpAI](#ask-sherpai). |
| `GET /api/workspace/{tool}` | Enabled Analysis companion ID. | Returns `{ready, href, mounted, localWorkspace}`. Unknown or disabled IDs return 404. Missing URLs yield `ready: false`. |

The [workspace probe](../apps/web/src/app/api/workspace/[tool]/route.ts) checks mounted apps and default loopback targets with a four-second GET. A successful response or redirect counts as ready. Only a mounted probe receives the studio session. A configured public URL can be marked ready without a network check. Test the actual iframe separately.

| Method and endpoint | Input | Success and expected failures |
| --- | --- | --- |
| `GET /api/map/city` | Omit parameters for the catalog. Use `q` for a 2–80 character search or `bbox` for Ann Arbor road attributes. A nonempty search takes precedence. | Catalog with provenance or `{features, truncated?}`. Road results stop at 8,500 features. Narrow the box if truncated. Invalid bounds or queries return 400. Missing inventory returns 503. |
| `GET /api/map/city/tiles/{z}/{x}/{y}` | Integer tile coordinates at supported zooms.                                                                                                                            | Mapbox vector tile bytes from PostGIS or MBTiles. Invalid coordinates fail validation.                                                                                                                                               |
| `GET /api/map/route` | `from` and `to` as `lon,lat`. Optional `mode` is `auto` (default), `bicycle` or `pedestrian`. Driving accepts `vehicle=car` or `vehicle=truck` and an optional `avoid=lon,lat`. | `{routes, vehicle?}` with indexed shapes, offsets, duration and maneuvers. Invalid input returns 400. Disconnected truck, walking or cycling endpoints can return 422. Unusable upstream results return 503. |
| `GET /api/map/city/cv`                | None.                                                                                                                                                                   | `{enabled}` describes the optional imagery verification configuration.                                                                                                                                                               |
| `POST /api/map/city/cv` | JSON `{at: [longitude, latitude], heading}` up to 1,000 bytes. | Returns imagery provenance and matches or a status when no image fits. Invalid inputs return 400, origin failures 403, oversize bodies 413 and unsupported media 415. Provider failures return 502. Missing configuration returns 503. |
| `POST /api/map/city/runs` | JSON `{id, distance, seconds, stops, events}` up to 650,000 bytes. Use a UUID, metres and seconds. Each of up to 5,000 events has `id`, `classification`, `time`, `distance` and `side` (left, ahead or right). | Returns 204 on save or when recording is disabled. A retry with the same ID preserves the first insert. Invalid data returns 400. Oversize requests return 413. |

A walking or cycling no-path response (Valhalla 442) triggers one retry with a 125 m search radius. Truck routing uses a 100 m cutoff and excludes restricted roads. Requests share a 14-second deadline across attempts.

A request to `/api/map/route?from=-83.7447,42.2749&to=-83.7397,42.2756&mode=auto&vehicle=car` returns a `routes` array when the upstream can route the two endpoints. Treat the service as an online dependency.

## Ask SherpAI

For a first question, send `{"page":"/map","question":"How do I compare routes?","history":[]}` as `application/json`. Use an enabled page path of up to 128 characters. Each question can contain up to 1,200 characters. Include up to three prior `{question, answer}` pairs with answers up to 3,000 characters.

The [handler](../apps/web/src/app/api/chat/route.ts) rebuilds message roles, adds reference material from the user guide and project catalog, and requests a structured answer from the Responses API with `store: false` and a 25-second timeout. A returned `link` contains `href` and `label` from the site's page list. Keep private data out of questions and history.

Invalid payloads or unknown pages return 400. Origin, size and media type failures return 403, 413 and 415. The [request limits](#write-limits) return 429 with `Retry-After: 60` for chat. A failed provider response or unusable reply returns 502. A missing key, timeout or service exception returns 503.

## Gaming Simulation on the local Mac

The [site launcher](../apps/web/src/app/gaming-simulation/launcher.ts) uses the integrated gateway's signed-in `/local-games/gaming-simulation` mount or the [Next.js bridge](../apps/web/src/app/api/gaming-simulation/[mode]/route.ts) below. The bridge connects to a separate loopback helper on `SHERPAI_GAME_PORT` (default 3267). The three modes are `roam` for Free Roam, `city` for the fly-through and `track` for the physics test track. Hosted game URLs return 404.

| Method and endpoint | Input | Success and expected failures |
| --- | --- | --- |
| `GET /api/gaming-simulation/captures/{file}` | Allowlisted [gallery filename](../apps/web/src/app/gaming-simulation/captures.ts). | Returns a private WebP up to 2,000,000 bytes. Missing or oversize files return 404. Invalid signatures return 415. |
| `HEAD /api/gaming-simulation/download` | Same-origin request without query parameters. | Reports ZIP size in `X-Package-Bytes` after checking the file and checksum sidecar. Missing or malformed inputs return 404. |
| `GET /api/gaming-simulation/download` | Same requirements as HEAD. | Checks SHA-256 before streaming the local `Ann Arbor.zip` as a private download. Verification failures return 404. |
| `GET /api/gaming-simulation/{mode}` | Empty local request. | Returns availability and running state. Status polling never issues a player token. |
| `POST /api/gaming-simulation/{mode}` | Empty same-origin POST. Omit `X-Game-Action` for a separate game window. | 202 for a new launch, 200 for an existing session. Bad options return 400, invalid origins 403, nonempty bodies 413, excessive launches 429 and a missing engine, world or helper 503. |

For Free Roam only, optional `X-Game-Vehicle` values are `sedan`, `suv` and `pickup`. `X-Game-Graphics` accepts `auto`, `low`, `medium`, `high`, `ultra` and `cinematic`. Omit both to preserve saved preferences. The [game handler](../products/simulation/gaming-simulation/scripts/launcher.mjs) also accepts the following Free Roam actions on the same empty POST.

| `X-Game-Action` | Request and result |
| --- | --- |
| `play` | Send `Accept: application/json`. Optionally send `X-Game-Theme` with `light` or `dark`. Only a new 202 response includes the tab's `playerToken`. |
| `frames` | Send `X-Game-Token`. Read an octet stream of JPEG frames, each preceded by a four-byte big-endian length. A new viewer replaces the old stream. |
| `input` | Send `X-Game-Token` and a JSON array of 1–32 commands in `X-Game-Input`, up to 2,048 characters. A valid batch returns 204. An invalid batch returns 400. A full queue returns 429. |
| `cancel` | Send no player or launch options. Cancels startup, returning 409 once startup has finished. |

A stale player credential returns 403 for frames or input. See the [command validator](../products/simulation/gaming-simulation/scripts/web-player.mjs) and [browser decoder](../apps/web/src/app/gaming-simulation/player-transport.ts). The game keeps its world data on the Mac.

## Driving scene and Real Estate

| Method and endpoint                             | Input                                                                                                                                 | Success and expected failures                                                                                                                                                                        |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/realworld/world`                      | `center=lon,lat` and `radius` of 100, 250, 500, 1000, 2000 or 5000 metres. `offline=1` selects the archive. `detail=1` requires the pack center and 2000 or 5000 (local only for 5000). | `{features, source, sourceDates, quality, truncated}`. 400 for unsupported arguments, 404 outside Ann Arbor and 503 when inventory is unavailable.                                                   |
| `GET /api/realworld/tiles/{source}/{z}/{x}/{y}` | Supported terrain, vector or imagery `source` and integer tile coordinates.                                                           | Source-specific raster or vector tile bytes. Unknown sources and invalid coordinates fail validation. An unavailable source returns an error.                                                        |
| `GET /api/realworld/transit`                    | None.                                                                                                                                 | Source-labelled vehicle positions and status, including empty or unavailable coverage. Users may still use synthetic traffic.                                                                        |
| `GET /api/realworld/offline`                    | Local only. Omit parameters for manifest, use `streets` for JSON or `detail` for gzip with `radius=2000` (default) or `radius=5000`.                       | Release coverage and hashes, street tuples `[name, direction, coordinates, wayId?]` or the Reality+ pack. Only ways referenced by turn rules include an ID. A missing pack returns 404 and an invalid city archive returns 503.                                                       |
| `HEAD /api/realworld/offline?detail`            | Local only. Same radius options as GET.                                                                                               | 200 for an installed scene, 400 for an unsupported radius or 404 if missing. The detail response carries the active street archive hash in `X-Driving-Archive`. The worker checks the release and radius on read.                                                                                         |
| `GET /api/real-estate/properties` | Use `id` for a detail, `q` and/or `bounds` for search, or `collection=apartments` or `collection=sale` with an optional zero-based `page`. Collections use 40 records per page. | Returns a property with authorized media or `{records, marketConnected, enquiryEnabled, ...}`. Invalid combinations return 400, unknown IDs 404 and unavailable city records 503. |
| `GET /api/real-estate/layer`                    | Supported `layer` and bounded rectangle as `bounds`.                                                                                  | Source metadata and a GeoJSON feature collection. 400 on invalid input and 503 with an unavailable state on a data failure.                                                                          |
| `GET /api/real-estate/history`                  | Comma-separated `ids`, up to 120 and at most 2,000 characters.                                                                        | Authorized history for the requested properties, with source metadata. Invalid IDs return 400.                                                                                                       |
| `GET /api/real-estate/visualizations` | Optional job `id` and `asset` of `video`, `depth` or `cloud`. | Lists available models, reports the user's job status or serves private media. Unknown jobs and unavailable assets return 404. Ready assets support byte ranges. |
| `POST /api/real-estate/visualizations` | JSON up to 8 KiB with `property`, `photo`, `model`, `motion`, `look`, `quality` (preview or fine), `aspect` (wide or tall) and `seconds` (2 or 4). | Starts a [licensed local preview](real-estate/LOCAL_VISUALIZATION.md). Returns 202 on admission or 200 on cache hit. Invalid settings return 400, unlicensed photos 403, unavailable images 422, busy renderer 429 and no supported model 503. |
| `DELETE /api/real-estate/visualizations` | Job `id` in the query string. | Cancels the user's running job and returns its state. Missing or expired jobs return 404. |
| `POST /api/real-estate/enquiries` | JSON `{propertyId, name, email, phone?, message, consent}` up to 8 KiB. Require affirmative `consent: true` to store contact details and a message of 10–1,800 characters. | [Stores the enquiry locally](../apps/web/src/lib/real-estate/enquiry.ts) and returns 201 with an `id`. Follow-up is manual. Invalid details return 400 and a missing property returns 404. Five submissions per account in the last hour trigger 429. Disabled or unavailable storage returns 503. |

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

## Write limits

The account store applies these limits to authenticated requests. See the [admission logic](../apps/web/src/lib/accounts.mjs) for the shared windows.

| Write endpoint  | Requests per account per minute | Requests per installation per minute |
| --------------- | ------------------------------- | ------------------------------------ |
| Ask SherpAI     | 8                               | 40                                   |
| City imagery CV | 100                             | 400                                  |
| City drive runs | 12                              | 120                                  |
| GeoData writes  | 16                              | 96                                   |
| MapDiff writes  | 12                              | 60                                   |

Use a snapshot and input suitable for a disposable mapping database. The GeoData guide gives validation and versioning examples. MapDiff's job contract describes queue statuses and ties every result to a map version and model identifier. [GeoData routes and payloads](GEODATA_ENGINE.md) · [MapDiff routes and payloads](MAPDIFF_AI.md)

## Companion APIs

Companion contracts are versioned with each product. For FastAPI apps, use the generated schemas from an isolated running service. Check each service's deployment settings before exposing docs or inference endpoints.

| Product           | API source and usage                                                                                 |
| ----------------- | ---------------------------------------------------------------------------------------------------- |
| A2                | [A2 service setup, model endpoints and review data](../products/vision/a2-footprints/README.md)             |
| CV Scan Satellite | [Image inputs, health, detection and GIS export](../products/vision/cv-scan-satellite/README.md)            |
| Geo-Video | [Local upload, analysis, sensor inputs, deletion and exports](../products/vision/geo-video/README.md#implementation-and-contract) |
| ThermalPredict AI | [Prediction, evaluation, readiness and model configuration](../products/climate/thermalpredict-ai/README.md) |
| Traffic GeoAI     | [Traffic and authenticated contacts](../products/mobility/traffic-geoai/README.md)                            |
| NDC Data Explorer | [Emissions, targets, provenance and local data setup](../products/climate/ndc-data-explorer/README.md)       |
| Autonomy Roadmate | [Routing, scoring and route storage](../products/mobility/autonomy-roadmate/README.md)                        |
