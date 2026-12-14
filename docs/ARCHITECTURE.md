# How a request reaches the workspace

1. **Entry.** The [local launcher](../scripts/dev-server.mjs) serves Next.js and mounted companion paths on one loopback origin. A production Next.js process requires separate companion deployments. [Request handling](../apps/web/src/proxy.ts) allows account entry and checks the session on protected pages and APIs.
2. **Routing.** The [workspace layout](../apps/web/src/app/(workspace)/layout.tsx) supplies a [persistent shell](../apps/web/src/components/workspace/shell.tsx). Switching between mounted instruments keeps their in-memory state. A full reload starts a new component tree.
3. **Data.** Map and property handlers live in [app/api](../apps/web/src/app/api/). The inventory can use the bundled archive or PostGIS. Driving transfers scene geometry from a worker. World Simulation loads a separate runtime. The Mapping gateway sends allowed requests to private services. Each companion owns its UI and backend.
4. **Persistence.** Browser state, local SQLite accounts, mapping versions, trained artifacts and external data feeds have different lifetimes. See [storage and recovery](PLATFORM_REFERENCE.md) before changing a schema or cache key.

## Example change

For a new travel option, follow [the panel](../apps/web/src/components/navigation/directions/panel.tsx) through [request construction](../apps/web/src/components/navigation/directions/requests.ts), [route validation](../apps/web/src/app/api/map/route/route.ts) and [costing](../apps/web/src/lib/map-route-costing.ts). The result returns through [map layers](../apps/web/src/components/navigation/directions/layers.ts). Test both request failures and route selection in the [Explore suite](../apps/web/tests/explore/).

See the [code map](CODEMAP.md) for other entry points, [system design](SYSTEM_DESIGN.md) for runtime details and the [original driving proposal](archive/simulation/ARCHITECTURE.md) for historical context.
