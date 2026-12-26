# Compatibility and auto-heal toolkit

Experimental read-only compatibility auditor, narrowly scoped metadata
repairer and overlay-registry validator for the wa-js engine. **No scheduled
automation is enabled by this directory.**

Ported from `wppconnect-team/wa-js` `tools/autoheal`
([PR #3886](https://github.com/wppconnect-team/wa-js/pull/3886), Apache-2.0;
attribution in `NOTICE`) and adapted for `whatsapp-web-next`:

- The toolkit reads wa-js compatibility metadata (known module ids, lazy
  modules, ignore lists, optional bindings) from a wa-js checkout, located via
  `--wa-js <path>`, the `WA_JS_ROOT` environment variable, or a `wa-js/`
  directory at the repository root.
- It never modifies `whatsapp-web-next` runtime code. The apply step edits
  `src/loader/knownModuleIds.ts` inside the wa-js checkout, which is useful for
  preparing an upstream fix or a temporary overlay.
- The workflow template is an upstream reference design for
  `wppconnect-team/wa-js`; it is not active in this repository.

## What it does

WA-JS resolution metadata drifts when WhatsApp Web moves, renames or removes
internal modules. This toolkit observes the live page without invoking feature
APIs, classifies each unresolved binding, and separates deterministic metadata
updates from changes that need a human.

| Class                                                                                    | Action                                                                             |
| ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| R1 stale `KNOWN_MODULE_IDS` hint (recorded module absent, replacement confirmed present) | Safe apply to `src/loader/knownModuleIds.ts`, then validate and prepare a draft PR |
| R2 lazy module metadata (`LAZY_MODULES`)                                                 | Review note only                                                                   |
| R3 ignore-list drift (`ignoreFailModules` vs `IGNORE_FAIL_MODULES`)                      | Review only; never auto-adds ignores                                               |
| R4 native binding/signature/export failure                                               | Deduplicated issue draft; no code changes                                          |
| R5 ambiguous module id (`_moduleIdMap` shared-export attribution)                        | Informational only; never rewritten                                                |
| R6 `fallback_*` now has a native module                                                  | Review note; fallback stays for older WA versions                                  |

The R1 check is deliberately strict: `_moduleIdMap` is keyed by exported value,
so a re-exported function can be attributed to another module. A rewrite
requires the recorded module to be absent **and** the replacement module to be
present. The refreshed hint is also safe for older WA versions because
`searchId()` validates the hint with the export condition and falls back to the
full scan.

The generated probe records only binding names, module ids, module presence,
Bootloader component names and version strings. It never calls feature functions
or reads chats, contacts, phone numbers or tokens. Live runs require a Chrome
DevTools endpoint with an authenticated WhatsApp Web page carrying the injected
wa-js bundle; use `--cdp <url>` or `AUTOHEAL_CDP_URL` (default
`http://127.0.0.1:9222`).

## Commands

```sh
# Unit tests (metadata parser fixture, classifier, plan, applier, CDP guard, overlays, doctor)
npm run test:compat
# Live read-only probe -> tools/compat/reports/
node tools/compat/sense.cjs --live --cdp http://127.0.0.1:9222 --wa-js <wa-js checkout>

# Reclassify a saved audit without a browser
node tools/compat/sense.cjs --input tools/compat/reports/latest-audit.json --wa-js <wa-js checkout>

# Validate a plan artifact before the write job applies, pushes or posts it
node tools/compat/validate-plan.cjs --plan tools/compat/reports/latest-plan.json

# Dry-run / apply the safe metadata portion of a plan to the wa-js checkout
node tools/compat/apply-safe.cjs --plan tools/compat/reports/latest-plan.json --worktree <wa-js checkout> --dry-run
node tools/compat/apply-safe.cjs --plan tools/compat/reports/latest-plan.json --worktree <wa-js checkout> --apply

# Churn evidence
node tools/compat/churn-report.cjs --repo <wa-js checkout> --since 2026-01-01

# Validate temporary override metadata
npm run compat:check

# Check a patch overlay against a pinned wa-js checkout (staging copy only)
node tools/compat/overlay-build.cjs --id <overlay-id> --wa-js <wa-js checkout> --require-sha

# Check whether active overlays are still needed (read-only; exit 2 means action needed)
node tools/compat/overlay-retire.cjs --wa-js <wa-js checkout>

# Sanitized compatibility snapshot (JSON) for issue reports
npm run compat:doctor
```

Exit codes:

- `sense.cjs`: `0` no actionable drift, `1` R1 apply candidate exists, `2` blocking/unexplained drift, other non-zero runtime failure.
- `validate-plan.cjs`: `0` plan is valid and narrowly scoped to R1 `knownModuleIds`; non-zero invalid or widened plan.
- `apply-safe.cjs`: `0` clean/applied, `1` changes pending in dry-run, `2` skipped, conflicting or invalid plan. It refuses the entire plan without writing when any entry is skipped. Never open a PR when apply exits `2`.
- `validate-overlays.cjs`: `0` registry valid (or empty), `1` malformed, conflicting or unevidenced overlay entry.
- `overlay-build.cjs`: `0` patch applies cleanly to a staging copy of the pinned wa-js base and hashes were recorded; `1` invalid metadata, base version mismatch, unsafe or non-applying patch. It never modifies the wa-js checkout and emits `bundleBuilt: false` because it verifies source patches only and does not rebuild the vendored browser bundle.
- `overlay-retire.cjs`: `0` no active patch overlay needs action, `2` at least one active patch overlay is already upstream (`retire`) or no longer applies (`refresh`), `1` invalid arguments/registry/checkout. It is read-only and never edits the registry.

Generated `reports/` and `.runtime/` files are ignored. The validator rejects
plans with unexpected target files, `fallback_*` targets, unsafe module ids,
non-empty `lazyMetadata`, mismatched branch/fingerprint/title/file scope, or
missing blocking issue drafts. `apply-safe` only edits exact AST positions in
`src/loader/knownModuleIds.ts`, refuses the whole plan when any entry is a
duplicate/missing key, current-value mismatch, `fallback_*` target or unsafe
target id, and only emits low-risk metadata changes.

## Issue reports

`npm run compat:doctor` prints a compact JSON snapshot for
`.github/ISSUE_TEMPLATE/compatibility_report.md`: package version, Node
version, pinned WhatsApp Web version, declared/installed/vendored wa-js metadata,
overlay-registry status and the saved audit fingerprint/exit code. It is
read-only and allowlists every field, so identifiers and raw report
contents cannot leak into the output. It never needs a browser or live
session.

## Temporary overrides

Temporary overrides live in [`compat/overlays/`](../../compat/overlays/README.md).
`npm run compat:check` validates that every registered overlay names its wa-js
base and SHA, affected WhatsApp Web versions, `upstreamRef`, probe fingerprint,
`retireWhen` condition and tests; active overlays must have their recorded
evidence files present. `overlay-build.cjs` verifies a patch overlay against a
throwaway copy of the pinned wa-js source and records deterministic SHA-256
hashes; `overlay-retire.cjs` checks active overlays for retirement or refresh
without modifying either tree.

## Workflow activation (upstream template)

`autoheal-workflow.template.yml` is a design template for the upstream wa-js
repository and is not active here. It splits the security boundary into two
jobs:

1. `probe` runs only on the dedicated `[self-hosted, wa-live-readonly]` runner with `contents: read`. It never receives `AUTOHEAL_APP_TOKEN`, checks out the run's immutable `github.sha` with `persist-credentials: false`, runs the read-only live probe and uploads only the audit/report/plan artifact.
2. `publish` runs on GitHub-hosted `ubuntu-latest` with no DevTools/live session. It checks out the same immutable `github.sha`, downloads the artifact, validates the plan with `validate-plan.cjs` before any write, and exposes `AUTOHEAL_APP_TOKEN` only to the issue/PR publishing steps.

Pinning both jobs to the same immutable `github.sha` prevents a concurrent
merge to `main` from making `publish` interpret the artifact with different
source or validation code. The CDP helper selects a DevTools page only when its
parsed URL origin is exactly `https://web.whatsapp.com`; HTTP, different-port
and lookalike-subdomain origins are skipped.

Enabling any automation in this repository requires a maintainer decision on
all of:

1. A dedicated self-hosted runner labelled `wa-live-readonly` with an isolated read-only WhatsApp Web browser profile and local CDP. Never store a personal session in repository secrets.
2. A GitHub App installation token with the minimum write scopes needed for the publishing job. PRs created with the default `GITHUB_TOKEN` do not trigger normal pull-request workflows.
3. Labels and repository rules that keep `main` protected. The bot never merges, never pushes to `main`, never closes PRs/issues and never edits wrapper code.

Generated draft PRs must still pass the target repository's full validation
and be re-probed live after a maintainer rebuilds the bundle.
