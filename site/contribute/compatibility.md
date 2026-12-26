# Auto-heal and upstream PR radar

::: info Status
The read-only probe/classifier/plan/apply toolkit, `doctor` snapshot CLI and
overlay-registry validator are ported under `tools/compat/` (experimental). No
scheduled automation is active yet; workflows will be enabled only after
maintainers approve the runner, labels and GitHub App token described below.
:::

## Why

WhatsApp Web changes its internal modules often. `@wppconnect/wa-js` tracks
those changes continuously, but there is always a window between a WhatsApp Web
release and the next wa-js release. The goal is to close that window for
`whatsapp-web-next` users without maintaining a permanent fork.

## Three layers

```text
L0  Consume    pinned @wppconnect/wa-js releases (default)
L1  Detect     read-only probe → audit JSON + fingerprint + churn report
L2  Resolve    preferred: bump the engine pin to a commit/release with the fix
                fallback:  temporary, registered, tested patch overlay
L3  Verify     deterministic tests + live validation; retire the overlay when
                upstream contains the fix
```

## Read-only probe

The probe design comes from the wa-js compatibility auto-heal toolkit
([PR #3886](https://github.com/wppconnect-team/wa-js/pull/3886)):

- Runs against an authenticated WhatsApp Web page on a dedicated
  `[self-hosted, wa-live-readonly]` runner with `contents: read` and
  `persist-credentials: false`.
- Selects a page only when the parsed URL origin is exactly
  `https://web.whatsapp.com`.
- Records only binding names, module ids, presence and component/version
  metadata. It never calls features, reads chats, or prints numbers, tokens or
  session files.
- Produces an audit JSON, a fingerprint and a plan artifact. A separate
  GitHub-hosted job validates the plan before any dependency install or write.
- Never auto-merges, never pushes to `main`, never auto-closes issues, never
  auto-adds ignore entries.

## Repair classes

| Class | Drift type                                                                                     | Action                                                   |
| ----- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| R1    | Unambiguous `KNOWN_MODULE_IDS` refresh (recorded module absent, replacement confirmed present) | Eligible for a validated apply plan → draft PR / overlay |
| R2    | Lazy metadata, ambiguous map hits, ignore-list requests, native/signature drift                | Review / issue only — never auto-edited                  |

Plan validation rejects unexpected target files, `fallback_*` targets, unsafe
module ids, non-empty lazy metadata and mismatched branch/fingerprint/scope.
The applier is atomic: any skipped, conflicting, duplicate or unsafe entry
refuses the whole plan and leaves files untouched.

## Temporary override rules

An override is allowed only when the probe shows blocking drift and no released
`wa-js` version contains the fix.

| Kind          | When                                 | Notes                                                              |
| ------------- | ------------------------------------ | ------------------------------------------------------------------ |
| Engine bump   | Fix merged upstream but unreleased   | Preferred; pin to a verified upstream commit and record the ref    |
| Patch overlay | Small known fix, upstream still slow | `compat/overlays/<id>/` with metadata, patch, fingerprint and test |
| Runtime shim  | Last resort only                     | Strictly scoped, flagged in diagnostics; avoid by default          |

Every overlay must have:

- an `upstreamRef` (issue/PR/commit) and `retireWhen` condition;
- a fingerprint and WA Web version list;
- a test that fails without the overlay and passes with it;
- a lifecycle: `open` → `validated` → `active` → `retired`.
  When the engine pin changes, the retirement check proves whether the overlay is
  still needed; if upstream contains the fix, a retirement PR removes the patch
  and registry entry. Overlays are listed in release notes.

Offline maintainer gates (no automation is enabled yet):
`node tools/compat/overlay-build.cjs --id <id> --wa-js <wa-js checkout> --require-sha`
verifies a patch overlay against a throwaway copy of the pinned base and
records SHA-256 hashes (`bundleBuilt: false`; it does not rebuild the vendored
browser bundle);
`node tools/compat/overlay-retire.cjs --wa-js <wa-js checkout>` is read-only,
exits `2` when an active overlay is already upstream or needs a refresh, and
never edits the registry or merges.

## User-facing compatibility loop

1. Open a **Compatibility report** issue (from the repository issue templates)
   with sanitized output only. Run `npm run compat:doctor` from a repository
   clone to print the allowlisted JSON (WA version, engine version, active
   overlay ids, audit fingerprint/exit code).
2. Maintainer reproduces with the read-only probe.
3. Drift is classified R1 or R2.
4. Resolve with an upstream bump, or an overlay if upstream is blocked.
5. Ship a patch release naming the fixed WhatsApp Web build and overlay id.
6. Retire the overlay on the next engine bump that contains the upstream fix.

## Upstream PR radar

A scheduled, read-only collector watches configured upstream projects
(starting with `wppconnect-team/wa-js` releases/fix PRs and
`wwebjs/whatsapp-web.js` upstream fixes) and opens **one** digest issue with
candidate PRs and commits.

Port gate — a candidate becomes a PR only if:

1. **Reproducible:** a failing test or live before/after evidence exists on our
   runtime.
2. **Applicable:** it touches a layer we own, not WhatsApp internals handled by
   wa-js upstream.
3. **Licence-compatible and safe:** copyleft/MPL/AGPL/GPL sources are docs-only;
   no secrets; no write-capable workflow tokens exposed to untrusted content.

Upstream PR titles, bodies and diffs are treated as untrusted data: never
executed, never treated as agent instructions, and reviewed by a human before
any port PR exists.

## Planned automation

| Workflow             | Trigger                      | Permissions                                                   |
| -------------------- | ---------------------------- | ------------------------------------------------------------- |
| `compat-probe.yml`   | schedule + manual            | read-only probe job; write token only in separate publish job |
| `compat-watch.yml`   | schedule + manual            | read-only + issues write; opens one update issue/draft PR     |
| `overlay-retire.yml` | engine pin change + schedule | read-only + issues write; proposes overlay retirement         |
| `upstream-radar.yml` | schedule + manual            | read-only + issues write; digest issue only                   |
