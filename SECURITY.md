# SherpAI security

## Report a vulnerability

Use GitHub’s private vulnerability reporting when it is available on this repository, or contact a maintainer through a private channel. Include the affected component, version or commit, impact, and enough evidence for maintainers to identify the issue. Redact credentials, session cookies, private dataset records, and personal information. Coordinate testing of deployed systems with the owner. Keep traffic and test data isolated from production.

## Accounts and data access

The web application verifies account sessions through the Next.js proxy. Sign-in and signup create opaque random session tokens. The account SQLite file stores keyed fingerprints with a seven-day expiration. Logout revokes the current session, and rotating the gate secret invalidates existing sessions. Passwords use salted scrypt. The account file and its backups require private filesystem access. A deployment must provide a durable account store shared by all of its web processes.

GeoData and MapDiff share a workspace across the signed-in accounts in an installation. Each signed-in account can read its mapping datasets. The gateway checks the operator role and request origin for writes, forwards only supported routes, and attaches a server-side service credential. Close self-registration before loading private data and review all accounts that already exist. Set `SHERPAI_PUBLIC_ORIGIN` to the canonical HTTPS origin in a managed deployment. Use separate service and data boundaries for isolated tenants. [Deployment guide](docs/DEPLOYMENT_GUIDE.md)

Traffic Contacts uses its own provisioned admin credentials and Express session. NDC uses separately configured operator and machine credentials for restricted import workflows. Public companion URLs reach their respective services directly. Configure and verify the permissions at each independently hosted service, including Supabase database roles and storage where used. [NDC security guide](products/climate/ndc-data-explorer/SECURITY.md)

The integrated launcher checks the host session before forwarding a tool request. It strips the host cookie, preserves tool cookies and filters the reserved cookie name from tool API responses. The [launcher helpers](scripts/companion-boundary.mjs) also remove host credentials from child process defaults. Mounted tools share a development origin and must be trusted. Give independently hosted tools their own access controls.

## API and provider controls

Route requests, city searches and driving scene responses use `private, no-store`, including error responses. The server can reuse [read-only city geometry](docs/REALWORLD_SIMULATION.md#scene-requests) across requests. Keep query strings out of access logs when recording timings.

The application bounds supported account and mapping request bodies, verifies GeoData and MapDiff write privileges, and uses timeouts and redirect restrictions for credentialed provider calls. Routing and authenticated mapping responses use private, uncached headers. Security headers constrain framing and resource origins. The game document has its own WebAssembly policy, and the web policy allows the inline bootstrap code required by the current Next.js build.

The following account and installation budgets are enforced before expensive writes or CV provider requests. They use fixed one-minute windows in the SQLite account store. Both counters advance atomically. An exhausted request receives HTTP 429 with `Retry-After: 60`. City CV pauses before retrying. Login and signup use their own admission budgets.

| Operation | Per account per minute | Per installation per minute |
| --- | ---: | ---: |
| City imagery verification | 100 | 400 |
| Driving run recording | 12 | 120 |
| GeoData writes | 16 | 96 |
| MapDiff writes | 12 | 60 |

Deploy public services behind HTTPS. Keep the Python mapping services private to the gateway, use restricted database roles, and enforce edge request and concurrency budgets appropriate to the deployment. The documented application budgets apply where web processes share one account database. Hosted provider quotas, egress policies, database permissions and cookies require verification against the deployed configuration. [OWASP resource consumption guidance](https://api-security.owasp.org/editions/2023/en/0xa4-unrestricted-resource-consumption/)

## Secrets and supply chain

Store server credentials in ignored local configuration or the deployment secret store. Use distinct credentials in development, CI, and production. Variables prefixed with `NEXT_PUBLIC_` are browser-visible. Restrict the public Mapbox token to its intended sites and scopes. Keep mapping service credentials, AI keys, database URLs, session secrets and private service locations server-side. Use approved registries and verify that deployment logs and browser assets contain only the configuration intended for those audiences.

CI pins GitHub Actions to full commit IDs and grants read-only repository access. Checkouts disable credential persistence. The security workflow scans commits with a checksum-verified Gitleaks release and redacted output. It audits the ten supported npm install paths and the Autonomy Roadmate Bun lock, and fails on high or critical findings. Check Python environments and alternative Bun install paths separately against an advisory database. Use the scoped dependency files and frozen installs documented for each product. [GitHub Actions security guidance](https://docs.github.com/en/actions/reference/security/secure-use)

For local checks, run `npm audit` from the root or an individual npm install path. Use Gitleaks with `--redact=100` when checking commits. Review scanner findings before adding an exact historical fingerprint to the allowlist. Keep secret material out of tickets and commits.

## Incident response

Record the affected environment, component, versions and time range. Limit access to affected workloads and retain sanitized logs. Coordinate with maintainers to revoke and rotate the affected credentials. Rotate the gate secret when site sessions require invalidation. Rebuild affected services from patched locks or requirements, verify access controls and health, and review logs for unexpected privileged reads or writes. Keep production secret rotation, user notification and any history rewrite under explicit operator control.

## Deployment boundaries

Traffic Contacts currently uses a process-local Express session store. Before hosting it as a scaled private service, configure durable sessions, verify TLS and proxy settings, and qualify the target MongoDB deployment. The updated Contacts driver is tested through the integrated local Unix socket on MongoDB 8.2.6. Run database migrations and review role grants against staging before hosting GeoData or NDC with private data. The source and local checks establish application behavior in the tested environment. Production credentials, hosting controls, provider billing limits and managed database policies need separate release verification.

### Mapping runtime dependency checks

The [mapping workflow](.github/workflows/mapping-dependencies.yml) checks both private services together after manifest changes and weekly. It runs [uv pip compile](https://docs.astral.sh/uv/pip/compile/) for Python 3.14 on Linux x86-64 and macOS 14 arm64, then [pip-audit](https://github.com/pypa/pip-audit) checks the resolved packages, including transitive dependencies. The hash lists are retained for 14 days. Use the exact artifact from the failing run when investigating an advisory. Reproduce the workflow locally with the same target, Python version and macOS deployment target.

This checks a fresh resolution of the supported requirements. Installed environments, JVM libraries, checkpoint provenance and licensed training data need separate checks. An advisory requires review against the deployed version and a tested fix. Keep the runner isolated and free of production credentials because source distributions can run build hooks during resolution.
