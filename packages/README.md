# Shared packages

| Directory | Consumers and entry points |
| --- | --- |
| [content](content/src/index.ts) | `@sherpai/content` supplies typed project slugs, summaries, status and publication flags to the studio. Keep case studies, links and sitemap entries consistent. |
| [tokens](tokens/src/) | `@sherpai/tokens` provides theme variables in `styles.css`, shared chrome in `chrome.css`, companion variables in `companion.css` and raw values in `tokens.json`. Update source tokens before refreshing any product copies. |
| [map](map/src/) | Map types and the [workspace center listener](map/src/workspace-center.ts) for explicit geographic handoffs to companion apps. Messages carry longitude before latitude. |
| [mapping-contracts](mapping-contracts/python/) | Shared Python data contracts for GeoData and MapDiff. See [service setup](../docs/DEPLOYMENT_GUIDE.md) and [mapping architecture](../docs/architecture/GEODATA_MAPDIFF.md). |
| [ui](ui/) | Reserved for reusable UI primitives. Feature components currently live in [apps/web](../apps/web/README.md). |

## Changes that cross package boundaries

- When adding a project, pair its slug with the [case study](../apps/web/src/lib/case-studies.ts). Check the gallery, project page, social image and sitemap. Only published projects are offered as destinations by [Ask SherpAI](../apps/web/src/app/api/chat/route.ts).
- The [workspace sender](../apps/web/src/components/workspace/companion-pane.tsx) sends a center only after a user action. A receiver checks the embedding window and origin, then passes latitude first to the callback. Test with an asymmetric pair so swapped axes are visible.
- Keep service payload changes aligned with [the gateway](../apps/web/src/lib/mapping-gateway.ts) and [HTTP reference](../docs/API_REFERENCE.md).

The root npm workspace covers JavaScript packages with a `package.json`. The Python services load the mapping contracts through their Python environment.
