# Infinity X deployment and rollback

## Verified environment

| Environment | Result |
| --- | --- |
| GitHub development | `infinity-x-autonomous-v2` |
| Cloudflare production | `main`, commit `667810b13139acf7795ed314bff4181a0152fff5` |
| Candidate Cloudflare preview | Commit `476a9d1`, successful Access-protected manual deployment, migrated isolated D1 |
| D1 | Preview now points to `prime8pixels-infinity-cert-20261129` at 030. Production continues to use its original 001–008 database. No production migration ledger was visible. |
| Infrastructure changes | Preview-only deployment and bindings changed. D1 migrations and restore ran on a disposable database. Production deployment and configuration were preserved. |

[Production](https://prime8pixels.pages.dev/) · [Production deployment](https://65819742.prime8pixels.pages.dev/) · [Candidate preview](https://be44e2f0.prime8pixels.pages.dev/)

## Migration order and release

1. Record the current deployment ID, database binding target, schema and an approved Time Travel bookmark for the target environment. Confirm the preview route is reachable with restricted access and that preview credentials are separate.
2. Reconcile 001–008 against the actual schema and data constraints before creating any migration ledger. The observed catalog match confirms object names and types only. Record an explicit baseline. Apply 009 through 030 once, in ascending filename order, to the isolated target. Use a separate backup and review step for a production application.
3. Repeat the proven disposable workflow for the release target. Record the migration 008 bookmark, apply 009–026 using the corrected 015 from the candidate, exercise the controls, then use Time Travel on the disposable target to restore 008 and replay. The preview now points to the isolated D1 database. A pre-027 bookmark was captured before applying 027–028 to staging. Staging also captured a pre-029 bookmark and applied 029–030. Use a fresh bookmark immediately before any authorized production release.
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

## Service renewal scheduling

The existing `Infinity X production checks` GitHub workflow calls the authenticated maintenance API. After release approval, enable `SERVICE_RENEWALS_SCHEDULED=true` for the intended deployment and reuse the existing `MAINTENANCE_KEY` and `PRIME8PIXELS_MAINTENANCE_KEY`. Keep them in their respective secret stores. Every tick prepares up to 20 active schedules due within 14 days. The next tick catches up further periods. Monthly and annual values are projections. A manual tenant-scoped preparation control remains available. Set `SERVICE_RENEWALS_SCHEDULED=false` to stop automated preparation.

## Fact erasure and restore

- `PRIVACY_ERASURE_ENABLED` defaults to off. `PRIVACY_ERASURE_WAIT_DAYS` defaults to seven. Zero was used only for the synthetic drill. Configure the approved wait before authorizing an erasure. `PRIVACY_BACKUP_WINDOW_DAYS` defaults to a conservative 30 and records the estimated restoration window; use seven only after confirming the Free plan and separately tracking all exports. D1 Time Travel is always on. Restore does not remove older bookmarks, and Cloudflare documents no per-record removal from the historical window. [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)
- From the Command Centre download each affected tenant’s erasure ledger to authorized independent storage. Preserve its exact bytes and SHA-256. Keep an external backup and copy inventory. If a trustworthy ledger is unavailable, quarantine the restored copy.
- Restore into a quarantine environment. Disconnect or block every other deployment and API serving that database, including older immutable Pages preview URLs. Set `PRIVACY_RESTORE_HOLD=true`, redeploy the guard-enabled build and verify the ordinary APIs return 503. Enable `PRIVACY_ERASURE_ENABLED=true` for the drill and pin the trusted journal hash with `PRIVACY_RESTORE_LEDGER_SHA256`. Verify production and quarantine bindings before restoring.
- After restore, ensure migrations 029–030 and tenant credentials are available in quarantine. With the proper tenant operator bearer and same-origin JSON, POST to `/api/privacy` with an `action` of `replay`, `confirmed: true`, and the original ledger text in `ledger`. Verify the returned count and hash against the independent ledger. For each recorded entry still present, check `/api/privacy?view=verify&fact=FACT_ID` for verified erasure. Repeat for each affected tenant. Retain the result and keep the hold in place on any mismatch.
- Only after the authorized restore review, clear the hold and pinned digest, disable test erasure settings, expire temporary credentials and validate ordinary and forbidden API routes. Keep erasure disabled during production migration and rollback unless its policy is separately approved.

## Live certification controls

The active preview permits manual QA task preparation for `qa-certification-live` during its 48-hour certification window. Ordinary scheduled progression remains disabled for the QA tenant. Keep the private Access policy and operator/customer credentials separate. Confirm `GROQ_API_KEY` as a Preview secret, `GROQ_MODEL` as an enabled Free model and `PRIME_ENABLED=true` on the successful preview deployment rather than only in project settings. Verify project and model budgets before sending inference. No staged inference was sent while the configured account limits were unverified.
