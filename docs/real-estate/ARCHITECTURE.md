# Real Estate Explorer architecture

The [workspace shell](../../apps/web/src/components/workspace/shell.tsx) loads the signed-in pane at `/maps/real-estate`. It shares authentication, the MapLibre worker, the Ann Arbor basemap and the same-origin route service with Explore Map. Three.js loads on demand for property simulations and interior panoramas.

## Source map

| Area | Start here | Responsibility |
| --- | --- | --- |
| [Client](../../apps/web/src/features/real-estate/) | `workspace.tsx`, `map.tsx`, `panels.tsx` | Manage viewport searches, the citywide directory, layers, selected records and comparisons. `model.ts` defines the shared record types and ID checks. |
| [3D preview](../../apps/web/src/features/real-estate/property-scene.tsx) | `site-plan.ts`, `architecture.ts`, `landscape.ts`, `building-mesh.ts` | Project the footprint to local metres, choose a frontage and build batched geometry. |
| [Walkthrough](../../apps/web/src/features/real-estate/walkthrough.ts) | `apartment.ts`, `rooms.ts`, `walkthrough.ts` | Fit example interiors and control the camera, movement and collision checks. `panorama.tsx` displays a separate provider tour. |
| [Property APIs](../../apps/web/src/app/api/real-estate/) | `properties`, `layer`, `history`, `enquiries` | Validate requests and return records, overlays or aggregate history. Enquiries go to private storage. |
| [Server services](../../apps/web/src/lib/real-estate/) | `city.ts`, `snapshot.ts`, `imports.ts`, `enquiry.ts` | Match City geometry, query the local snapshot, resolve authorized data by exact record ID and store enquiries. |
| [PySpark importer](../../data-pipeline/real-estate/ingest.py) | `city` and `listings` commands | Build the SQLite snapshot and provider JSON. See the [property data guide](PROPERTY_DATA_GUIDE.md) for required fields. |

Use the [real estate tests](../../apps/web/tests/real-estate/) to check changes to record selection, geometry, media and navigation.

```mermaid
flowchart LR
  Browser[Real Estate workspace] --> API[Same-origin property and layer APIs]
  API --> City[Public City REST services]
  API --> Snapshot[Optional read-only city snapshot]
  API --> Archive[Existing SHERP-AI archive or PostGIS]
  API --> Import[Authorized listing, sales and media manifest]
  Browser --> Routes[Existing Valhalla route API]
  Browser --> Inquiries[Authenticated enquiry endpoint]
  Inquiries --> Intake[Private SQLite intake]
  PySpark[PySpark ingestion] --> Snapshot
  PySpark --> Import
```

## Geographic serving

Viewport requests are bounded to Ann Arbor and capped by layer. Camera motion reuses the existing map instance. The server requests WGS84 geometry, filters available fields, validates coordinate bounds and polygon closure, and caches upstream reads. The optional snapshot uses SQLite RTree bounds and per-feed identifier and parcel indices. The existing regional archive uses PostGIS when configured. The Real Estate module adds no PostGIS migration and shares geography through the existing accepted contract.

ArcGIS public fields map to explicit display attributes. Property records distinguish points, parcels and buildings through stable source IDs. Associated footprints require a shared parcel ID or geometric evidence. Zoning and floodplain use spatial intersection. Unknown building heights stay flat, and all visible extrusions derive their height from the city attribute. The map uses native MapLibre navigation, keyboard controls, touch, pitch and bounded orbit. GeoJSON sources are tiled and culled by the map renderer. Optional terrain and aerial imagery load on demand. The selected parcel and route are separate overlays.

## Property simulation

The selected property loads a separate Three.js scene. The client requests 100 metres of nearby features from the existing world endpoint. A missing inventory still allows the City footprint to render. Each polygon of a multi-part structure is selectable. The local coordinate system uses metres and preserves interior rings. The front is selected from nearby entrance nodes, street direction and available clearance. An exit restores the underlying map and browsing state. A building or parcel can display a unique spatially matching address without inheriting that address's listing or media.

The renderer batches static geometry by finish, reuses shadow maps and stops requesting frames at rest. It renders one example interior at the selected floor elevation. Movement tests the current footprint, courtyards, partitions and furniture. The renderer does not infer private room data or use generated geometry to populate listing fields. When checking the exterior from the street, the explicit outbound link uses [Google Maps panorama URLs](https://developers.google.com/maps/documentation/urls/get-started#street-view-action).

The apartment directory needs `address`, `parcels` and `buildings` in the same SQLite snapshot to group pins by physical building. The spatial index identifies candidate pairs. Point-in-polygon checks exclude holes and bounding-box false positives. The server caches the grouped results for the current database connection. Page zero includes minimal pin data for the entire matched set. The card list pages independently. With any of the three feeds missing, the directory pages through residential parcels from the live City service. Active sale records match provider identifiers exactly, including when several addresses occupy the same building.

For an apartment view, the planner projects each candidate facade into metres and clips boundary segments, including courtyard edges, to the proposed width. The closest obstruction constrains depth. Examples occupy different window walls and can overlap because they illustrate alternative layouts. A whole-floor view remains available for narrow buildings with walkable space. Only the selected layout needs furnished geometry. A change of floor moves it vertically and preserves its alignment to the exterior.

## Data separation

City facts, authorized listings, media, tours, and market statistics have independent contracts. A listing enriches a matching public record. The public API does not forward upstream owner, mailing, assessed-value, or raw provider responses. Market statistics and asking-price markers use active listings from the filtered result set. An authenticated endpoint aggregates authorized closed sales by month and returns medians, observation counts and sources. Transaction identifiers remain on the server. Room sets and floor plans can describe the whole property or individual documented units. Interior hotspots come from authorized metadata and allow only same-origin image paths. Public record and listing identifiers appear in links. Enquiries and contact details do not appear in links or API list responses.

## Deployment

Run on the existing Node server. The optional enquiry file requires a persistent filesystem on a single writer host. Use private filesystem permissions and an operator-provided intake process. On ephemeral hosts leave this workflow unavailable until a durable intake store is configured. All enquiry writes are authenticated, same-origin, payload-bounded and transactional with an account rate limit. The route returns a reference and keeps the message on the configured host. Browser users cannot upload assets into the public directory.
