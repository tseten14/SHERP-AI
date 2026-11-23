# MAP

Open **MAP** in the site navigation or **MAP · Ann Arbor** under Selected work. Run the existing npm development or production commands from the repository root. The web workspace's predev and prebuild scripts copy the installed MapLibre worker into the ignored public runtime directory.

## Services and coverage

MapLibre GL JS renders OpenFreeMap vector tiles from OpenStreetMap and OpenMapTiles. Buildings extrude using the tile's render height, which can be estimated by the tile producer. Streets and Dark use the same geography. The six campus shortcuts are curated coordinates. Submitted address searches use the Photon public geocoder and are bounded to greater Ann Arbor.

Satellite defaults to NASA GIBS MODIS Terra true color for May 15, 2025, a regional-resolution image. For detailed imagery, supply a domain-restricted public Mapbox token in `NEXT_PUBLIC_MAPBOX_TOKEN` before building. Routing calls the FOSSGIS public Valhalla endpoint through the Next.js route handler. Successful upstream responses can be reused for one hour. Configure a dedicated instance with `VALHALLA_URL` for sustained use. Provider availability, routing graph freshness, alternative routes and imagery coverage vary.

Street mode provides an interactive ground-level camera. Set `NEXT_PUBLIC_MAPILLARY_TOKEN` to a Mapillary **client** token at build time for photo discovery and the MapillaryJS viewer. Choose a nearby image in the selector and use the viewer's controls to navigate connected photos. Coverage markers represent returned images around the selected point.

## Simulation and tools

Valhalla polyline6 geometry is decoded into longitude and latitude. The player indexes cumulative segment lengths, interpolates by distance and derives heading from the current segment. Vehicle geometry is in meters and transformed into Web Mercator world coordinates in a Three.js custom layer. Playback distributes the estimated journey duration uniformly across distance. Camera rotation follows the shortest angular difference. The elapsed journey and remaining-time estimates describe a simulation.

Map Lab measures line length, polygon area and buffers using Turf. Imported GeoJSON stays in the browser and uses WGS84 longitude/latitude. The limit is 2 MB and 5,000 features. Explore and Map Lab expose road and building properties supplied in the vector tiles.

[OpenFreeMap](https://openfreemap.org/) · [Valhalla](https://valhalla.github.io/valhalla/) · [Photon](https://photon.komoot.io/) · [NASA GIBS](https://www.earthdata.nasa.gov/data/tools/gibs) · [MapillaryJS](https://mapillary.github.io/mapillary-js/)

## Engineering labs

**Map Matching** accepts a single GPX track segment or route, a GeoJSON LineString or MultiPoint, or ordered Point features. The local file limit is 1 MB. Match requests send 2–250 ordered coordinates within greater Ann Arbor to Valhalla. Generate reproducible synthetic observations by sampling a selected route at a chosen spacing and adding offsets uniformly within the noise disk. The mean raw and matched errors use only paired observations with a known synthetic reference. On uploads, the UI reports match coverage without asserting positional accuracy. Alternate-path separation over 8 meters flags possible ambiguity; agreement between returned paths does not establish certainty. [Valhalla trace attributes](https://valhalla.github.io/valhalla/api/map-matching/)

**Optimization** compares the displayed stop order with an exhaustive search over permutations of up to six deliveries and, for two vehicles, every nonempty split. Each vehicle returns to the same depot. The objective minimizes the sum of estimated elapsed tour times on the directed driving-time matrix, including waits. Enter delivery windows in minutes from departure and demands in consistent load units. Original two-vehicle tours split the displayed list into consecutive halves. Distances and driving durations come from separately routed tour geometries. Playback depicts movement along that geometry and omits waiting at stops. [Valhalla travel-time matrices](https://valhalla.github.io/valhalla/api/matrix/)

**Autonomous** shares Drive's route, clock, scrubber and camera. Neighboring vehicles, walkers and cones are placed parametrically along or beside the route. The 48-meter coverage ring, sampled object outlines and telemetry are synthetic. The scene uses a flat local tangent plane and includes no sensor acquisition, perception inference, collision prediction or vehicle control.

The labs use the existing server-side `VALHALLA_URL` configuration and require the route, trace_attributes and sources_to_targets actions. No new credentials or database are required.
