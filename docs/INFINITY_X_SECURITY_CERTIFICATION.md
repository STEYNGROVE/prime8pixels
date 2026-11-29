# Infinity X security certification

**Disposition** — Targeted local and isolated Cloudflare D1 verification. Platform-wide security and POPIA certification remain open.

## Controls exercised

- Private API requests require an unexpired operator bearer token. Tenant scope comes from the credential record. Tests cover customer refusal, cross-tenant lookup, origin validation, exact-hash conflicts and replay.
- The API verifies stored SHA-256 values before returning full content. D1 triggers provide atomic review history, approved artifact provenance, a freshness check at approval and artifact insertion, and bounds on newly stored records. Generation accepts a specification identifier and digest.
- Operator attribution is a domain-separated credential pseudonym. This permits correlation within that credential's lifetime; an identity mapping across credential rotation is outside the implementation.
- Vault responses use no-store. HTML is returned with a restrictive CSP, and the Command Centre preview uses an iframe sandbox. The command session keeps its token in memory and clears the displayed vault on sign-out. A file already downloaded remains in the recipient's custody.
- Groq receives deterministic numeric/boolean proof summaries from approved ancestor jobs in the same tenant and run. No raw proof records, address fields, source URLs or model draft text are copied into that additional context. Existing approved operator notes retain their existing consent gate.
- Existing diagnostic tests cover allowlisted origins and redirect validation. The security specialist is restricted to passive HTTP header observations on approved sources.
- Local backup and restored database integrity passed. Isolated Cloudflare D1 passed Time Travel rollback to migration 008, migration replay, scheduler lock fencing, concurrent authorization, expiry, audit immutability and revocation. Pages-backed vault and commercial authorization checks passed on the candidate. Account-wide permissions and production monitoring for this release remain unverified.

- Three temporary staging credentials were expired and returned 401 when retried. The candidate uses application-level authentication for private routes. Cloudflare Access for the entire preview remains an owner-controlled release gate.
- Artifact comparisons require both versions to be visible in the same tenant and workflow and share the preview approval and revocation gates.
- The emergency controls are environment-scoped. The orchestration pause stops scheduled progression. Turning off Infinity closes the vault API, and turning off specialist scheduling and PRIME closes their scheduled and inference paths. Confirm these toggles in a running preview before release.

## Remaining controls

Review artifact and event retention before putting identifiable data into the vault. Immutable events are for accountability and the existing artifact delete guard prevents ad hoc deletion. A governed, audited deletion mechanism with approved retention windows, tombstones that carry minimal identifiers, and handling of backups is still required. Confirm permissions, logging, access reviews, revocation procedures, supply-chain monitoring, and end-to-end backup recovery in the release environment. The full repository has not had independent security certification.

Public listing availability alone is insufficient to establish a lawful basis for every downstream purpose. Document purpose, provenance, minimization, correction and retention before live use. Verify the conditions under POPIA section 69 before any separately authorized electronic direct marketing, including consent or the applicable existing-customer exception and a practical objection channel. Keep public evidence and private operator or customer records out of public previews and exports. [Information Regulator guidance](https://inforegulator.org.za/guidance-notes/) · [POPIA regulations amendment](https://inforegulator.org.za/wp-content/uploads/2025/04/POPIA-2021-Regulations-FINAL-21-Jan-2025.pdf)
