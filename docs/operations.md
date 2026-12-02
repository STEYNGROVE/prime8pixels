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

The standing commercial policy is stored in D1 as the singleton `commercial_owner_policy` row and seeded by migration 033. `commercial_policy_audit` is append-only. It records the owner policy, cost reviews and eligibility decisions without storing recipient names or contact details. The policy authorizes lawful, targeted outreach globally when the recipient, lawful basis, consent, permitted channel and suppression status are verified. Eligibility recording is not message delivery; the current commercial endpoint has no outbound sender. Publication and payments remain separately controlled.

Customer-specific offer documents and message drafts are held in the owner-protected `commercial_private_offers` D1 table (migration 034), not in the public source repository. The `/api/commercial-offer/*` route requires the Access-verified owner session, disables caching and refuses expired offers. Its approval form records a private review only; it does not send email.

Before a quote can be shown for customer acceptance, enter labour hours, eligible-provider fee basis points, hosting, compute, overhead and contingency in the delivery worksheet. Labour is calculated at R150/hour and an internal 15% conservative tax provision is applied while VAT status is unknown. This is not a VAT registration claim and must not be used to issue a VAT invoice. The API records a quote only when estimated net margin meets 30%; an incomplete or loss-making worksheet is rejected. Actual delivery costs and cleared settlement still require separate reconciliation and independent verification. Provider availability, fees, VAT status, hosting eligibility and the $1 unrestricted reserve must be verified from their authoritative sources before committing a funded transaction.

Open `/command#commercial` with an operator code. The dashboard lists current directory candidates separately from verified opportunities, reviewed demonstrations, pending quotes, customer approvals, onboarded work, follow-ups and recorded monthly subscriptions. Source copies retain their capture date and OpenStreetMap attribution. Bethlehem is imported first, then the bounded Clarens and Fouriesburg snapshots. Small extracts provide partial coverage. The pipeline does not infer that a business lacks a website from a missing directory tag.

Verify the listing and enter dated evidence to open linked delivery. Request a measurement only for an authorized website. PageSpeed failures are stored as unavailable measurements. Open the personalized Factory preview in the same tab so the business name stays out of the URL. Qualify the opportunity, review the exported design, calculate the quote and use the existing customer approval flow. A deterministic outreach draft is offered only after the design has been reviewed. Acceptance applies to the exact draft for internal use. It sends no message. The daily job imports up to 12 unique directory rows and generates up to 10 internal follow-ups for qualified, linked work. Existing source and task IDs prevent duplicates.

`/demos` and `/af/demos` provide 20 generic, editable sample websites. They represent no actual client or available inventory. The factory can personalize a sample privately. Availability, facts, assets and publication permission must be checked before preparing an actual delivery.

For live specialist certification, use only a disposable synthetic tenant with an expiring operator credential. The `SPECIALIST_CERT_TENANT` and `SPECIALIST_CERT_UNTIL` settings permit a short, explicit QA window for that tenant only. The global model cap remains in force. Certification calls are paced, limited to synthetic content and stopped on provider quota exhaustion. Remove the fixture and expire the settings after verification. The daily worker does not claim certification jobs.

## Owner sign-in

The owner signs in through Cloudflare Access, then enters a four-digit PIN or uses an enrolled passkey. The PIN has no scheduled expiry. The app stores a random salt and a PBKDF2-SHA256 verifier of the PIN mixed with a separate server secret. Five wrong PINs lock PIN entry for 15 minutes across browsers. The browser session lasts 30 days and requires a valid Access assertion on every protected request. Access continues to apply its own session policy. Customer codes continue to select the customer's own account.

### Prepare the release

1. Apply [migration 031](../migrations/031-owner-auth.sql) to the isolated test D1 database first. Configure the Pages test environment with `OWNER_AUTH_ENABLED=true`, the exact protected hostname in `OWNER_ACCESS_HOST`, the Access application audience in `OWNER_ACCESS_AUD`, the team hostname in `OWNER_ACCESS_TEAM`, and the designated owner's email and signed Access subject in `OWNER_ACCESS_EMAIL` and `OWNER_ACCESS_SUB`. Get the subject from the owner's verified Access application identity. Store `OWNER_PIN_PEPPER` in Pages as an encrypted secret generated from 32 random bytes, encoded as lowercase hex. Use separate secrets and databases for preview and production.
2. Confirm the Access application covers the owner API routes on the configured hostname and forwards the signed application assertion. Keep the owner-only Access allow policy and existing deny policies in place. A public customer route can still use its normal app-level bearer code where the existing edge policies permit the request. At the time of review the canonical site's existing owner-only QA policy covers all `/api/*`; the app change does not alter that policy or open a customer edge route. [Cloudflare Access JWT validation](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/)
3. Run `npm ci`, `sh scripts/build-cloudflare.sh` and the API and browser checks in the Pages workflow. On the owner's phone, use the isolated Access-protected release to exercise private PIN setup, the numeric keypad, incorrect PIN lockout, PIN sign-in, passkey creation and sign-in if supported, browser reopening, logout, and PIN recovery. Use a test PIN chosen by the owner. Keep access to live records and live credentials out of this test.
4. Once the phone check passes, apply migration 031 to production D1, set the production values and encrypted secret, and deploy to the authorized production target. Confirm the owner can pass Access, set their production PIN privately, sign in, see their workspace, and sign back in after closing the browser. Check the Access challenge in a clean browser, verify customer credentials cannot get owner data, and check that approval and financial safeguards still apply. Avoid recording a screen or network capture during PIN or recovery entry.

### First production enrollment

With the owner-only Access policy verified and the new deployment active, a Cloudflare administrator can open initial enrollment for two hours without sending a separate recovery code.

```sql
UPDATE owner_auth SET enrollment_expires=unixepoch()+7200
WHERE id=1 AND pin_hash IS NULL;
```

Open [production owner enrollment](https://prime8pixels.pages.dev/api/owner-auth?continue=command) on the owner's handset and complete Cloudflare Access. Under **Set up or reset PIN**, enter the new PIN twice and save. Sign in with the PIN, open **Daily commercial dashboard**, and use **Add a passkey** if supported. The enrollment window closes when the PIN is saved. Future resets require a recovery code.

### Recover the PIN

The Cloudflare administrator verifies the owner through an established private channel. Generate a one-time random 32-byte code and store only its SHA-256 digest in D1 with a 15-minute lifetime. The following example displays the recovery code in the administrator's local terminal and passes only its digest to Wrangler. Use a private terminal with recording off. Replace the database name with the verified D1 target.

```sh
owner_db='<verified-database-name>'
owner_code=$(openssl rand -hex 32)
owner_digest=$(printf '%s' "$owner_code" | openssl dgst -sha256 -r | cut -d ' ' -f 1)
npx wrangler d1 execute "$owner_db" --remote --command \
  "UPDATE owner_auth SET recovery_hash='$owner_digest', recovery_expires=unixepoch()+900 WHERE id=1"
printf '%s\n' "$owner_code"
unset owner_code owner_digest
```

Deliver the code directly to the verified owner through an approved private channel. On the protected workspace, the owner selects **Set up or reset PIN**, enters the code, and privately chooses and confirms their new PIN. The PIN is submitted in the HTTPS request body. Never record request bodies on the owner-auth route or ask the owner to disclose their PIN. The grant is consumed atomically. A reset removes previous owner sessions and passkeys, so enroll a new passkey after signing in with the new PIN. If Access identity is lost, restore the owner's Access identity before issuing a recovery code.

### Retire the legacy operator codes

Migration 032 completes retirement after the first successful production commercial dashboard read from an Access-verified owner session with an active PIN-authenticated session. The trigger deletes legacy operator credential rows in the same statement. For a controlled manual retirement after successful verification, use the following SQL against the verified production D1 database.

```sql
UPDATE owner_auth SET legacy_retired=1
WHERE id=1 AND pin_hash IS NOT NULL AND commercial_verified_at IS NOT NULL;
SELECT legacy_retired FROM owner_auth WHERE id=1;
SELECT COUNT(*) AS legacy_operator_count FROM credentials WHERE role='operator';
```

Expect `legacy_retired=1` and `legacy_operator_count=0`. Verify the new owner session and a customer code still work through their intended routes and a previously valid operator code is rejected. If an application rollback is needed after retirement, recover access with the owner-auth release and the recovery procedure. Preserve the retirement state and avoid restoring a backup that contains retired credentials.
