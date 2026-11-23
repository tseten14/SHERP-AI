# MAP

Open **MAP** in the site navigation or **MAP · Ann Arbor** under Selected work. Run the existing npm development or production commands from the repository root. The web workspace's predev and prebuild scripts copy the installed MapLibre worker into the ignored public runtime directory.

**Explore** includes place search, feature inspection and Street view. **Navigate** opens the planner and provides driving, multi-stop optimization and synthetic perception. **Labs** holds GPS matching and spatial tools. The camera and WebGL canvas are shared across all three.

## Services and coverage

MapLibre GL JS renders OpenFreeMap vector tiles from OpenStreetMap and OpenMapTiles. Buildings extrude using the tile's render height, which can be estimated by the tile producer. Streets and Dark use the same geography. The six campus shortcuts are curated coordinates. Address searches after a 400 ms typing pause or explicit submit use the Photon public geocoder and are bounded to greater Ann Arbor.

Satellite defaults to NASA GIBS MODIS Terra true color for May 15, 2025, a regional-resolution image. For detailed imagery, supply a domain-restricted public Mapbox token in `NEXT_PUBLIC_MAPBOX_TOKEN` before building. Routing calls the FOSSGIS public Valhalla endpoint through the Next.js route handler. Successful upstream responses can be reused for one hour. Configure a dedicated instance with `VALHALLA_URL` for sustained use. Provider availability, routing graph freshness, alternative routes and imagery coverage vary.

Explore offers two street-level views. **Photo Street View** keeps the map visible until a photo opens, then shows the photo location and viewing direction on the inset map. KartaView supplies public directional street photos within 500 m without credentials. Use the zoom control to inspect a photo and the previous and next controls to move between consecutive frames where available. Set `NEXT_PUBLIC_MAPILLARY_TOKEN` to a Mapillary **client** token at build time to prefer Mapillary imagery, including drag-to-look 360° views for panoramas. Coverage varies by location and capture date. Where photos are unavailable, switch to the interactive **3D ground-level view**, which renders the map's street and building geometry. [KartaView imagery license and attribution](https://kartaview.org/terms)

## Simulation and tools

Valhalla polyline6 geometry is decoded into longitude and latitude. The player indexes cumulative segment lengths, interpolates by distance and derives heading from a six-meter chord centered on the vehicle. Vehicle geometry is in meters and transformed into Web Mercator world coordinates in a Three.js custom layer. Playback distributes the estimated journey duration uniformly across distance. Camera rotation follows the shortest angular difference. The elapsed journey and remaining-time estimates describe a simulation.

Switch among Overhead, Behind Car, Driver View and Free Look during a drive with the same route and playback progress. Open **Street photos here** to inspect imagery near the simulated vehicle. The photo inset shows the route, and the street viewer shows the next maneuver from the photo location when it is close to the route.

Labs → Spatial tools measures line length, polygon area and buffers using Turf. Imported GeoJSON stays in the browser and uses WGS84 longitude/latitude. The limit is 2 MB and 5,000 features. Explore and Spatial tools expose road and building properties supplied in the vector tiles.

[OpenFreeMap](https://openfreemap.org/) · [Valhalla](https://valhalla.github.io/valhalla/) · [Photon](https://photon.komoot.io/) · [NASA GIBS](https://www.earthdata.nasa.gov/data/tools/gibs) · [MapillaryJS](https://mapillary.github.io/mapillary-js/)

## Engineering labs

**Map Matching** accepts a single GPX track segment or route, a GeoJSON LineString or MultiPoint, or ordered Point features. The local file limit is 1 MB. Match requests send 2–250 ordered coordinates within greater Ann Arbor to Valhalla. Generate reproducible synthetic observations by sampling a selected route at a chosen spacing and adding offsets uniformly within the noise disk. The mean raw and matched errors use only paired observations with a known synthetic reference. On uploads, the UI reports match coverage without asserting positional accuracy. Alternate-path separation over 8 meters flags possible ambiguity; agreement between returned paths does not establish certainty. Inspect photos near a selected match to see the raw GPS point, matched coordinate and photo location together. [Valhalla trace attributes](https://valhalla.github.io/valhalla/api/map-matching/)

**Optimization** compares the displayed stop order with an exhaustive search over permutations of up to six deliveries and, for two vehicles, every nonempty split. Each vehicle returns to the same depot. The objective minimizes the sum of estimated elapsed tour times on the directed driving-time matrix, including waits. Enter delivery windows in minutes from departure and demands in consistent load units. Original two-vehicle tours split the displayed list into consecutive halves. Distances and driving durations come from separately routed tour geometries. Playback pauses at each delivery until you resume, and the planner and player offer nearby photos for stops. Scheduled waits contribute to the modeled tour time. Exiting a tour returns to its stop list and comparison. Returning to the route planner restores the original origin and destination. Changing either endpoint starts a new stop list. [Valhalla travel-time matrices](https://valhalla.github.io/valhalla/api/matrix/)

**Synthetic perception** is an optional overlay in Navigate. It shares the vehicle’s route, clock, scrubber and camera. Neighboring vehicles, walkers and cones are placed parametrically along or beside the route. The 32-meter coverage ring, sampled object outlines and telemetry are synthetic. The scene uses a flat local tangent plane and includes no sensor acquisition, perception inference, collision prediction or vehicle control.

The labs use the existing server-side `VALHALLA_URL` configuration and require the route, trace_attributes and sources_to_targets actions. No new credentials or database are required.

## Local benchmark

Run a production server, then run `node apps/web/scripts/benchmark-map.mjs after 3000` with its port. Use `before` against the previous eight-mode build. Each viewport gets a fresh Chrome context. Readiness is elapsed time from navigation until route calculation is enabled, JavaScript is the encoded size of completed Next.js script requests at readiness, and blocking is the sum of observed long-task time over 50 ms before readiness. Playback samples browser animation callbacks for eight seconds. Heap readings include garbage collection and do not measure GPU memory. The browser uses software WebGL support and desktop hardware for both viewport sizes.

November 23 local comparison against commit `567cb4d`, using Michigan Stadium → North Campus. Each cell gives baseline → final. These are individual lab runs with external map resources and cacheable routing.

| Measurement | Desktop 1440 × 960 | Mobile viewport 390 × 844 |
| --- | --- | --- |
| Route planner ready | 589 → 888 ms | 593 → 583 ms |
| Initial Next.js scripts, encoded | 635 → 438 KiB | 635 → 438 KiB |
| Observed long-task blocking before readiness | 0 → 0 ms | 0 → 0 ms |
| Calculate click to navigation available | 59 → 58 ms | 57 → 57 ms |
| Browser animation callbacks during playback | 60 → 60 per second | 60 → 60 per second |
| Browser route requests per calculation | 1 → 1 | 1 → 1 |

On the revised build, a separate one-minute synthetic perception run sampled 40, 42, 62, 51, 38, 42 and 39 MiB of JS heap at ten-second intervals. A separate mobile viewport run with 4× CPU throttling measured 831 ms to first-open Labs, 48 ms back to Explore and 36 ms to Navigate. API latency here includes the local server cache. Tile downloads, GPU memory, physical-device performance and field latency need separate measurement.
