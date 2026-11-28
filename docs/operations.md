# Infinity X operations

## Discovery

The public search is limited to selected Bethlehem categories, 5 requests per visitor and 50 overall per UTC day. Configure the order of the two approved public Overpass endpoints with `DISCOVERY_PROVIDERS`. The supported identifiers are `overpass-de` and `private-coffee`. An empty value disables live calls while retaining regional snapshots. Do not use a new endpoint without confirming its operating terms and geographic coverage.

Each provider has a global D1 lease, a deadline, exponential backoff with jitter, and persisted status. Authorization or policy failures open the circuit for a day. A validated non-empty result is reused for an hour. The last known result can serve for up to seven days and a regional snapshot for 30 days. An empty regional snapshot means no matching records in that extract. It does not mean there are no businesses in Bethlehem.

Use `python3 scripts/import-osm.py EXTRACT --source HTTPS_URL --as-of UTC_TIMESTAMP` for regional OpenStreetMap XML or a Geofabrik PBF with Osmium available. Use the acquisition time as the date. Import each returned category as `(category, 'regional', verifiedAt, serialized result)` into `discovery_snapshots`, with an upsert on `(category,kind)`. Review provenance, ODbL attribution, coverage and counts before replacing a snapshot. Do not upload the contributor metadata from the original file. CSV import in the studio is local. Only a reviewed row may be saved to an authenticated tenant.

[OpenStreetMap attribution and ODbL](https://www.openstreetmap.org/copyright) · [Geofabrik South Africa](https://download.geofabrik.de/africa/south-africa/index.html)

## Evidence and approvals

The studio suggests reviews from successful, complete, approved-host HTML audits. Mobile, SEO, booking, catalogue, enquiry, form and declared modification-date indicators apply only to the inspected page. The presence of a form does not establish the underlying workflow. A missing directory tag is weak evidence and does not establish whether a website exists. Use independently verified observations for content age, bookings, catalogues, enquiries and process automation. Save the source, verification date and confidence with the opportunity. Packages and additions are calculated in the existing quote engine. The draft, report and proposal are review artefacts.

## Marketing privacy

The public privacy form uses the single-use code issued after verified consent is recorded. Without a code, contact prime8pixels through its existing privacy contact. Telephone numbers, message bodies and email addresses are not stored in the marketing evidence tables. The system stores a tenant- and purpose-bound fingerprint, a hash of the recovery code and an opaque proof reference. Keep the underlying permission evidence in the approved records system.

An operator can use Marketing privacy for operators in the studio, or POST JSON to `/api/marketing` with an operator bearer token and the site Origin. Use `action=consent`, `email`, `verified=true`, an opaque `reference` and `notice=2026-11-marketing-email-verified-v1` only after verifying affirmative permission. Provide the returned code through the authorised private workflow. Use `approve` with a draft reference to record approval after verifying consent. Use `operator-withdraw` or `operator-delete` after independently verifying the request. An authenticated GET returns the tenant's latest audit events. Approval never triggers delivery. Keep `CRM_ENABLED` disabled for the old self-enrolment path.

Consent expires after 90 days. Audit events expire after 365 days. The daily authenticated maintenance job removes expired records and preserves suppression fingerprints to prevent recontact. The suppression key is durable. Plan key rotation against existing suppression records before changing it. Any future delivery integration requires a separate review of verified consent, suppression, withdrawal, retention and provider terms.

[Information Regulator direct marketing guidance](https://inforegulator.org.za/guidance-notes/)

## Monitoring and recovery

The GitHub operations workflow checks the four production routes, security headers, unauthenticated CRM behaviour and feature flags, then runs the bounded retention endpoint. It uses a dedicated encrypted secret that can only invoke cleanup. Review failed runs in GitHub Actions. Overpass self-recovers after cooldown and falls back to verified snapshots. If an application release is unhealthy, restore the previous successful deployment in Cloudflare Pages and confirm the canonical pages over HTTPS.

PRIME scopes for strategy, copy, concepts and proposals remain gated by the Groq credential and model. PRIME has no tools that can send messages, change CRM state, change infrastructure or approve records. Enable only after testing the selected model and verifying the intended service tier.

## Production launch

The official business inbox is prim8pixels777@gmail.com. Contact and support links open a visitor-initiated email draft. The application has no mail credentials or sending integration. Verify ownership in a connected session for that exact account and verify authorized delivery before enabling a provider.

The private workspace at `/command` requires an expiring bearer code. Tenant operators manage records and may share only designated record types with their own customers. Store codes in approved private channels, use separate customer tenants, and rotate or revoke credentials in D1. Customer data stays out of the service-worker cache. Exported workspace records become the operator's responsibility.

D1 preview and production bindings use separate databases and keys. Before a schema change, retrieve a production D1 Time Travel bookmark and check the recovery window. Test restore with synthetic data in an isolated database. A production restore overwrites live state and requires explicit approval. A Pages rollback and D1 rollback are separate actions. Keep independent backups encrypted in an approved location if longer retention is required.

The website factory exports standalone static HTML. Scripts from visitor inputs are escaped and the preview runs with scripts and forms blocked. Published contact forms use the business address supplied by the visitor to open an email draft. Review text, publishing consent and asset rights before committing a customer site to an approved repository and linking its own Cloudflare Pages project. The agency's Pages project is reserved for prime8pixels.

The controlled Lighthouse workflow measures the owned studio and factory, logs mobile lab scores, and runs on a weekly schedule. The daily production workflow monitors availability, headers and maintenance. Lab timing is a measurement under the runner's conditions.

[Cloudflare D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)

## Customer delivery workflow

Start with an approved public source. An operator records dated evidence, qualifies the opportunity, reviews the editable design, and prepares the quote. A customer credential for the same tenant must accept that exact quote version. The operator then records onboarding and prepares delivery. Preparation creates a linked milestone and records the evidence. The workflow grants no publishing or outbound messaging permission.

The score weights evidence type, days since verification and the operator's service-fit assessment. It is an internal prioritization heuristic. Quote amounts come from the shared pricing module. Use client-specific tenants and never put multiple unrelated customers in a tenant. The customer role sees shared workflow state and pricing, while the operator receives the evidence timeline.

Daily maintenance marks up to 25 overdue reviews and attempts at most one scheduled Overpass refresh category per UTC day, rotating among the currently configured categories. It sends no follow-up message. Provider failures leave available verified snapshots in use within their freshness window.

PRIME returns provider drafts with a locally validated data shape. It has no ability to approve, publish, transfer money, write CRM records, browse targets or send messages. Its Factory integration sends the entered business name, industry and public description only after opt-in. Use the deterministic calculator for authoritative prices.

## Module directory and specialist queue

Open `/modules` or `/af/modules` for the public directories. Each module links to its tool and to the protected Command Centre specialist queue. A queued job can reference a delivery workflow in the same tenant. Proof-only tasks read a bounded source snapshot, recorded evidence or a passive audit of an approved origin. Groq tasks use explicitly approved public notes and produce reviewable drafts. The operator's acceptance marks the artifact for internal use and cannot send, publish or authorize payment.

Operators can run one task at a time. Maintenance claims at most one scheduled job per UTC day and recovers expired leases without repeating an in-flight task. Queued, running and terminal states are logged. The existing Groq request budget also applies to model-backed tasks. A failed provider job is visible and can be reviewed before a new request is queued. Review queue status in `/command#specialists`.

Customer support requests use the tenant's protected workspace and a separate daily quota. Customers can create a support request within their own tenant and cannot choose a billing amount, modify an existing record, or write into another tenant.

## Commercial activation

Open `/command#commercial` with an operator code. The dashboard lists current directory candidates separately from verified opportunities, reviewed demonstrations, pending quotes, customer approvals, onboarded work, follow-ups and recorded monthly subscriptions. Source copies retain their capture date and OpenStreetMap attribution. Bethlehem is imported first, then the bounded Clarens and Fouriesburg snapshots. Small extracts provide partial coverage. The pipeline does not infer that a business lacks a website from a missing directory tag.

Verify the listing and enter dated evidence to open linked delivery. Request a measurement only for an authorized website. PageSpeed failures are stored as unavailable measurements. Open the personalized Factory preview in the same tab so the business name stays out of the URL. Qualify the opportunity, review the exported design, calculate the quote and use the existing customer approval flow. A deterministic outreach draft is offered only after the design has been reviewed. Acceptance applies to the exact draft for internal use. It sends no message. The daily job imports up to 12 unique directory rows and generates up to 10 internal follow-ups for qualified, linked work. Existing source and task IDs prevent duplicates.

`/demos` and `/af/demos` provide 20 generic, editable sample websites. They represent no actual client or available inventory. The factory can personalize a sample privately. Availability, facts, assets and publication permission must be checked before preparing an actual delivery.

For live specialist certification, use only a disposable synthetic tenant with an expiring operator credential. The `SPECIALIST_CERT_TENANT` and `SPECIALIST_CERT_UNTIL` settings permit a short, explicit QA window for that tenant only. The global model cap remains in force. Certification calls are paced, limited to synthetic content and stopped on provider quota exhaustion. Remove the fixture and expire the settings after verification. The daily worker does not claim certification jobs.
