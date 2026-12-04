# MAP

Open **MAP** in the site navigation or **MAP · Ann Arbor** under Selected work. Run the existing npm development or production commands from the repository root. The web workspace's predev and prebuild scripts copy the installed MapLibre worker into the ignored public runtime directory.

**Explore Map** includes place search, feature inspection, survey tools, city layers, and a 2D or pitched 3D basemap. Routed driving and traffic simulation live in the separate **Driving Simulation** workspace. The two workspaces share the Valhalla route service and map data where needed.

## Services and coverage

MapLibre GL JS renders OpenFreeMap vector tiles from OpenStreetMap and OpenMapTiles. Buildings extrude using the tile's render height, which can be estimated by the tile producer. Streets and Dark use the same geography. The six campus shortcuts are curated coordinates. Address searches after a 400 ms typing pause or explicit submit use the Photon public geocoder and are bounded to greater Ann Arbor.

Satellite defaults to NASA GIBS MODIS Terra true color for May 15, 2025, a regional-resolution image. For detailed imagery, supply a domain-restricted public Mapbox token in `NEXT_PUBLIC_MAPBOX_TOKEN` before building. Routing calls the FOSSGIS public Valhalla endpoint through the Next.js route handler. Successful upstream responses can be reused for one hour. Configure a dedicated instance with `VALHALLA_URL` for sustained use. Provider availability, routing graph freshness, alternative routes and imagery coverage vary.

## Explore tools

Survey tools measure line length, polygon area, and buffers using Turf. Imported GeoJSON stays in the browser and uses WGS84 longitude/latitude. The limit is 2 MB and 5,000 features. Explore exposes road and building properties supplied in the vector tiles.

[OpenFreeMap](https://openfreemap.org/) · [Valhalla](https://valhalla.github.io/valhalla/) · [Photon](https://photon.komoot.io/) · [NASA GIBS](https://www.earthdata.nasa.gov/data/tools/gibs)
