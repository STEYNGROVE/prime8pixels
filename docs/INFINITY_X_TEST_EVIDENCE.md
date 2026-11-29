# Infinity X test evidence

## Live certification readiness

Engineering revision `476a9d1953f2bc7ee2e9a0e282db278c41884da6`.

- GitHub CI passed 55 entry points, with zero failures or CI skips. The local standalone suite passed 50, including the added certification-window, evidence and review gates.
- Four HTTP checks passed. The preview Command Centre and PRIME routes returned the expected Access redirects, while the public production English and Afrikaans routes returned 200.
- Two remote D1 checks passed. The application catalog matched all 159 SQLite objects (name and type), and no foreign-key violations were returned. This yields 61 checks for the current revision and readiness exercise, excluding repeated local runs.
- The synthetic run holds 21 pending tasks and one evidence review. Live outputs from this run are zero. Groq runtime, live canonical progression, new package/commercial acceptance and the physical Android run were not exercised under the new Access policy. Earlier staging and production evidence remains below.

[Certification preview](https://be44e2f0.prime8pixels.pages.dev/) · [Engineering CI](https://github.com/STEYNGROVE/prime8pixels/actions/runs/46229552564)

## Renewal and privacy candidate

Engineering revision `e963be91689e8079f971d8e99e796913a4514272`.

| Current verification | Result |
| --- | --- |
| GitHub CI | 55 passed, 0 failed, 0 skipped by entry point. Includes 50 standalone suites, API regression, Pages build, two Chromium scripts and transfer budget. |
| Live preview renewal and privacy flow | 36 HTTP checks passed. Includes authenticated maintenance, concurrent preparation, review, completion, suspension, resumption, cancellation, exact fact approval, archival, scrub and ledger download. |
| Live restore hold and replay | 8 HTTP checks passed after a real synthetic-only D1 Time Travel restore. Validated wrong-digest and cross-tenant rejection, verified re-erasure and checked the hold stayed active. |
| Credential cleanup | 3 expired staging credentials returned 401 after reopening the preview. |
| Total | 102 passed, zero final failures and zero CI skips. Migration statements and repeated runs are counted separately. |
| Migrations | All 30 applied in the SQLite backup/replay suite. Isolated D1 applied 029 and 030 after a pre-change bookmark. |
| First attempt | The mutation test fixture failed after the artifact integrity trigger was split. The fixture now bypasses both relevant guards only for its intentional corruption. |
| Specialist and device evidence | Canonical orchestration fixture suites passed. Previous staging executed eight deterministic roles and production PRIME returned 613 tokens. Preview Groq, complete live canonical progression, physical Android and production release remain unverified. |

[Candidate CI](https://github.com/STEYNGROVE/prime8pixels/actions/runs/46226536596) · [Reopened preview](https://2a2dabf4.prime8pixels.pages.dev/)

## Previous website factory candidate

Current engineering revision `38f973b76d78be2272e14febd9a04e1dad785d82` on `infinity-x-autonomous-v2`.

| Current verification | Result |
| --- | --- |
| GitHub CI, counting suite entry points | 54 passed, 0 failed, 0 skipped. Includes all 49 standalone tests, API regression, Pages build, two Chromium scripts and asset transfer budget. |
| SQLite backup and replay | All 28 migrations. Includes archived artifact deletion after the configured waiting period using a controlled test clock. |
| Isolated Cloudflare D1 | Migrations 027 and 028 applied successfully after a pre-change Time Travel bookmark. Migrations 001–026 and remote restore were verified in the preceding certification. |
| Current Cloudflare Pages and D1 | 34 HTTP checks passed with synthetic data. |
| Temporary credentials | All three expired credentials returned HTTP 401. |
| Current total | 91 passing suite entry points and HTTP checks, with zero final failures. Local repeats, migration counts and earlier certification are listed separately. |
| Deferred | Physical Android, full live Groq orchestration, production release and field measurements. |

The live preview verified exact-digest business fact and specification approvals, denial before approval, customer and foreign-tenant denial, idempotent package creation, seven package quality checks, fourteen localized pages, WhatsApp link rendering, archive and revocation, and gated deletion. Python opened the downloaded ZIP and checked CRC integrity. The ZIP SHA-256 matched the artifact record. The candidate also linked the artifact to design review, attached the approved fact digest to the Business quote, verified customer-only approval and created a project and inactive subscription draft. Chromium exercised the fact editor, localized interactive FAQ preview, ZIP download, specialist selectors and logout. These flows used synthetic business inputs.

[Current candidate CI](https://github.com/STEYNGROVE/prime8pixels/actions/runs/46225221274) · [Current Cloudflare preview](https://b66ee17f.prime8pixels.pages.dev/)

## Previous operational certification

Engineering revision `e001e61e35be09974508be26102658387c9a59d8` on `infinity-x-autonomous-v2`.

| Environment and suite | Result | Scope |
| --- | --- | --- |
| Local Node standalone | 49 passed, 0 failed, 0 skipped | Suites are counted by entry file. SQLite, fixed authorization fixtures and mock provider responses. |
| Local API regression | 1 passed, 0 failed, 0 skipped | Nine reported assertion groups, including all 21 role contracts and 20 bilingual demo contracts. |
| Local Pages build | 1 passed, 0 failed, 0 skipped | Static path, asset, anchor and content checks. |
| GitHub hosted Pages checks | 1 job passed | API harness, 49 standalone suites, build, two browser scripts, and asset transfer budget. |
| Local migration and restore | 26 migrations | Baseline backup at 008. Verified the synthetic tenant, integrity, foreign keys and identical catalog after migration replay. Included in the standalone total. |
| Hosted browser scripts | 2 passed | Chromium with synthetic data. Includes 390×844 touch/mobile emulation, vault selection, exact hash gating, sandbox preview and logout cleanup. |
| Production HTTP probes | 6 returned expected baseline status | Four public routes at 200, unauthenticated prospects at 401, and the unreleased vault route at 404. |
| Physical Android | Not run | No device evidence. |
| Cloudflare current-release preview | 33 HTTP checks passed | 18 vault checks, 12 commercial checks and 3 expired-credential denials against the deployed candidate and isolated D1. |
| Deterministic specialist execution | 8 passed | Actual Pages worker. Synthetic snapshots and evidence for three roles, passive owned-site measurements for five. Results stayed in review. |
| Live canonical specialist workflow | Not run | The 13 Groq roles require authorized preview credentials and a model. The eight standalone deterministic roles do not establish canonical progression. |
| Cloudflare D1 migration passes | 26 passed after correction | One initial failed attempt at 015, corrected and retested. |
| Cloudflare D1 checks | 13 passed | Synthetic fixtures on real remotely hosted D1. See below. |
| Cloudflare D1 Time Travel | Passed | Restored the 008 bookmark, then replayed 18 migrations. |
| Current-release field performance | Not run | The asset budget is separate evidence. |
| Live baseline PRIME smoke | 1 passed | HTTP 200, schema checks passed, 613 tokens for synthetic public input. |

## Evidence detail

- The disposable specification test ran all 21 approved dependency fixtures, exact-hash review, stale and revoked denials, concurrent review and generation, digest verification, audit immutability, and cross-tenant attempts. The provider-independent proof test verified that only approved bounded metrics flowed downstream and that stale and cross-tenant evidence was excluded.
- Existing API regressions exercised synthetic commercial discovery and deduplication, qualification, private concepts, customer-only approval of the versioned quote, onboarding, linked delivery milestones, support and financial boundaries.
- Provider smoke on a historical production commit is separate evidence. This work ran one live PRIME smoke request and zero Groq-backed specialist workflow calls. There were zero customer, payment or sales records created.

[Candidate CI](https://github.com/STEYNGROVE/prime8pixels/actions/runs/46223593852) · [Candidate preview](https://ecd02461.prime8pixels.pages.dev/) · [Earlier engineering CI](https://github.com/STEYNGROVE/prime8pixels/actions/runs/46192162070) · [First vault CI](https://github.com/STEYNGROVE/prime8pixels/actions/runs/46191922913) · [Earlier branch CI](https://github.com/STEYNGROVE/prime8pixels/actions/runs/46189886980) · [Historical production checks](https://github.com/STEYNGROVE/prime8pixels/actions/runs/46172290033) · [Historical provider smoke](https://github.com/STEYNGROVE/prime8pixels/actions/runs/46172102184)

## Counting and live results

The current candidate has 54 CI checks by entry point (49 standalone files, one API harness, one build, two browser scripts and one transfer budget), 13 remote SQL assertions, 33 candidate HTTP checks, eight deterministic role contract checks, and one live production PRIME smoke. Total is 109 passed, zero unresolved failures and zero CI skips. The first failed D1 migration attempt was corrected. The 26 successful migrations and Time Travel exercise are reported separately. Deferred release gates are listed above.

Live deterministic roles in review were business discovery, lead verification, opportunity scoring, website diagnostics, accessibility, performance optimization, security review and quality assurance. Vault verification used a separate synthetic 21-result canonical fixture, then the real Pages route created, approved, generated, downloaded and revoked the artifact. The downloaded SHA-256 matched the recorded digest and all ten static quality checks passed. The commercial test verified the original Business price of R4,500 setup and R450 monthly, customer-only approval, cross-tenant denial and progression to delivery-ready.

## Cloudflare D1 check detail

The unbound database `prime8pixels-infinity-cert-20261129` contained only disposable fixtures. The original 015 migration was rejected with `too many terms in compound SELECT: SQLITE_ERROR`. Applying the corrected view arrangement preserved the SQLite results and produced 21 canonical roles, 21 authorized synthetic results and one fresh completed run on D1.

Thirteen D1 assertions passed. Concurrent version allocation produced versions 1 and 2. Unapproved generation failed. Concurrent reviews and artifact insertion each had one winner. Provenance matched the generated bytes and specification link. Foreign-tenant reads hid the artifact. Audit deletion was denied. The revoked artifact was hidden. Approval with stale evidence was denied. Concurrent scheduler acquisition had one winner, the expired lease was recovered, the stale owner could not renew it, and foreign-key validation found zero violations. These ran as remote SQL, separate from the unverified Pages Functions binding.

Time Travel restored a 34-object baseline at migration 008. Replaying 009–026 reproduced all 114 application schema object names and types in local SQLite. The restored and replayed database had zero tenants, demonstrating that the synthetic records were removed.

## Reproduce

From the repository root with Node 24 or newer:

```sh
node --disable-warning=ExperimentalWarning scripts/check-api.mjs
node scripts/check-standalone.mjs
sh scripts/build-cloudflare.sh
```

The browser steps and asset budget run in [the Pages workflow](../.github/workflows/pages.yml).
