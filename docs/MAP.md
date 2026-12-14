# Explore Map and Navigation

Open **Explore Map** from Home or Workspaces. Select **Navigation** below **Campus shortcuts** to compare trips. The [user guide](USER_GUIDE.md#explore-map-and-navigation) describes the controls. Driving Simulation uses its own route planner.

## Trace a route

1. [Search](../apps/web/src/components/navigation/search.tsx) recognizes coordinates, shortcuts and loaded campus features. It checks the city catalog before falling back to Photon. Queries are bounded to greater Ann Arbor. Internal coordinates use longitude, latitude.
2. The [directions panel](../apps/web/src/components/navigation/directions/panel.tsx) waits for two confirmed stops. Each mode remembers its selected route. Closing the panel or leaving Explore cancels unfinished comparisons. Reopening fetches only missing estimates. Changing a stop clears all four choices.
3. [Requests](../apps/web/src/components/navigation/directions/requests.ts) map car, truck, walking and cycling to the [Next.js route handler](../apps/web/src/app/api/map/route/route.ts). [Costing](../apps/web/src/lib/map-route-costing.ts) applies truck dimensions and load limits. The handler calls Valhalla. Set `VALHALLA_URL` for a dedicated service.
4. [Map layers](../apps/web/src/components/navigation/directions/layers.ts) draw alternatives, position time labels and resolve map clicks. Route availability depends on the provider and road graph. Estimates exclude live traffic and the gap between a pin and its snapped endpoint.

## Rendering and data

- [Map initialization](../apps/web/src/components/navigation/app.tsx) owns the MapLibre instance. [Explore styling](../apps/web/src/components/navigation/explore-style.ts) controls streets, dark mode, satellite imagery and relief. The workspace retains the map when switching tools.
- OpenFreeMap provides vector tiles. The [city store](../apps/web/src/lib/map/city-store.ts) serves the local inventory from PostGIS or the bundled archive. Buildings can use reported or estimated heights. Inspect source fields before interpreting them.
- Satellite overlays two 2024 USDA NAIP images across central Ann Arbor and campus. Beyond their bounds the [base style](../apps/web/src/components/navigation/style.ts) uses regional NASA GIBS MODIS imagery from May 15, 2025 or Mapbox satellite when `NEXT_PUBLIC_MAPBOX_TOKEN` is set at build time.
- Measure and inspect accepts up to 128 vertices for distance or area. The [survey panel](../apps/web/src/components/navigation/survey-panel.tsx) can sample ground elevation or count rendered inventory objects intersecting a valid polygon. Counts depend on the loaded tiles, layers and zoom. Use the [Data Ingestion Pipeline](GEODATA_GUIDE.md) to import CSV or GeoJSON.

For changes to search, layers or routing, run [the Explore suite](../apps/web/tests/explore/) and check [the API contract](API_REFERENCE.md). For inventory releases, see [map data](../apps/web/map-data/README.md).

[OpenFreeMap](https://openfreemap.org/) · [Valhalla](https://valhalla.github.io/valhalla/) · [Photon](https://photon.komoot.io/) · [NASA GIBS](https://www.earthdata.nasa.gov/data/tools/gibs)
