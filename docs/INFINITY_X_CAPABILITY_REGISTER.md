# Infinity X capability register

Statuses apply to the stated scope. Local synthetic verification and live release verification are recorded separately.

| Capability | Status | Evidence and open scope |
| --- | --- | --- |
| Public production availability | IMPLEMENTED AND VERIFIED | English and Afrikaans home and Studio routes returned 200. Production serves the baseline release. |
| Current release on Cloudflare preview | BLOCKED | Preview binding is isolated. Automatic preview deploys are disabled and the existing 330825a deployment URL returned 404. |
| Current release on production | BLOCKED | Release authorization and migrations remain pending. Production remains on main. |
| Repository migration sequence 001–026 | IMPLEMENTED AND VERIFIED | SQLite applied all 26, restored an 008 backup, replayed 009–026 and retained the fixture tenant. |
| D1 migration parity | BLOCKED | Both bindings matched the schema object names/types for 001–008. No recorded D1 migration ledger was observed. |
| Operator access and tenant isolation | IMPLEMENTED AND VERIFIED | Synthetic role and tenant tests for workspace, orchestration and vault. Credential lifecycle uses existing expiring bearer records. |
| Website specifications and approvals | IMPLEMENTED AND VERIFIED | Authenticated create/list/read, SHA-256 review, immutable events, fresh approval and concurrent conflict tests. SQLite-backed API evidence. |
| Private artifacts and provenance | IMPLEMENTED AND VERIFIED | Exact-version generation, idempotency, storage caps, preview/download responses and revocation tested locally. |
| Website and artifact editorial lifecycle | PARTIAL | Immutable generated specifications and unit-tested static HTML. Verified-fact management, editing, revision relationships, comparisons, reports and controlled removal remain open. |
| Industry-specific multipage factory | PARTIAL | Trusted single-page renderer and 20 bilingual demos. Full pages, galleries/assets in private artifacts, localized content sets, structured data, search/social metadata and delivery approvals remain open. |
| Static forms, commerce and bookings | NOT IMPLEMENTED | Private output contains no operational transactions or submissions. Public Factory can produce user-initiated email drafts. |
| Business discovery, lead verification, opportunity scoring | PARTIAL | Snapshot, operator evidence and deterministic score contracts tested with fixtures. Independent real corroboration and fresh regional coverage remain open. |
| Website diagnostics, accessibility, performance optimization, security review, quality assurance | PARTIAL | Approved-source passive measurement contracts exercised with fixtures. Production-ready per-artifact QA and live end-to-end evidence remain open. |
| Competitor research, website architecture, UI/UX design, frontend engineering, backend engineering, brand development, copywriting, SEO optimization | PARTIAL | Eight Groq draft roles with validated draft fields. Role-specific validated downstream content and live accepted outputs remain open. |
| Marketing content, sales proposals, customer support, project management, growth strategy | PARTIAL | Five Groq draft roles with operator review. Genuine accepted end-to-end provider evidence remains open. |
| Canonical dependency graph and authorization | IMPLEMENTED AND VERIFIED | 21-role fixture graph with ancestry, freshness, fencing, revocation and cancellation tests. |
| Upstream data transfer | PARTIAL | Eligible Groq tasks receive bounded numeric/boolean summaries from accepted ancestor proof jobs. Approved draft transfer and deterministic downstream role contracts remain open. |
| Groq limits and degraded operation | PARTIAL | Global and visitor quotas, JSON validation and bounded retries in code. Organization limits, model setup, usage telemetry and live current-release behavior remain open. |
| Scheduler and recovery | PARTIAL | Synthetic coverage includes claims, controls, reconciliation, recovery and dependency authorization. GitHub production schedule runs from main. Current-release scheduling and account throughput remain open. |
| Digital Doctor | PARTIAL | Passive audit and owned-source rules, existing edge/lab measurements. Per-artifact audit integration and live certification remain open. |
| Growth Engine | PARTIAL | Local scenarios and Groq drafts. Measured campaign experiments and verified projection input remain open. |
| Quote Engine | PARTIAL | Shared pricing and approval/version checks. Full commercial reporting and lifecycle integration remain open. |
| Industry Worlds | PARTIAL | 20 bilingual demo contracts. Reusable production-ready website systems remain open. |
| Client Portal | PARTIAL | Tenant-scoped workspace, approval and support. Artifact sharing, full project access and document flow remain open. |
| Automation Lab | PARTIAL | Specialized scheduler and bounded workflow controls. A general configurable trigger engine remains open. |
| Social Studio | PARTIAL | Drafts and internal marketing review. Campaign calendars and approved publishing integration remain open. |
| Business Launchpad | PARTIAL | Factory requirements and project draft support. Complete checklist, positioning and launch lifecycle remain open. |
| Opportunity Radar | PARTIAL | Regional snapshots, deduplication, verified evidence and qualification. Sustained authorized acquisition and independent live verification remain open. |
| Commercial lifecycle | PARTIAL | Synthetic quote approval, onboarding and milestone evidence. Actual receipts, renewals, profitability, complete operational lifecycle and meaningful conversion metrics remain open. |
| Command Centre | PARTIAL | Private summary, records, quota and orchestration controls, plus the vault selectors. Full dependency views, regions map, alerts and device certification remain open. |
| Financial transactions and outbound automation | NOT IMPLEMENTED | Disabled by mandate. |
| Repository-wide security certification | PARTIAL | Targeted review and tests recorded. Full independent review, deployment, retention and recovery acceptance remain open. |
| Suite runner and development CI | IMPLEMENTED AND VERIFIED | Discovers standalone Node suites and runs existing API, build and browser checks on the named branch. See evidence for exact runs. |
| Physical Android and field performance | BLOCKED | Browser emulation evidence only. A physical device and current-release field measurements were unavailable. |
| Live specialist and commercial certification | BLOCKED | Current release requires a reachable isolated environment with schema, provider credentials, and approved evidence. |

The approved prices are R2,500 setup and R250 monthly for Starter, R4,500 setup and R450 monthly for Business, and R7,500 setup and R750 monthly for Infinity. See [the pricing implementation](../site/pricing.mjs). Existing inventories include the [feature register](feature-register.json), [module certification](module-certification.json) and [operations runbook](operations.md).

## Interface and automation inventory

| Surface | Repository scope |
| --- | --- |
| Acquisition and diagnostics | `audit`, `discover`, `leads`, `corroboration`, `research`, `prospects`, `conversions` |
| Commercial and private workspace | `commercial`, `delivery`, `marketing`, `projects`, `workspace` |
| Workforce and operations | `features`, `prime`, `prime-health`, `specialists`, `orchestration`, `infinity`, `maintenance`, `website-vault` |
| Public interface | Home, Studio, Factory, Modules, Demos and Regions, in English and Afrikaans |
| Private interface | Command workspace, delivery, commercial, specialists, Infinity and the new vault panel |
| Scheduled operations | Production checks and narrow maintenance, plus controlled mobile Lighthouse. Provider smoke is manual. Pages CI is branch-triggered. |
| Source architecture | Static site source under `site/`, Pages routes under `functions/api/`, services and guards under `functions/lib/`, D1 SQL under `migrations/`, standalone cases under `tests/`. |

The interface inventory covers tracked entry points. Runtime claims for individual modules are limited to the evidence above.
