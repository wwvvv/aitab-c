# S4-e legacy inventory and retirement

Scope: old non-browser service modules, scripts, tests, and docs under `source/webos`; excludes Worker implementation and browser adapter changes owned separately. Contract: [API_SDK.md §3](../API_SDK.md), especially S4-e. No D1 data, permissions, or deployed services are changed.

## Retired service paths

The local runtime now returns no-store 404 for `/dtab/*` and `/ddli-ai/*` before dispatching any old handler. The makers HTTP proxy rejects those prefixes before initializing or calling an upstream; local-server routing and the VPS API transport allowlist also reject them before reading cookies or forwarding a request. The PostgreSQL schema and public non-legacy API routes are unchanged.

| Module | Old mapping | Result |
|---|---|---|
| `ddli-lite/src/runtime.mjs` | `/dtab/*`: auth, desktop/apps/reset, sync/notes/history, AI status, storage, assets/admin, reader, app center, components, site settings | 404 boundary in aggregate handler; other handlers are no longer routed. |
| `ddli-lite/src/makers-handler.mjs` | Any old-prefix request could be sent to the HTTPS API | Early 404 before proxy initialization/upstream request. |
| `ddli-lite/src/local-server.mjs` | Old-prefix dispatch to runtime | No legacy handler dispatch; local server fallback returns 404. |
| `ddli-lite/src/api-server.mjs` + `src/cloud-routes.mjs` | Legacy API method/size mappings remain for direct module compatibility and isolated contracts; public VPS transport rejects old prefixes before consulting them. |
| `ddli-lite/src/ai-gateway.mjs`, `ai-handler.mjs` | `/ddli-ai/v1/{status,chat/completions}` and downstream `/dtab/ai/status` | Unreachable from live route surfaces; makers assembly no longer includes the AI gateway or old agent client. Source modules/tests remain historical. |
| `ddli-lite/src/itab-icons.mjs` | Desktop PUT transformation on `/dtab/desktop` | Runtime route guard precedes transformation. Adapter owner was informed this helper is safe to remove if no other direct callers. |

## Assembly, scripts, deployment, docs

| Module | Path / method | Result / blocker |
|---|---|---|
| `ddli-lite/scripts/assemble-makers.mjs` | Generated `/cloud-functions/dtab/*`, `/agents/ddli-ai/v1/*`, AI route manifest | Removed legacy generated routes, AI agent outputs/manifest field, and old AI clients from the alternate makers source bundle; retained current catalogue/template and public routes. Missing optional admin artifacts produce a static unavailable page. |
| `ddli-lite/scripts/assemble-vps-api.mjs:18-26` | packages runtime handler closure | Still packages legacy handler modules; not exposed by route allowlist, but stale source files remain in VPS closure. Remove safely after closure verification. |
| `ddli-lite/scripts/verify-functional-browser.mjs`, `verify-official.mjs`, `diagnose-login.mjs` | expects/observes `/dtab/*` | Legacy operational tooling still contains old expectations; update to S4 or mark/retire. |
| `ddli-lite/deploy/Dockerfile.api`, `deploy/ddli-api.service` | starts VPS service | Entrypoints remain, but service transport returns 404 for old paths; no deployed service touched. |
| `ddli-lite/README.md:71` | describes old document handler routes | Stale documentation remains to update. |

## Tests and fixtures

| Test | Classification / remaining action |
|---|---|
| `tests/runtime.test.mjs` | Updated aggregate runtime test to assert no-store 404 for auth, desktop, assets, and AI paths without DB connections; maker/local routing checks updated. |
| `tests/assembly.test.mjs`, `assembly-2331.test.mjs` | Legacy generated route assertion changed to expect no `/cloud-functions/dtab/*`. |
| `tests/makers-handler.test.mjs` | Updated to assert retired-prefix 404s and zero upstream calls; current template route remains covered. |
| Handler-specific auth/admin/assets/reader/components/notes/history tests | Test retired old handlers in isolation and contain real API/security behavior; retained as unit tests, not client-contract assurances. Not mass-deleted. |
| Runtime/PostgreSQL contracts | Old-path live integration assertions remain (`native-postgres.contract.mjs`, `auth-postgres.contract.mjs`, `runtime-postgres.contract.mjs`, `postgres.contract.mjs`, `self-password-postgres.contract.mjs`); update/retire selectively while retaining unrelated database checks. |
| `history-client.test.mjs`, `notes-v2-browser.test.mjs` | Negative assertions that browser callers do not send old routes; retain. |

## Non-route old strings

`aitab_lite` is the PostgreSQL schema, not a D1 binding: preserve it and all data. `aitab://` links, `/aitab-assets/`, vendor names, asset URLs, and fixture snapshots are UI/assets or historical payload, not HTTP API calls. `itab-*` source adapters are excluded from this service-owned change.

## Remaining old-prefix inventory

Runtime/transport exposure is retired at the aggregate, makers, local, and VPS boundaries. Residual source references are in isolated legacy handler modules and their direct unit tests; API assembly closure still lists some of those modules; test scripts and deployment/docs still encode legacy expectations. These are not reachable API routes after the guards but prevent a source-wide zero. Frontend adapter callers and source/workers references are outside this module’s ownership. No checks were run; parent owns verification.
