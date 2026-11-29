# Infinity X deployment and rollback

## Verified environment

| Environment | Result |
| --- | --- |
| GitHub development | `infinity-x-autonomous-v2` |
| Cloudflare production | `main`, commit `667810b13139acf7795ed314bff4181a0152fff5` |
| Candidate Cloudflare preview | Commit `38f973b`, successful manual deployment, migrated isolated D1 |
| D1 | Preview now points to `prime8pixels-infinity-cert-20261129` at 028. Production continues to use its original 001–008 database. No production migration ledger was visible. |
| Infrastructure changes | Preview-only deployment and bindings changed. D1 migrations and restore ran on a disposable database. Production deployment and configuration were preserved. |

[Production](https://prime8pixels.pages.dev/) · [Production deployment](https://65819742.prime8pixels.pages.dev/) · [Candidate preview](https://b66ee17f.prime8pixels.pages.dev/)

## Migration order and release

1. Record the current deployment ID, database binding target, schema and an approved Time Travel bookmark for the target environment. Confirm the preview route is reachable with restricted access and that preview credentials are separate.
2. Reconcile 001–008 against the actual schema and data constraints before creating any migration ledger. The observed catalog match confirms object names and types only. Record an explicit baseline. Apply 009 through 028 once, in ascending filename order, to the isolated target. Use a separate backup and review step for a production application.
3. Repeat the proven disposable workflow for the release target. Record the migration 008 bookmark, apply 009–026 using the corrected 015 from the candidate, exercise the controls, then use Time Travel on the disposable target to restore 008 and replay. The preview now points to the isolated D1 database. A pre-027 bookmark was captured before applying 027–028 to staging. Use a fresh bookmark immediately before any authorized production release.
4. Keep the reviewed candidate in preview. Complete the Groq role outputs, canonical approval gates, scheduler emergency drill and physical Android steps. Keep features behind their environment flags. The narrow preview cert kept all scheduled write paths disabled.
5. After explicit production release authorization, schedule the approved schema changes and release. Verify public routes, unauthorized API behavior, preview and production separation, controlled operator workflows, scheduler bounds and provider errors. Document the deployed SHA and URLs.

[Git integration and preview controls](https://developers.cloudflare.com/pages/configuration/git-integration/) · [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)

## Rollback

Return traffic to the previous successful Pages deployment if the application release is unhealthy. Existing migrations are forward-only in this repository. Before removing schema or restoring a production bookmark, seek explicit authorization and account for data written after the bookmark. Stop release traffic and scheduled writes before an authorized destructive database rollback. Validate public routes, access gates and expected records after the rollback.

## Free-tier capacity

Published limits include 500 Pages builds per month, a 500 MB maximum per D1 Free database, 5 GB aggregate D1 storage, 5 million rows read and 100,000 rows written daily, and 50 D1 subrequests per Workers Free invocation. The vault cap is 500 specifications, 500 artifacts and 500 business fact versions per tenant, with HTML and specification payloads limited to 65,536 bytes and facts to 40 KiB. ZIP export is regenerated in memory and capped at 256,000 bytes. Six D1 databases were listed in the account. Actual billing and Groq organization headroom remained unavailable. Indexes, other tables and database page overhead also consume capacity. [Cloudflare Pages limits](https://developers.cloudflare.com/pages/platform/limits/) · [Cloudflare D1 limits](https://developers.cloudflare.com/d1/platform/limits/) · [Cloudflare D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/)

Read exact model and organization limits from Groq and use the lower of published/account quotas and app budgets. The configured account allowance was unavailable. At one scheduled execution per day, a 21-task run requires at least 21 execution days. At the expanded 12 per day it requires at least two, before sequential dependencies, approvals, provider limits, failures and tenant fairness. The normal five PRIME calls per specialist tenant per day can itself bind the 13 Groq roles to at least three quota days. These calculations are upper bounds on capacity and lower bounds on fulfillment time. [Groq rate limits](https://console.groq.com/docs/rate-limits)

## Emergency controls

In the affected environment set `ORCHESTRATION_PAUSED=true` to pause orchestration and `ORCHESTRATION_SCHEDULED=false`, `ORCHESTRATION_MAINTENANCE_ENABLED=false`, `SPECIALISTS_SCHEDULED=false` and `COMMERCIAL_SCHEDULED=false` to stop those scheduled paths. Use `PRIME_ENABLED=false` to close inference and `INFINITY_ENABLED=false` to close private vault access. Verify the effective flags on the intended deployment and observe a skipped tick and denied inference/vault attempts with synthetic data. If deployment health is the issue, roll back Pages separately from D1.

## Artifact lifecycle settings

- `ARTIFACT_RETENTION_DAYS` accepts 1–3650 days and defaults to 90. The resulting expiry is fixed when an operator archives the artifact.
- `ARTIFACT_DELETION_ENABLED` defaults to off. Enable it only after retention approval and archive recovery-policy verification. Keep it off during rollout and rollback. Earlier revisions do not account for deleted-version tombstones when allocating version numbers.
- Package hashes include the stored website generator version. Preserve the renderer for published package versions or add a new versioned renderer before changing HTML, styles or ZIP encoding.
