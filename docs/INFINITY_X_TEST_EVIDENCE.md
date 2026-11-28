# Infinity X test evidence

Engineering revision `b3d79be84f4df0584d834ce3bcc81f9e5b7ffce9` on `infinity-x-autonomous-v2`.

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
| Cloudflare current-release preview | Not run | Existing preview URL returned 404, automatic previews are disabled and the D1 baseline is 008. |
| Live 21-specialist workflow and current-release commercial lifecycle | Not run | Current-release preview, D1, approved trial inputs and authenticated sessions are required. |
| Cloudflare Time Travel restore and current-release field performance | Not run | SQLite backup and asset budgets are separate evidence. |

## Evidence detail

- The disposable specification test ran all 21 approved dependency fixtures, exact-hash review, stale and revoked denials, concurrent review and generation, digest verification, audit immutability, and cross-tenant attempts. The provider-independent proof test verified that only approved bounded metrics flowed downstream and that stale and cross-tenant evidence was excluded.
- Existing API regressions exercised synthetic commercial discovery and deduplication, qualification, private concepts, customer-only approval of the versioned quote, onboarding, linked delivery milestones, support and financial boundaries.
- Provider smoke on a historical production commit is separate evidence. This work ran zero live specialist inference calls and created zero customer, payment or sales records.

[Engineering CI](https://github.com/STEYNGROVE/prime8pixels/actions/runs/46192162070) · [First vault CI](https://github.com/STEYNGROVE/prime8pixels/actions/runs/46191922913) · [Earlier branch CI](https://github.com/STEYNGROVE/prime8pixels/actions/runs/46189886980) · [Historical production checks](https://github.com/STEYNGROVE/prime8pixels/actions/runs/46172290033) · [Historical provider smoke](https://github.com/STEYNGROVE/prime8pixels/actions/runs/46172102184)

## Reproduce

From the repository root with Node 24 or newer:

```sh
node --disable-warning=ExperimentalWarning scripts/check-api.mjs
node scripts/check-standalone.mjs
sh scripts/build-cloudflare.sh
```

The browser steps and asset budget run in [the Pages workflow](../.github/workflows/pages.yml).
