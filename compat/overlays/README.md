# Temporary override registry

Overlays are **temporary** compatibility fixes for a pinned
`@wppconnect/wa-js` engine. They are allowed only when the read-only probe
shows blocking drift and no released wa-js version contains the fix. Prefer an
upstream commit bump; use an overlay only when upstream is slow.

## Layout

```text
compat/overlays/
├── README.md
└── <id>/
    ├── overlay.json   # required metadata, validated in CI
    ├── plan.json      # probe plan / evidence captured for this overlay
    └── overlay.patch  # patch against the pinned wa-js source (patch overlays)
```

## Lifecycle

`open` → `validated` (probe + unit + live evidence attached) → `active`
(shipped in a patch release) → `retired` (upstream pin contains the fix and
tests pass without the overlay; delete the patch and registry entry in the
same PR).

Only one non-retired overlay may use a given probe fingerprint. Overlay IDs are
lowercase slugs and must match their directory name.

## `overlay.json`

```json
{
    "id": "2026-12-26-fixture-fix",
    "kind": "patch-overlay",
    "status": "validated",
    "waJsBase": "4.8.6",
    "waJsBaseSha": "e870296ad9",
    "whatsappWebVersions": ["2.3000.1038792969-alpha"],
    "upstreamRef": "https://github.com/wppconnect-team/wa-js/pull/3886",
    "recordedIn": "compat/overlays/2026-12-26-fixture-fix/plan.json",
    "patch": "compat/overlays/2026-12-26-fixture-fix/overlay.patch",
    "fingerprint": "abcdef123456",
    "addedAt": "2026-12-26",
    "retireWhen": "wa-js release includes the referenced upstream fix",
    "tests": ["tests/compat/overlay-fixture.test.cjs"]
}
```

| Field                 | Rule                                                                                                       |
| --------------------- | ---------------------------------------------------------------------------------------------------------- |
| `id`                  | Lowercase slug matching the directory name (`[a-z0-9][a-z0-9._-]*`).                                       |
| `kind`                | `patch-overlay`, `runtime-shim` or `engine-bump`.                                                          |
| `status`              | `open`, `validated`, `active` or `retired`.                                                                |
| `waJsBase`            | Semver of the pinned wa-js release the overlay targets.                                                    |
| `waJsBaseSha`         | 7–64 hex commit or tarball SHA of the pinned engine base.                                                  |
| `whatsappWebVersions` | Non-empty, unique list of affected WhatsApp Web versions.                                                  |
| `upstreamRef`         | `https://` issue, PR or commit that fixes this upstream.                                                   |
| `recordedIn`          | Repo-relative evidence/plan file. Must exist once the overlay is `validated`.                              |
| `patch`               | Required for `patch-overlay`; repo-relative patch inside the overlay directory. Must exist when validated. |
| `fingerprint`         | 12–64 lowercase hex characters from the probe report.                                                      |
| `addedAt`             | `YYYY-MM-DD`.                                                                                              |
| `retireWhen`          | Concrete condition that makes the overlay removable.                                                       |
| `tests`               | Non-empty repo-relative test paths; must exist once `validated`.                                           |

## Rules for shipping one

1. A failing test or live before/after evidence must exist **without** the
   overlay and pass **with** it.
2. Apply against the pinned wa-js source; the patch must apply cleanly.
3. Every overlay lists an `upstreamRef`, fingerprint and `retireWhen`; active
   overlays are named in release notes.
4. When the wa-js dependency pin changes, re-run the probe and retire any
   overlay whose fix is now upstream. Never auto-merge.

## Validate, build and retire

```sh
npm run compat:check
# or
node tools/compat/validate-overlays.cjs

# Verify a patch overlay against a pinned wa-js checkout (staging copy only)
node tools/compat/overlay-build.cjs --id <id> --wa-js <wa-js checkout> --require-sha

# Check whether active overlays are still needed (read-only, exit 2 = action needed)
node tools/compat/overlay-retire.cjs --wa-js <wa-js checkout>
```

CI runs the registry validation on every push and fails on malformed,
conflicting or unevidenced entries. `overlay-build` never modifies the wa-js
checkout and records `bundleBuilt: false` (it does not rebuild the vendored
browser bundle); it checks the patch applies to a throwaway copy of the touched
files and hashes the result. `overlay-retire` reports each active overlay as
`needed`, `retire` (patch already present upstream), `refresh` (patch no longer
applies) or `manual-review` (non-patch kinds). Retirement still requires a
human PR; the check never edits the registry or auto-merges.
