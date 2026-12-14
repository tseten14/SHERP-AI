# Shared packages

| Directory | Consumers and entry points |
| --- | --- |
| [content](content/src/index.ts) | `@sherpai/content` supplies typed project slugs, summaries, status and publication flags to the studio. Keep case studies, links and sitemap entries consistent. |
| [tokens](tokens/src/) | `@sherpai/tokens` provides theme variables in `styles.css`, shared chrome in `chrome.css`, companion variables in `companion.css` and raw values in `tokens.json`. Update source tokens before refreshing any product copies. |
| [map](map/src/) | Map types and the [workspace center listener](map/src/workspace-center.ts) for explicit geographic handoffs to companion apps. Messages carry longitude before latitude. |
| [mapping-contracts](mapping-contracts/python/) | Shared Python data contracts for GeoData and MapDiff. See [service setup](../docs/DEPLOYMENT_GUIDE.md) and [mapping architecture](../docs/architecture/GEODATA_MAPDIFF.md). |
| [ui](ui/) | Reserved for reusable UI primitives. Feature components currently live in [apps/web](../apps/web/README.md). |

The root npm workspace covers JavaScript packages with a `package.json`. The Python services load the mapping contracts through their Python environment.
