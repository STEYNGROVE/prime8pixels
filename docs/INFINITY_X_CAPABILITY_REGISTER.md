# Infinity X capability register

Statuses apply to the stated scope. Local synthetic verification and live release verification are recorded separately.

| Capability | Status | Evidence and open scope |
| --- | --- | --- |
| Public production availability | IMPLEMENTED AND VERIFIED | English and Afrikaans home and Studio routes returned 200. Production serves the baseline release. |
| Current release on Cloudflare preview | IMPLEMENTED AND VERIFIED | Manual retry deployed the candidate with a separate migrated `STUDIO_DB`. Private routes enforced application auth. Access protection now verified by unauthenticated redirects. An authorized automation session and matching preview Groq configuration remain open. |
| Current release on production | BLOCKED | Release authorization and migrations remain pending. Production remains on main. |
| Repository migration sequence 001–030 | IMPLEMENTED AND VERIFIED | SQLite applied all 30 and restored a backup. Isolated Cloudflare D1 exposed and verified the fix for migration 015, applied 001–026, and replayed 009–026 after a Time Travel restore. Isolated staging also accepted 027–030. |
| D1 migration and control parity | PARTIAL | Disposable D1 passed schema, constraint, concurrency and Time Travel checks. Pages Functions verified the vault and delivery routes on D1. The production binding remains on 001–008. The authenticated renewal maintenance handler and held D1 restore/replay were verified. Full live specialist scheduling remains open. |
| Operator access and tenant isolation | IMPLEMENTED AND VERIFIED | Synthetic role and tenant tests for workspace, orchestration and vault. Credential lifecycle uses existing expiring bearer records. |
| Website specifications and approvals | IMPLEMENTED AND VERIFIED | Authenticated create/list/read, SHA-256 review, immutable events, fresh approval and concurrent conflict tests. SQLite-backed API evidence. |
| Private artifacts and provenance | IMPLEMENTED AND VERIFIED | Exact-version generation, idempotency, storage caps, preview/download responses and revocation tested locally. |
| Website and artifact editorial lifecycle | PARTIAL | Immutable generated specifications and unit-tested static HTML. Authenticated bilingual fact editor, evidence, exact-digest fact approval, revised specifications and package comparison. Archival and flag-gated artifact deletion verified locally. Fact correction and managed-copy erasure passed on staging. Provider history expires on its own schedule; independent copies require their own process. |
| Industry-specific multipage factory | IMPLEMENTED AND VERIFIED | Live staging generated 14 localized pages and assets, private page previews, catalogue and gallery, metadata, structured data, sitemap, robots.txt, and a verified ZIP. Independent client content and field QA remain operational acceptance work. |
| Static forms, commerce and bookings | NOT IMPLEMENTED | Private output contains no operational transactions or submissions. Public Factory can produce user-initiated email drafts. |
| Business discovery, lead verification, opportunity scoring | PARTIAL | Three live staging roles validated a synthetic snapshot, operator evidence and deterministic score. Operators can review external corroboration and link accepted evidence from a separate host. Real regional coverage and independently sourced customer evidence remain open. |
| Website diagnostics, accessibility, performance optimization, security review, quality assurance | PARTIAL | Five live staging deterministic measurement roles measured an owned page and yielded valid review records. Deeper per-artifact browser QA and live canonical acceptance remain open. |
| Competitor research, website architecture, UI/UX design, frontend engineering, backend engineering, brand development, copywriting, SEO optimization | PARTIAL | Eight Groq draft roles with validated draft fields. Role-specific validated downstream content and live accepted outputs remain open. |
| Marketing content, sales proposals, customer support, project management, growth strategy | PARTIAL | Five Groq draft roles with operator review. Genuine accepted end-to-end provider evidence remains open. |
| Canonical dependency graph and authorization | IMPLEMENTED AND VERIFIED | 21-role fixture graph with ancestry, freshness, fencing, revocation and cancellation tests. |
| Upstream data transfer | PARTIAL | Eligible Groq tasks receive bounded numeric/boolean summaries from accepted ancestor proof jobs. Opted-in approved profile summaries add industry and item counts. Full role-specific approved draft transfer remains open. |
| Groq limits and degraded operation | PARTIAL | Global and visitor quotas, JSON validation and bounded retries in code. One baseline production PRIME call passed and reported 613 tokens. Preview model setup, organization limits, usage telemetry and live current-release behavior remain open. |
| Scheduler and recovery | PARTIAL | Synthetic coverage includes claims, controls, reconciliation, recovery and dependency authorization. Cloudflare D1 REST verified one lease winner, expired-lease takeover and stale-owner denial. Current-release Pages scheduling, retry/recovery execution and account throughput remain open. |
| Digital Doctor | PARTIAL | Passive audit and owned-source rules, existing edge/lab measurements. Static artifact checks are implemented. Real browser measurements, deeper accessibility checks and live certification remain open. |
| Growth Engine | PARTIAL | Local scenarios and Groq drafts. Measured campaign experiments and verified projection input remain open. |
| Quote Engine | PARTIAL | Shared pricing and approval/version checks. Full commercial reporting and lifecycle integration remain open. |
| Industry Worlds | PARTIAL | 20 bilingual demo contracts. Reusable production-ready website systems remain open. |
| Client Portal | PARTIAL | Tenant-scoped workspace, approval and support. Artifact sharing, full project access and document flow remain open. |
| Automation Lab | PARTIAL | Specialized scheduler and bounded workflow controls. A general configurable trigger engine remains open. |
| Social Studio | PARTIAL | Drafts and internal marketing review. Campaign calendars and approved publishing integration remain open. |
| Business Launchpad | PARTIAL | Factory requirements and project draft support. Complete checklist, positioning and launch lifecycle remain open. |
| Opportunity Radar | PARTIAL | Regional snapshots, deduplication, verified evidence and qualification. Sustained authorized acquisition and independent live verification remain open. |
| Commercial lifecycle | PARTIAL | Live candidate with synthetic records verified quote pricing, customer-only approval, onboarding and delivery preparation. Linked package review, approved-fact quote evidence, project creation and inactive service drafts are implemented. Automatic internal renewal preparation, lifecycle and projected values are verified. External integrations, actual receipts, and profitability and conversion reporting remain separate. |
| Command Centre | PARTIAL | Private summary, records, quota and orchestration controls, plus the vault selectors. Business facts, corroboration, package controls, pipeline and service-review queue, evidence/job selectors, renewals, and privacy requests are integrated. Full dependency visualization, regions map, alerts and device certification remain open. |
| Internal service renewal automation | IMPLEMENTED AND VERIFIED | Monthly anchored dates, active/suspended/cancelled, overdue and completed periods, duplicate-safe maintenance, internal quote approval and projected values. Verified against actual preview Pages and D1. |
| Business fact privacy and backup replay | IMPLEMENTED AND VERIFIED | Correction, scoped impact, audited erasure, history expiry estimates and digest-pinned replay. Actual isolated D1 Time Travel drill passed. Provider-side item deletion and external copies remain outside application control. |
| Financial transactions and outbound automation | NOT IMPLEMENTED | Disabled by mandate. |
| Repository-wide security certification | PARTIAL | Targeted review and tests recorded. Full independent review, deployment, retention and recovery acceptance remain open. |
| Suite runner and development CI | IMPLEMENTED AND VERIFIED | Discovers standalone Node suites and runs existing API, build and browser checks on the named branch. See evidence for exact runs. |
| Physical Android and field performance | BLOCKED | Browser emulation evidence only. A physical device and current-release field measurements were unavailable. |
| Live specialist and commercial certification | BLOCKED | Live staging vault and quote-to-delivery checks passed with synthetic trial data. The 21-task staging run and first reviewer checkpoint exist. Full certification needs a verified preview Groq configuration, Access-authorized automation and reviewed inputs. |

The approved prices are R2,500 setup and R250 monthly for Starter, R4,500 setup and R450 monthly for Business, and R7,500 setup and R750 monthly for Infinity. See [the pricing implementation](../site/pricing.mjs). Existing inventories include the [feature register](feature-register.json), [module certification](module-certification.json) and [operations runbook](operations.md).

## Interface and automation inventory

| Surface | Repository scope |
| --- | --- |
| Acquisition and diagnostics | `audit`, `discover`, `leads`, `corroboration`, `research`, `prospects`, `conversions` |
| Commercial and private workspace | `commercial`, `delivery`, `marketing`, `projects`, `workspace` |
| Workforce and operations | `features`, `prime`, `prime-health`, `specialists`, `orchestration`, `infinity`, `maintenance`, `website-vault`, `service-renewals`, `privacy` |
| Public interface | Home, Studio, Factory, Modules, Demos and Regions, in English and Afrikaans |
| Private interface | Command workspace, delivery, commercial, specialists, Infinity and the new vault panel |
| Scheduled operations | Production checks and narrow maintenance, plus controlled mobile Lighthouse. Provider smoke is manual. Pages CI is branch-triggered. |
| Source architecture | Static site source under `site/`, Pages routes under `functions/api/`, services and guards under `functions/lib/`, D1 SQL under `migrations/`, standalone cases under `tests/`. |

The interface inventory covers tracked entry points. Runtime claims for individual modules are limited to the evidence above.
