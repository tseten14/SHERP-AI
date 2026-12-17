# How a request reaches the workspace

1. The [local launcher](../scripts/dev-server.mjs) serves Next.js on loopback and checks the session itself before dispatching mounted tools and game requests. It strips the host cookie before forwarding tool requests. Standalone Next.js needs separate services for those tools.
2. The [Next.js proxy](../apps/web/src/proxy.ts) allows account entry, the login artwork and the [film](../apps/web/src/components/site/launch-film.tsx), poster and captions. A protected page redirects signed-out visitors to login with a local return path. A protected API returns 401. Hosted builds hide local game routes with 404.
3. The [session layer](../apps/web/src/lib/site-gate.mjs) looks up an opaque cookie by its fingerprint. The [account store](../apps/web/src/lib/accounts.mjs) holds users, session expiry and rate limits in SQLite or private PostgreSQL. Logout revokes the session and expires the cookie.
4. The [workspace layout](../apps/web/src/app/(workspace)/layout.tsx) supplies a [persistent shell](../apps/web/src/components/workspace/shell.tsx). Switching between mounted tools preserves their in-memory state. A reload starts a new component tree. Settings and the Mac game launcher have separate pages.

## Where the work runs

| User action | Request path and data owner |
| --- | --- |
| Explore the city or inspect a property | [Map and property handlers](../apps/web/src/app/api/) use the city archive or PostGIS. Routing, imagery and licensed property feeds have separate availability. |
| Drive in the browser | **Driving Simulation** builds scenes in a [worker](../apps/web/src/features/realworld/world.worker.ts). **World Simulation** embeds a [separate renderer](../apps/web/public/gaming-simulation/). Its historical URL is `/maps/gaming-simulation`. |
| Play on a prepared Mac | **Gaming Simulation** at `/gaming-simulation` runs [Godot locally](../products/simulation/gaming-simulation/README.md). Free Roam can send frames to a [canvas](../apps/web/src/app/gaming-simulation/player-transport.ts) and receive input over loopback. The game reads world chunks from disk in either display mode. |
| Publish a map or compare surveys | The [Mapping gateways](API_REFERENCE.md#mapping-gateway) check allowed routes, operator privileges and request limits before forwarding to GeoData and MapDiff with a private service token. |
| Open an Analysis tool | The [directory](../apps/web/src/lib/companion-apps.ts) and [readiness handler](../apps/web/src/app/api/workspace/[tool]/route.ts) resolve a mount or frame URL. [Geo-Video](../products/vision/geo-video/README.md) keeps private uploads on its separate loopback service. |
| Read help or ask a question | [Settings](../apps/web/src/app/settings/[guide]/page.tsx) builds guides from [USER_GUIDE.md](USER_GUIDE.md) and [SYSTEM_DESIGN.md](SYSTEM_DESIGN.md). The [chat route](../apps/web/src/app/api/chat/route.ts) includes the user guide, enabled pages and project context in a server-side model request. |

Check [storage and recovery](PLATFORM_REFERENCE.md#storage-and-recovery) before changing a schema, cache key or artifact location.

## Example change

For a new travel option, follow [the panel](../apps/web/src/components/navigation/directions/panel.tsx) through [request construction](../apps/web/src/components/navigation/directions/requests.ts), [route validation](../apps/web/src/app/api/map/route/route.ts) and [costing](../apps/web/src/lib/map-route-costing.ts). The result returns through [map layers](../apps/web/src/components/navigation/directions/layers.ts). Test both request failures and route selection in the [Explore suite](../apps/web/tests/explore/).

See the [code map](CODEMAP.md) for other entry points, [system design](SYSTEM_DESIGN.md) for runtime details and the [original driving proposal](archive/simulation/ARCHITECTURE.md) for historical context.
