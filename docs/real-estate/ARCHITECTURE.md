# Architecture

The module is a lazy-loaded pane in the existing signed-in workspace. The route is `/maps/real-estate`. It uses the same workspace switcher, document policy, authentication, MapLibre worker, existing Ann Arbor basemap and same-origin route service as Explore Map. Three.js loads on demand for interior panoramas.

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

## Data separation

City facts, authorized listings, media, tours, and market statistics have independent contracts. A listing enriches a matching public record. The public API does not forward upstream owner, mailing, assessed-value, or raw provider responses. Market statistics and asking-price markers use active listings from the filtered result set. An authenticated endpoint aggregates authorized closed sales by month and returns medians, observation counts and sources. Transaction identifiers remain on the server. Room sets and floor plans can describe the whole property or individual documented units. Interior hotspots come from authorized metadata and allow only same-origin image paths. Public record and listing identifiers appear in links. Enquiries and contact details do not appear in links or API list responses.

## Deployment

Run on the existing Node server. The optional enquiry file requires a persistent filesystem on a single writer host. Use private filesystem permissions and an operator-provided intake process. On ephemeral hosts leave this workflow unavailable until a durable intake store is configured. All enquiry writes are authenticated, same-origin, payload-bounded and transactional with an account rate limit. The route returns a reference and keeps the message on the configured host. Browser users cannot upload assets into the public directory.
