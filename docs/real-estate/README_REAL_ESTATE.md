# Ann Arbor Real Estate Explorer

After signing in, open **Real Estate** under **Geography** in **Workspaces**, or visit `/maps/real-estate`. Use the map, address search, or property type filters to find Ann Arbor public records. Select a point, building, or parcel to open the property view. Buildings extrude only when the city reports a usable average height. Use the map modes for 2D, 3D, property orbit, or the central Ann Arbor aerial image.

## Find an apartment or condo

In **Discover**, choose **Apartments & condos**. With the local city snapshot, each pin represents one matched building. Select a pin anywhere on the map or page through the list. Where the city maps several addresses inside the outline, use **Addresses in this building** under **Property** to open another record. Each record keeps its own share link, provider media and listing status. Choose **Map area** to return to nearby records, or search for a specific address.

The directory covers residential addresses linked to qualifying parcels and located inside mapped buildings. Addresses outside an outline, missing parcel links and newer construction can leave gaps. Without the indexed city snapshot, the directory pages through public parcels and footprint coverage varies. **For sale** appears when a provider is connected and shows active sale records from the authorized import. A pin alone says nothing about availability.

## Walk through a building

Select a mapped building or address. The Property view opens a 3D model where a usable City footprint exists. If there are several structures, choose one from the menu above the model. Drag to orbit and scroll or use the zoom buttons. Choose **Front door** to look around at street level and **Orbit** to pull back. Select **Enter building** and drag to look around. Walk with WASD or the on-screen arrows, turn with the left and right arrow keys, and use the room and floor menus where available. **Exit building** or Escape returns to the exterior. **Back to map** closes the record.

The City supplies the ground outline and sometimes an average height. The simulation estimates any missing height, facade finishes, roof shape, floor count, layout, fixtures and landscaping. In apartment buildings, use **Simulated space** to switch between example studios, one-bedroom layouts and a whole-floor view where space permits. Each example faces a different exterior wall. The area shown describes the example. Use **Jump to room** to visit the kitchen, living room, sleeping area or bathroom. The floor selector changes the elevation and view while retaining the example layout. A City footprint cannot establish how rooms or individual units are arranged. The Interior tab keeps approved photos, plans and panorama tours separate. Vacant land and records without a usable footprint retain the map view.

The property preview overlays City outlines on the local 2024 USDA aerial mosaic where covered. The external Google Street View link requests a nearby viewpoint facing the site. Google may show an older panorama, another nearby location or no imagery. The link only sends coordinates to Google when opened.

## Run locally

Use the existing repository and authentication setup. From the repository root, run `npm ci` and `npm run dev`. Once the site is running, sign in and select Real Estate. The module uses the public City GIS services by default for address, building and parcel records. The existing SHERP-AI inventory supplies nearby features and transit-stop context. On a local host where the City GIS certificate chain is trusted through the operating system, `NODE_USE_SYSTEM_CA=1 npm run dev` lets Node use those trusted roots. The live city check used this setting with Node 26.

Optional server settings are described in the [property data guide](PROPERTY_DATA_GUIDE.md). Configure `SHERPAI_REAL_ESTATE_CITY_SNAPSHOT` for indexed, repeatable city data on hosts where the upstream connection is slow. During development the server also detects `.local-db/estate-city.sqlite` at the repository root if the snapshot variable is unset. Production requires the explicit path to use a snapshot. Set `SHERPAI_REAL_ESTATE_IMPORT` only for approved listing, transaction or media data. Set `SHERPAI_REAL_ESTATE_ENQUIRIES_DB` to a private absolute database path to enable enquiries. Read the [architecture](ARCHITECTURE.md) for deployment constraints and the [source register](DATA_SOURCES.md) for attribution and layer coverage.

## Discover, compare and share

**Map area** counts records in the current search window. Dense windows may show a subset. Zoom in or search an address to reach a specific record. The apartment and sale directories page through citywide results independently of the map. **Saved** keeps up to 60 record IDs in this browser. Select up to four records for a shareable comparison. Share links include record identifiers and require the recipient to sign in.

Sale and rental fields appear when an authorized import is connected. The Market tab plots active asking prices within the current result set, with separate sales and rental views. It shows historical monthly median closed-sale prices separately when transaction records are authorized and configured. An enquiry confirmation means it was saved on this SHERP-AI installation. Handle follow-up through your operator’s intake process.

[QA and performance](TEST_REPORT.md) · [Property data guide](PROPERTY_DATA_GUIDE.md) · [Concept render prompts](RENDER_PROMPTS.md)

## Cinematic views and local video

The map shares Explore's road styling, badges, lighting, imagery and zoom cache. Cluster counts expand on selection. Prices and availability appear only for matched provider records. Select **Camera moves** in the exterior view, or **Interior walkthrough** inside a simulated space. For licensed stills, **Studio** offers local video generation, a source comparison and estimated depth exports. See [model setup, data rights and limitations](LOCAL_VISUALIZATION.md).
