# Ann Arbor Real Estate Explorer

After signing in, open **Real Estate** under **Geography** in **Workspaces**, or visit `/maps/real-estate`. Use the map, address search, or property type filters to find Ann Arbor public records. Select a point, building, or parcel to open the property view. Buildings extrude only when the city reports a usable average height. Use the map modes for 2D, 3D, property orbit, or the central Ann Arbor aerial image.

## Run locally

Use the existing repository and authentication setup. From the repository root, run `npm ci` and `npm run dev`. Once the site is running, sign in and select Real Estate. The module uses the public City GIS services by default for address, building and parcel records. The existing SHERP-AI inventory supplies nearby features and transit-stop context. On a local host where the City GIS certificate chain is trusted through the operating system, `NODE_USE_SYSTEM_CA=1 npm run dev` lets Node use those trusted roots. The live city check used this setting with Node 26.

Optional server settings are described in the [property data guide](PROPERTY_DATA_GUIDE.md). Configure `SHERPAI_REAL_ESTATE_CITY_SNAPSHOT` for indexed, repeatable city data on hosts where the upstream connection is slow. Set `SHERPAI_REAL_ESTATE_IMPORT` only for approved listing, transaction or media data. Set `SHERPAI_REAL_ESTATE_ENQUIRIES_DB` to a private absolute database path to enable enquiries. Read the [architecture](ARCHITECTURE.md) for deployment constraints and the [source register](DATA_SOURCES.md) for attribution and layer coverage.

## Discover, compare and share

The result count applies to the visible search window and filters. Dense windows may show a subset. Zoom in or search an address to reach a specific record. Saved records are stored on this browser. Select up to four records for a shareable comparison. Share links include record identifiers. They require the recipient to sign in.

Sale and rental fields appear when an authorized import is connected. The Market tab plots active asking prices within the current result set, with separate sales and rental views. It shows historical monthly median closed-sale prices separately when transaction records are authorized and configured. An enquiry confirmation means it was saved on this SHERP-AI installation. Handle follow-up through your operator’s intake process.

[QA and performance](TEST_REPORT.md) · [Property data guide](PROPERTY_DATA_GUIDE.md) · [Concept render prompts](RENDER_PROMPTS.md)
