# Infinity X deployment and rollback

## Verified environment

| Environment | Result |
| --- | --- |
| GitHub development | `infinity-x-autonomous-v2` |
| Cloudflare production | `main`, commit `667810b13139acf7795ed314bff4181a0152fff5` |
| Existing Cloudflare preview | Commit `330825a`, previous deployment idle, HTTP 404 when checked |
| D1 | Separate preview and production bindings. Both match the migration 001–008 schema catalog. No migration ledger was visible. |
| Infrastructure changes | No deployments, migrations, plan changes or production writes were made. |

[Production](https://prime8pixels.pages.dev/) · [Production deployment](https://65819742.prime8pixels.pages.dev/) · [Existing preview](https://7ade7ada.prime8pixels.pages.dev/)

## Migration order and release

1. Record the current deployment ID, database binding target, schema and an approved Time Travel bookmark for the target environment. Confirm the preview route is reachable with restricted access and that preview credentials are separate.
2. Reconcile 001–008 against the actual schema and data constraints before creating any migration ledger. The observed catalog match confirms object names and types only. Record an explicit baseline. Apply 009 through 026 once, in ascending filename order, to the isolated target. Use a separate backup and review step for a production application.
3. Run the SQLite backup/replay test locally. Test the Cloudflare restore procedure against an isolated database using synthetic records. Read back the post-upgrade D1 schema and verify the vault review, provenance and storage triggers from 026.
4. Deploy the branch to the approved preview. Run the test matrix in the evidence report, including the actual Pages Functions and D1 routes, Groq role outputs, approval gates and physical Android. Keep features behind their existing environment flags.
5. After explicit production release authorization, schedule the approved schema changes and release. Verify public routes, unauthorized API behavior, preview and production separation, controlled operator workflows, scheduler bounds and provider errors. Document the deployed SHA and URLs.

[Git integration and preview controls](https://developers.cloudflare.com/pages/configuration/git-integration/) · [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)

## Rollback

Return traffic to the previous successful Pages deployment if the application release is unhealthy. Existing migrations are forward-only in this repository. Before removing schema or restoring a production bookmark, seek explicit authorization and account for data written after the bookmark. Stop release traffic and scheduled writes before an authorized destructive database rollback. Validate public routes, access gates and expected records after the rollback.

## Free-tier capacity

Published limits include 500 Pages builds per month, a 500 MB maximum per D1 Free database, 5 GB aggregate D1 storage, 5 million rows read and 100,000 rows written daily, and 50 D1 subrequests per Workers Free invocation. The vault cap is 500 specifications and 500 artifacts per tenant, with each payload limited to 65,536 bytes. Indexes, other tables and database page overhead also consume capacity. [Cloudflare Pages limits](https://developers.cloudflare.com/pages/platform/limits/) · [Cloudflare D1 limits](https://developers.cloudflare.com/d1/platform/limits/) · [Cloudflare D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/)

Read exact model and organization limits from Groq and use the lower of published/account quotas and app budgets. The configured account allowance was unavailable. At one scheduled execution per day, a 21-task run requires at least 21 execution days. At the expanded 12 per day it requires at least two, before sequential dependencies, approvals, provider limits, failures and tenant fairness. The normal five PRIME calls per specialist tenant per day can itself bind the 13 Groq roles to at least three quota days. These calculations are upper bounds on capacity and lower bounds on fulfillment time. [Groq rate limits](https://console.groq.com/docs/rate-limits)
