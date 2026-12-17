# Traffic GeoAI data flow

[Setup](README.md) · [Product guide](../../README.md)

## Request lifecycle

[CoordinateInput](src/components/CoordinateInput.tsx) validates the origin, radius and optional destination. [Index](src/pages/Index.tsx) owns the input snapshot, inspector tabs, selected road and route, network choice and request cancellation. Changing an input invalidates previous results. Check the abort signal after each request before committing state, including loading and error state.

## Data sources

| Mode | Area radius | Driving route |
| --- | --- | --- |
| Ann Arbor in the SherpAI mount | [City client](src/lib/api/city.ts) reads the local OpenStreetMap snapshot through `/api/map/city`. It checks coverage and truncation before computing road lengths inside the circle. | `/api/map/route` returns Valhalla candidates. When the snapshot covers the full search box, each route gets its own count of signals within 25 m. Nearby signals can belong to other streets. |
| Public network | [Traffic client](src/lib/api/traffic.ts) posts to the mounted Express [traffic-analysis endpoint](../../backend/routes/traffic-api.js) for OpenStreetMap features. | OSRM supplies modeled trips. Infrastructure belongs to the primary corridor. Selecting an alternative changes the highlighted route. |

The city option requires an eligible area or pair of endpoints. Missing city signal coverage leaves the route estimates usable and the count unavailable. A zero count means a completed scan found no signals. Neither provider supplies live traffic.

## Display and checks

- [MapView](src/components/MapView.tsx) uses Leaflet layers above a MapLibre basemap. Keep route and road coordinates in latitude, longitude order after converting GeoJSON at the client boundary.
- [RouteComparison](src/components/RouteComparison.tsx) preserves provider order. The fastest estimate can belong to an alternative. [AnalysisDashboard](src/components/AnalysisDashboard.tsx) handles missing metrics and incomplete coverage.
- [Road groups](src/lib/road-groups.ts) supply both filter categories and map colors. [Inspector styles](src/pages/traffic.css) control desktop and mobile layout.

Run `npm test -- src/lib/api/city.test.ts src/components/RouteComparison.test.tsx src/pages/Index.test.tsx` from this directory for geometry, ranking and request-state regressions.
