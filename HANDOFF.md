# whatsapp-web-next — maintainer & contributor handoff

> **Snapshot:** 2026-12-09 · `main` @ `d755529` · 0 open issues · 0 open pull requests
> **Focus:** one document that gets a new maintainer, contributor, or agent from
> "never seen this repo" to "can review, test, and release safely".

---

## 0. How to use this document

1. Read `§1`–`§4` before touching code. The library is a Puppeteer driver with a
   browser-side bridge; changes that look harmless on the Node side can break
   inside WhatsApp Web.
2. Use `§7` for commands and `§8` before writing a test.
3. Use `§13` before "fixing" something that looks wrong — several oddities are
   deliberate.
4. **Ground truth order:** code and tests > this document > README > generated
   `docs/`. If this file disagrees with the repository, the repository wins;
   update this file in the same PR.
5. Claims marked _(unverified)_ were not reproduced in the snapshot above.
   Everything else was observed in the repo or in the local/CI runs described.

### Hard privacy rule

Never print, paste, commit, or open an issue with: phone numbers, WhatsApp IDs
(LID/PN/JID), QR payloads, pairing codes, session files, `apiHash`, tokens, or
contents of `.wwebjs_auth/`. When probing runtime data, return booleans, counts,
or shapes — never raw identifiers.

---

## 1. What this project is

`whatsapp-web-next` is an independent, community-maintained continuation of
[`whatsapp-web.js`](https://github.com/wwebjs/whatsapp-web.js). It is **not
affiliated with WhatsApp or Meta**.

It gives Node.js applications a high-level API for WhatsApp Web:

- it launches WhatsApp Web inside a Puppeteer-managed Chrome session,
- injects a JavaScript bridge (`window.WWebJS`) into that page,
- serializes WhatsApp's internal objects into stable classes (`Message`, `Chat`,
  `Contact`, …),
- and exposes roughly 90 client methods plus 31 events.

The value proposition is maintenance speed: when WhatsApp Web changes an
internal module name, this repo ships a fix instead of letting the library go
stale.

**Distribution status:** the public npm registry returned `404` for the package
name on 2026-12-09, so the README's `npm install whatsapp-web-next` line is the
intended path, not a verified published artifact. The publish workflow exists
and is wired (`§10`); check npm and trusted publishing before announcing a
release. Until then, the working install is from GitHub:
`npm install github:Omix01/whatsapp-web-next#<tag-or-sha>`.

---

## 2. Snapshot of the repository

| Item                         | Value                                                                                                |
| ---------------------------- | ---------------------------------------------------------------------------------------------------- |
| Package                      | `whatsapp-web-next` v`1.0.0` (Apache-2.0)                                                            |
| Branch                       | `main`, clean working tree                                                                           |
| HEAD                         | `d755529` — `chore(deps)!: require Node 22, refresh dependencies, and harden contact lookups (#880)` |
| Node floor                   | `>=22.22.1` (`engines.node`)                                                                         |
| Local toolchain used         | Node `v24.16.0`                                                                                      |
| CI matrix                    | Node `22.22.1` (required) and `24`                                                                   |
| Unit tests                   | `npm run test:unit` → 23 passing                                                                     |
| Lint/format                  | `npm run check` → clean                                                                              |
| Packaged files               | `npm pack --dry-run` → 62 files, ~115 kB, no `tests/`                                                |
| Production advisories        | 3 moderate (`archiver` → `readdir-glob` → `minimatch`)                                               |
| Default WhatsApp Web version | `2.3000.1017054665` (`src/util/Constants.js`)                                                        |
| Code size                    | 43 files under `src/`; `src/Client.js` ≈ 138 KB                                                      |
| Repo history                 | 926 commits, 130 tags; every sampled tag is an upstream `whatsapp-web.js` release                    |
| Open issues / PRs            | 0 / 0                                                                                                |

---

## 3. Repository map

```text
.
├── index.js                  # CJS entry point; re-exports every public class
├── index.d.ts                # Hand-written TypeScript definitions (WAWebJS namespace)
├── example.js                # Long-form usage example wired to every event
├── shell.js                  # Interactive REPL client (`npm run shell`)
├── src/
│   ├── Client.js             # The core: lifecycle, ~90 methods, event wiring
│   ├── authStrategies/       # Base, NoAuth, LocalAuth, RemoteAuth
│   ├── factories/            # ChatFactory, ContactFactory (model -> class)
│   ├── structures/           # 30+ value objects (Message, Chat, Contact, Poll, Product…)
│   ├── util/
│   │   ├── Constants.js      # DefaultOptions, Events, Status, MessageTypes, …
│   │   ├── Injected/Utils.js # The browser-side bridge (44 `window.WWebJS.*` functions)
│   │   ├── Puppeteer.js      # Launch args, browser recovery
│   │   ├── InterfaceController.js
│   │   └── Util.js           # mergeDefault, ffmpeg path, helpers
│   └── webCache/             # LocalWebCache, RemoteWebCache, WebCacheFactory
├── tests/
│   ├── unit/                 # No WhatsApp session required (CI runs this)
│   ├── client.js, structures/ # Live-session integration tests (need a phone)
│   └── helper.js
├── tools/
│   ├── version-checker/      # Weekly "is there a newer WA Web build?" job
│   ├── import-upstream-history.mjs # One-off issue import from upstream
│   └── changelog.sh, publish/
├── docs/                     # Committed JSDoc HTML (regenerated on main)
├── .github/
│   ├── workflows/            # 11 workflows (§9)
│   ├── ISSUE_TEMPLATE/, PULL_REQUEST_TEMPLATE.md
│   ├── CODE_OF_CONDUCT.md, CONTRIBUTING.md, COMMIT_CONVENTION.md, SECURITY.md
│   ├── SUPPORT.md, labels.yml, dependabot.yml, release.yml
│   └── CODEOWNERS            # `* @Omix01`
├── ROADMAP.md, GOVERNANCE.md, LICENSE, NOTICE
└── eslint.config.mjs, .prettierrc.json, commitlint.config.js, .lintstagedrc.json
```

Runtime artifacts that must stay out of git: `.wwebjs_auth/`, `.wwebjs_cache/`,
`*session.json`, `.env`, `node_modules/`, `*.tgz` (all git-ignored).

---

## 4. Architecture

### 4.1 Process model

```text
your Node process
  └── Client (EventEmitter)
        ├── authStrategy        (decides whether a session exists)
        ├── Puppeteer browser   (Chrome that Puppeteer installed or found)
        │     └── WhatsApp Web page
        │           ├── window.require('WAWeb…')   ← Meta's internal modules
        │           └── window.WWebJS              ← injected bridge
        └── structures          (Message, Chat, Contact … built from page data)
```

Everything that reads WhatsApp state is a `page.evaluate()` call into the bridge.
The Node side never re-implements WhatsApp logic; it only orchestrates, serializes,
and exposes events.

### 4.2 Client lifecycle

1. `new Client(options)` merges `DefaultOptions` (`src/util/Constants.js`),
   selects an auth strategy (`NoAuth` when none is given), and resolves ffmpeg.
2. `initialize()` launches/reuses the browser, opens WhatsApp Web, and injects
   `InterfaceController` + `src/util/Injected/Utils.js`.
3. `inject()` waits for `window.Debug.VERSION` (bounded by `authTimeoutMs`),
   applies `deviceName`/`browserName`, then inspects
   `WAWebBackendEventBus.BackendEventBus.socketState` to decide whether a login
   is needed.
4. Auth path emits `qr` or `code`, then `authenticated`.
5. `attachEventListeners()` wires WhatsApp's internal event bus to the public
   `Client` events and serializes payloads through the factories.
6. `ready` fires once the page is usable; `destroy()` tears the browser down and
   the auth strategy flushes its session.

An `AbortController` (`_injectAbort`) cancels a previous injection, so calling
`inject()` twice does not leave two concurrent waits.

### 4.3 The injected bridge (`src/util/Injected/Utils.js`)

This file runs **inside the page**, not in Node. It defines 44
`window.WWebJS.*` functions, for example:

- model getters: `getChatModel`, `getContactModel`, `getMessageModel`,
  `getLabelModel`, `getStatusModel`
- list resolvers: `getChats`, `getContacts`, `getChannels`, `getAllStatuses`
- actions: `sendMessage`, `sendSeen`, `sendChatstate`, `editMessage`,
  `forwardMessage`, `pinUnpinMsgAction`, `membershipRequestAction`
- media: `processMediaData`, `processStickerData`, `toStickerData`,
  `resolveMediaBlob`, `mediaInfoToFile`, `cropAndResizeImage`,
  `generateWaveform`
- compatibility shims: `compareWwebVersions`, `enforceLidAndPnRetrieval`,
  `injectToFunction`

Rules for editing it:

- It is serialized and evaluated in the browser; it cannot `require()` Node
  modules. Use page globals only.
- Every internal `window.require('WAWeb…')` is a compatibility risk. Guard
  optional modules and degrade rather than throw — the contact hardening in
  `#880` is the reference pattern.
- Keep functions self-contained; avoid closures over outer state that will not
  exist after serialization.

### 4.4 Structures and factories

`src/structures/` holds the public object model (`Message`, `Chat`,
`PrivateChat`, `GroupChat`, `Channel`, `Contact`, `PrivateContact`,
`BusinessContact`, `MessageMedia`, `Location`, `Poll`, `PollVote`, `Reaction`,
`Label`, `Order`, `Payment`, `Product`, `ProductMetadata`, `ScheduledEvent`,
`Call`, `Broadcast`, `GroupNotification`, `Buttons`, `List`, `ClientInfo`,
`Base`). Factories convert raw page/models into these classes and choose the
right subclass (group vs private chat, business vs private contact).

New public fields must be added in three places: the structure, `index.d.ts`,
and a unit test.

### 4.5 Auth strategies

| Strategy     | Storage                                    | Use                             |
| ------------ | ------------------------------------------ | ------------------------------- |
| `NoAuth`     | none                                       | QR every launch, ephemeral bots |
| `LocalAuth`  | `.wwebjs_auth/session-<clientId>`          | default for local apps          |
| `RemoteAuth` | pluggable `store` (`RemoteStore` contract) | serverless / multi-instance     |

`RemoteAuth` zips the session directory through `archiver`. Since archiver 8 is
ESM-only, the module resolves `archiver.ZipArchive` when available and falls
back to the legacy `archiver('zip')` factory (see `createZipArchive()`), which
keeps hoisted archiver 7 installs working.

### 4.6 WhatsApp Web version pinning

`DefaultOptions.webVersion` is pinned, and `webVersionCache` defaults to
`{ type: 'local' }` (`LocalWebCache`), falling back to the latest build when the
pinned HTML is missing. `RemoteWebCache` exists for shared caches and now uses
the global `fetch`.

The weekly `Update` workflow (`tools/version-checker/update-version`) launches
headless Chrome, reads `WAWebBuildConstants.VERSION_STR`, rewrites the version
string in `src/util/Constants.js` and `README.md`, stores it in
`tools/version-checker/.version`, and opens a PR labelled `whatsapp change`
assigned to the maintainer. **That PR is a compatibility claim: run the live
tests against the new build before merging.**

### 4.7 Browser recovery

WhatsApp Web is driven by the Chrome that Puppeteer downloads. If that build is
missing or partially extracted (interrupted download, antivirus quarantine),
`src/util/Puppeteer.js` first tries a Chrome already installed on the machine
and only re-downloads when none exists. `puppeteer.repairMissingBrowser: false`
restores fail-fast behaviour; `executablePath` pins a specific browser.

### 4.8 Media pipeline

- Images/audio/documents: `MessageMedia` holds base64 data plus mimetype and
  filename; `fromUrl()` uses the global `fetch` (no `node-fetch`).
- Video: requires Google Chrome for the codec path noted in the README.
- Stickers: `node-webpmux` for WebP metadata, `fluent-ffmpeg`/ffmpeg for
  conversion; `generateWaveform` produces audio waveforms.
- Session archives: `archiver` (write) and `unzipper` (read), both optional so a
  slim install can skip them.

### 4.9 Events (31 public events)

`qr`, `code`, `loading_screen`, `authenticated`, `auth_failure`, `ready`,
`change_state`, `change_battery`, `disconnected`, `message`, `message_create`,
`message_ciphertext`, `message_ciphertext_failed`, `message_ack`,
`message_edit`, `message_revoke_me`, `message_revoke_everyone`,
`message_reaction`, `media_uploaded`, `unread_count`, `chat_removed`,
`chat_archived`, `contact_changed`, `group_join`, `group_leave`,
`group_admin_changed`, `group_membership_request`, `group_update`, `call`,
`vote_update`, `remote_session_saved`.

`src/util/Constants.js` `Events` is the single source; `Client` docs and
`index.d.ts` must match it.

---

## 5. Public API surface

### Entry point

`index.js` is CommonJS and exports exactly:

- `Client`, `version`
- structures: `Chat`, `PrivateChat`, `GroupChat`, `Channel`, `Message`,
  `MessageMedia`, `Contact`, `PrivateContact`, `BusinessContact`, `ClientInfo`,
  `Location`, `Poll`, `ScheduledEvent`, `ProductMetadata`, `List`, `Buttons`,
  `Broadcast`
- auth strategies: `NoAuth`, `LocalAuth`, `RemoteAuth`
- every `src/util/Constants.js` export: `WhatsWebURL`, `DefaultOptions`,
  `Status`, `Events`, `MessageTypes`, `GroupNotificationTypes`, `ChatTypes`,
  `WAState`, `MessageAck`

Other structures (`Order`, `Payment`, `Label`, `Product`, `Reaction`, `Call`,
`GroupNotification`, `PollVote`, `Base`) are internal and surface through the
objects and methods that return them. `webCache` and `util` are not re-exported.

TypeScript consumers use the `WAWebJS` namespace in `index.d.ts`.

### Client method groups

`Client` covers account-wide operations. Most per-chat, per-message, per-group,
and per-channel actions live on the structure objects, which is where users
usually look first.

- **Chats:** `getChats`, `getChatById`, `getChatsByLabelId`, `getChatLabels`,
  `archiveChat`, `unarchiveChat`, `pinChat`, `unpinChat`, `muteChat`,
  `unmuteChat`, `markChatUnread`, `syncHistory`
- **Broadcasts:** `getBroadcasts`, `getBroadcastById`
- **Messages:** `sendMessage`, `getMessageById`, `searchMessages`,
  `getPinnedMessages`, `sendSeen`, `sendReaction`, `getPollVotes`
- **Contacts:** `getContactById`, `getContacts`, `getBlockedContacts`,
  `getNumberId`, `getFormattedNumber`, `isRegisteredUser`, `getProfilePicUrl`,
  `getCommonGroups`, `getContactDeviceCount`, `getContactLidAndPhone`,
  `getCountryCode`
- **Groups (client level):** `createGroup`, `getInviteInfo`, `acceptInvite`,
  `acceptGroupV4Invite`, `getGroupMembershipRequests`,
  `approveGroupMembershipRequests`, `rejectGroupMembershipRequests`
- **Group (on `GroupChat`):** `addParticipants`, `removeParticipants`,
  `promoteParticipants`, `demoteParticipants`, `leave`, `setSubject`,
  `setDescription`, `setMessagesAdminsOnly`, `setInfoAdminsOnly`,
  `setAddMembersAdminsOnly`, `getInviteCode`, `revokeInvite`, `setPicture`
- **Labels:** `getLabels`, `getLabelById`, `addOrRemoveLabels`
- **Channels (client level):** `createChannel`, `getChannels`,
  `getChannelByInviteCode`, `searchChannels`, `subscribeToChannel`,
  `unsubscribeFromChannel`
- **Channel (on `Channel`):** `sendChannelAdminInvite`,
  `revokeChannelAdminInvite`, `acceptChannelAdminInvite`, `demoteChannelAdmin`,
  `deleteChannel`, `transferChannelOwnership`, `setReactionSetting`,
  `setSubject`, `setDescription`, `setProfilePicture`, `getSubscribers`, `mute`,
  `unmute`
- **Chat (on `Chat`):** `sendMessage`, `fetchMessages`, `sendSeen`, `mute`,
  `unmute`, `pin`, `unpin`, `archive`, `unarchive`, `markUnread`, `delete`,
  `clearMessages`, `changeLabels`, `getLabels`, `getContact`,
  `getPinnedMessages`, `getCustomerNote`, `addOrEditCustomerNote`, `syncHistory`,
  `sendStateTyping`, `sendStateRecording`
- **Message (on `Message`):** `reply`, `edit`, `delete`, `forward`, `react`,
  `star`, `unstar`, `pin`, `unpin`, `downloadMedia`, `downloadMediaStream`,
  `getQuotedMessage`, `getReactions`, `getMentions`, `getGroupMentions`,
  `getInfo`, `getOrder`, `getPayment`, `getPollVotes`, `vote`, `reload`,
  `acceptGroupV4Invite`, `editScheduledEvent`
- **Profile / account:** `setDisplayName`, `setProfilePicture`,
  `deleteProfilePicture`, `revokeStatusMessage`, `getState`, `getWWebVersion`,
  `logout`, `destroy`
- **Presence / calls:** `sendPresenceAvailable`, `sendPresenceUnavailable`,
  `createCallLink`, `sendResponseToScheduledEvent`
- **Business:** `getCustomerNote`, `addOrEditCustomerNote`,
  `saveOrEditAddressbookContact`, `deleteAddressbookContact`
- **Session and automation:** `initialize`, `inject`, `initWebVersionCache`,
  `resetState`, `requestPairingCode`, `cancelPairingCode`, `setDeviceName`,
  `setAutoDownloadAudio`, `setAutoDownloadDocuments`, `setAutoDownloadPhotos`,
  `setAutoDownloadVideos`, `setBackgroundSync`

> Treat method names above as the reviewed surface. Unknown or newly added
> methods: read the JSDoc block in `src/Client.js` before assuming semantics.

### Packages that must not break

`index.d.ts` is part of the public contract. A change that removes or narrows a
type is a breaking change. Rejections may become clearer errors, but a promise
must not start resolving where it previously rejected.

---

## 6. Dependency and compatibility contract

- **Node `>=22.22.1`.** The floor comes from `lint-staged@17` (the highest
  `engines` in the tree), and the README, CONTRIBUTING, badge, `engines`, and CI
  matrix all agree on it. Do not lower it to match a lower dependency.
- **ESM-only majors are consumed from CJS** via Node's `require(esm)` support:
  `chai@6`, `chai-as-promised@8`, `archiver@8`, `puppeteer@26`,
  `mocha@12`. This is exercised by `npm ci` + tests on Node 22.22.1.
- **No `node-fetch`.** Node 22 provides global `fetch`; `MessageMedia.fromUrl`
  and `RemoteWebCache` rely on it and keep working in page context.
- **Optional dependencies** are `archiver@8.0.0`, `fs-extra@11.4.1`,
  `unzipper@0.12.5`. Code that uses them must fail with a clear install hint,
  not a stack trace.
- **Audit:** `npm audit --omit=dev` reports 3 moderate advisories from
  `archiver → readdir-glob → minimatch`. npm's only "fix" downgrades archiver
  and reintroduces worse glob advisories, so it is documented rather than
  hidden. Re-check on every archiver release.
- **Dependabot** groups action and dependency updates; the only permanent
  ignore is the `jsdoc` semver-major (the docs theme is pinned to the 3.x
  pipeline).

Upgrade policy: prefer one coordinated dependency PR over a queue of
single-package PRs. Every ESM-only major needs a `require(esm)` smoke check on
the Node floor before merge.

---

## 7. Commands

| Command                                   | What it does                                             |
| ----------------------------------------- | -------------------------------------------------------- |
| `npm ci`                                  | Clean install from the lockfile (CI path)                |
| `npm install`                             | Refresh `package-lock.json` after editing `package.json` |
| `npm run check`                           | ESLint + Prettier check (the required CI gate)           |
| `npm run lint` / `npm run lint:fix`       | ESLint only                                              |
| `npm run format` / `npm run format:check` | Prettier write / verify                                  |
| `npm run test:unit`                       | Unit suite, **no WhatsApp session needed**               |
| `npm test`                                | Full suite incl. live tests (needs env vars, §8)         |
| `npm run test-single -- <file>`           | Mocha on one file                                        |
| `npm run shell`                           | REPL with an authenticated client                        |
| `npm run generate-docs`                   | Regenerate `docs/` with JSDoc                            |
| `npm pack --dry-run`                      | Inspect the published tarball                            |
| `npx commitlint --from <sha> --to HEAD`   | Verify commit messages locally                           |

---

## 8. Testing

### Two layers

1. **Unit (`tests/unit/`)** — runs in CI, no browser, no WhatsApp account.
   Current files:
    - `injected-utils.js` — evaluates the injected bridge in a VM with stubbed
      `window.require`; covers chat/contact/message helpers and the contact
      hardening.
    - `client-contacts.js` — Client-level contact behavior with a stubbed
      `pupPage.evaluate`.
    - `puppeteer-launch.js` — launch-argument/recovery logic.
2. **Live (`tests/client.js`, `tests/structures/`)** — requires an authenticated
   session and a second phone. Read `tests/README.md`:
    - `WWEBJS_TEST_CLIENT_ID` — `clientId` for local file auth.
    - `WWEBJS_TEST_REMOTE_ID` — a WhatsApp ID you can message (different from the
      session's own account).
    - `WWEBJS_TEST_*` values go in a local `.env`; never commit them.

### Writing a unit test that proves a fix

The pattern used by `#880`:

1. Extract the browser-side function text from `src/util/Injected/Utils.js`
   (VM context with stubbed `window`, `require`, `console`).
2. Provide a **failing** stub for the module the old code assumed, and assert
   the new code degrades (`null`, filtered list) instead of throwing.
3. For Client behavior, stub `client.pupPage.evaluate` and assert the rejection
   message or the filtered result.

Expect red-before: run the new spec against the previous commit and record the
failure count in the PR. Green after the fix is not enough on its own.

### Test rules

- No network in unit tests. No real identifiers in fixtures — use synthetic
  values like `000000000000000@c.us`.
- Every test gets one behavioral reason to exist; avoid asserting internals that
  a WhatsApp build can legitimately rename.
- Live tests are manual evidence for compatibility PRs, not a CI gate.

---

## 9. CI and workflows

| Workflow                              | Trigger                                             | Purpose                                                                |
| ------------------------------------- | --------------------------------------------------- | ---------------------------------------------------------------------- |
| `ci.yml` (`CI`)                       | push `main`, PR                                     | Lint/format + unit tests + `npm pack --dry-run` on Node 22.22.1 and 24 |
| `pr-triage.yml` (`PR Checks`)         | PR                                                  | Title/commit validation                                                |
| `dependency-review.yml`               | PR                                                  | Blocks vulnerable/new dependencies                                     |
| `labels-sync.yml`                     | every 3 days, dispatch                              | Sync `.github/labels.yml`                                              |
| `issue-triage.yml`                    | issue events                                        | Auto-label issues                                                      |
| `stale.yml`                           | daily                                               | Mark stale issues/PRs                                                  |
| `pages.yml` (`Docs`)                  | push `main` (src/README/pkg/jsdoc), dispatch        | Build JSDoc and deploy GitHub Pages                                    |
| `publish.yml` (`Publish Release`)     | push `main` matching `chore(release): v*`, dispatch | `npm publish --provenance`, tag, GitHub release                        |
| `release.yml` (`Prepare Release`)     | dispatch                                            | Semver bump + docs + `release/vX.Y.Z` PR                               |
| `update.yml` (`Update`)               | weekly (Sun 12:00 UTC), dispatch                    | Detect new WhatsApp Web build, open update PR                          |
| `scorecard.yml` (`OpenSSF Scorecard`) | weekly + push `main`                                | Supply-chain score                                                     |

### The CI trap that cost a merge

A **matrix appends its values to the job name**. The branch-protection required
context is exactly `Lint and format`; adding `matrix.node-version` renamed the
check to `Lint and format (Node 22.22.1)` and left the PR permanently "1 required
check pending". The current design keeps `name: Lint and format` and reads the
Node version from a job-level `NODE_VERSION` env var, while a second,
non-required job (`Lint and format (Node 24)`) reuses the same steps through a
YAML anchor.

If you change CI job names, update branch protection in the same maintenance
window or you will block every PR.

### Supply-chain conventions

- All actions are pinned to full commit SHAs with a version comment.
- Workflows run with `permissions: read-all` at the top and grant the minimum
  per job.
- `actions/upload-pages-artifact` is intentionally not used because it pulls
  `upload-artifact` by tag; `pages.yml` archives and uploads directly.
- `npm ci --ignore-scripts --no-audit --no-fund` is the CI install command.
- `publish.yml` uses npm provenance (`id-token: write`) — trusted publishing
  must be configured on npm before the first real release.

---

## 10. Release process

1. Merge reviewed work into `main`; CI must be green.
2. Run **Prepare Release** (`release.yml`) with `patch`/`minor`/`major`.
   It runs `npm version <type> --no-git-tag-version`, regenerates `docs/`, and
   opens `release/vX.Y.Z` with `chore(release): vX.Y.Z`.
3. Review the version diff and the regenerated docs. Never hand-edit the version
   or tags in a feature PR; release notes are generated from the commits.
4. Merge the release PR. `publish.yml` sees the `chore(release): v` commit,
   publishes with provenance, pushes `vX.Y.Z`, and creates the GitHub release
   with generated notes.
5. Verify npm, the tag, and the release page.

**Current tag caveat:** the repo carries 130 tags from the imported upstream
history (`v1.8.x` … `v1.34.8`, `v2.0.0-alpha.0`); every sampled tag points at the
upstream `whatsapp-web.js` package name, not this one. The first real release
will create `v1.0.1`/`v1.1.0` from the current `1.0.0` base — confirm that is
intended before publishing.

Breaking changes (for example the Node 22 floor in `#880`) belong in a major
release with a migration note, per `GOVERNANCE.md`.

---

## 11. Contributing and review

### Commits

`commitlint.config.js` extends `@commitlint/config-conventional` with:

- header ≤ **72** characters,
- type must be one of `feat`, `fix`, `docs`, `style`, `refactor`, `perf`,
  `test`, `build`, `ci`, `chore`, `types`, `revert`, `infra`,
- body/footer lines ≤ 100 (config-conventional default),
- breaking changes use `!` **and** a `BREAKING CHANGE:` footer.

Format: `<type>(<scope>): <outcome>` — describe the outcome, not the file.

### Local hooks

Hooks are installed by `husky` (`prepare` is skipped under CI). The
`lint-staged` config is:

```json
{
    "*": "prettier --ignore-unknown --write",
    "*.{js,ts}": "eslint --fix",
    "src/**/*.{js,ts}": "eslint --fix",
    "tests/**/*.{js,ts}": "eslint --fix"
}
```

`pre-commit` runs `lint-staged`; `commit-msg` lowercases the type with `sed`
and then runs `npx --no-install commitlint --edit`. If a hook rewrites files,
re-stage them before retrying.

### Pull requests

Use `.github/PULL_REQUEST_TEMPLATE.md`: description, linked issues, **what was
tested + environment**, change type, checklist. A compatibility PR must record:

- machine OS, phone OS, library version,
- `await client.getWWebVersion()`,
- browser type/version,
- the exact scenario and the before/after behavior.

Review targets: five business days for a first response. `CODEOWNERS` assigns
everything to `@Omix01`.

### Governance

Lazy consensus: proposals stay open **5 business days** for user-visible API
changes; a blocking objection must cite compatibility, security, maintenance
cost, or user impact. Maintainers decide when consensus fails. A maintainer
loses access after 6 months of inactivity. Full text: `GOVERNANCE.md`.

---

## 12. Security and privacy

- Report vulnerabilities privately:
  <https://github.com/Omix01/whatsapp-web-next/security/advisories/new>.
  Acknowledgement target: 3 business days. Never open a public issue with
  exploit details.
- Session material lives in `.wwebjs_auth/` (ignored). CI and tests must never
  upload it. `SECURITY.md` lists QR codes, phone numbers, and session files as
  sensitive.
- `index.d.ts` uses a local permissive `RequestInit` type instead of importing
  from `node-fetch`; do not reintroduce a dependency just for a type.
- Keep `dependency-review`, CodeQL, and Scorecard enabled. A new dependency with
  a known advisory is a review blocker unless the advisory is documented and
  unavoidable.
- Diagnostics in issues: redact identifiers before posting. Booleans and shapes
  are enough to triage almost everything.

---

## 13. Known state, debt, and deliberate oddities

1. **`docs/` is committed generated HTML.** It still contains pages for modules
   that no longer exist (for example `LegacySessionAuth.html`) and references to
   the removed `node-fetch`. It is regenerated by `pages.yml` on `main`, and
   `release.yml` regenerates it again. Do not hand-edit `docs/`.
2. **`package-lock.json` is listed in `.gitignore` yet is tracked.** Ignore rules
   do not affect tracked files, so lockfile edits still show up; keep it tracked
   and commit it with dependency PRs, because CI's `npm ci` depends on it.
3. **The tags look like releases of this package but are not.** They come from
   the imported upstream history; do not assume `v1.34.8` is this package's
   release. See `§10`.
4. **The npm package name may not be published** (registry returned 404 on
   2026-12-09). Verify before linking users to npm.
5. **3 moderate advisories remain** in the archiver chain by choice; the audit
   "fix" is a downgrade that makes the tree worse.
6. **Catalog product creation is intentionally unsupported.** Reads go through
   `Product.getData()` → `WAWebBizProductCatalogBridge.queryProduct` →
   `ProductMetadata`. Writes (`addProduct`/`editProduct`/`deleteProducts`,
   `WAWebBizCatalogAddProductJob`) need a live business account and a captured
   native payload; shipping an unvalidated write is out of scope. Issue #742 was
   closed with this reasoning.
7. **Buttons and lists are deprecated by WhatsApp.** They remain in the API for
   backward compatibility but may not render for recipients.
8. **Communities are incomplete.** Tracked in `ROADMAP.md` "Next".
9. **`eslint.config.mjs` still names its ruleset `whatsapp-web.js/default/rules`**
   — cosmetic leftover from the fork; safe to rename, no behavioral impact.
10. **`DefaultOptions.authTimeoutMs` and `qrMaxRetries` are `0`.** `inject()`
    resolves the timeout with `this.options.authTimeoutMs || 30000`, so `0` means
    "use the 30 s fallback", not "no timeout"; `qrMaxRetries > 0` is what enables
    the retry counter. Read the call site before changing either value.
11. **The injected bridge depends on Meta's internal module names.** A WhatsApp
    Web release can rename `WAWeb…` modules at any time. Guard optional lookups;
    never assume a module exists.
12. **`package.json` version is `1.0.0` while upstream tags reach `v2.0.0-alpha.0`.**
    That is expected given the imported history, but confusing on first read.

---

## 14. Troubleshooting matrix

| Symptom                                  | First check                                                                                                 |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `auth timeout` in `inject()`             | Is WhatsApp Web loading at all? Increase `authTimeoutMs`; check the pinned `webVersion` and network/proxy   |
| QR event never fires                     | Existing session in `.wwebjs_auth/` for that `clientId`; delete it or use a new id                          |
| `Cannot find module 'archiver'`          | Optional dependency not installed; `npm install archiver` or avoid `RemoteAuth`                             |
| `require() of ES Module … not supported` | Running Node < 22.22.1; check `node -v` and the `engines` floor                                             |
| Media download fails                     | Global `fetch` reachable? Custom `RequestInit` options are passed through; check proxy/TLS                  |
| Video send fails                         | Known codec limitation; README requires Google Chrome                                                       |
| PR stuck on "1 required check pending"   | Job name drifted from the required context `Lint and format` (§9)                                           |
| `npm audit` wants a downgrade            | Expected for archiver; read the advisory chain before applying                                              |
| Browser fails to launch                  | Puppeteer's cached Chrome is missing/partial; recovery should find a system Chrome, or set `executablePath` |
| Contact lookup returns `null`            | Expected for stale ids after the `#880` hardening; do not "fix" it into a throw                             |

---

## 15. Roadmap and next actions

From `ROADMAP.md`:

- **Now:** compatibility green (weekly version check), easy contributions
  (templates, fast CI, 5-day review target), supply-chain hardening, accurate
  first-run docs.
- **Next:** communities support, audit `index.d.ts` against the runtime API and
  add type tests, expand unit coverage for message serialization / media / auth,
  migration notes from `whatsapp-web.js`, publish generated docs from CI.
- **Later:** plugin hooks, opt-in observability, cold-start and throughput
  profiling.

Concrete next moves that need no permission:

1. Add a type-level test that compiles `index.d.ts` against a few usage
   snippets (catches drift without a live session).
2. Extend `tests/unit/client-contacts.js` to cover `getContactLidAndPhone` and
   `getContactDeviceCount` failure paths.
3. Add a unit test for `RemoteAuth`'s `createZipArchive()` fallback branch.
4. Rename the ESLint ruleset key and delete the stale docs pages as part of the
   next docs regeneration.
5. Re-evaluate archiver when `readdir-glob`/`minimatch` ship fixes.

Blocked on a human with a live account:

- validating catalog write APIs (#742 reasoning),
- confirming a real release: npm trusted publishing, first tag, publish run,
- running the live integration suite against a new WhatsApp Web build.

---

## 16. Key files cheat sheet

| File                               | Why you will open it                                    |
| ---------------------------------- | ------------------------------------------------------- |
| `src/Client.js`                    | Every public method and the lifecycle                   |
| `src/util/Injected/Utils.js`       | Browser-side bridge; most compatibility fixes land here |
| `src/util/Constants.js`            | `DefaultOptions`, `Events`, `Status`, pinned WA version |
| `src/util/Puppeteer.js`            | Launch args, browser recovery                           |
| `src/structures/Contact.js`        | Contact fields, business flags, profile/chat helpers    |
| `src/structures/Message.js`        | Message serialization, media, replies, reactions        |
| `src/authStrategies/RemoteAuth.js` | Session zip/upload flow, archiver 8 interop             |
| `src/webCache/*`                   | Version HTML caching and `fetch` usage                  |
| `index.d.ts`                       | Public contract                                         |
| `index.js`                         | Export surface                                          |
| `tests/unit/injected-utils.js`     | Pattern for testing page code without a browser         |
| `.github/workflows/ci.yml`         | Required checks and the job-name trap                   |
| `commitlint.config.js`             | Commit rules enforced by hooks                          |
| `GOVERNANCE.md`                    | Who decides what, and how fast                          |

---

## 17. Glossary

| Term                  | Meaning                                                                      |
| --------------------- | ---------------------------------------------------------------------------- |
| **WWebJS**            | The injected `window.WWebJS` bridge namespace                                |
| **LID**               | WhatsApp's linked-ID form for an account; may not equal the phone-number JID |
| **PN / JID**          | Phone-number based WhatsApp identifier (`…@c.us` / `…@s.whatsapp.net`)       |
| **Model**             | A raw WhatsApp Web object returned by an internal module                     |
| **Structure**         | The public class this library returns (`Message`, `Chat`, …)                 |
| **Injection**         | Evaluating bridge code inside the WhatsApp Web page                          |
| **Web version cache** | Saved HTML of a specific WhatsApp Web build                                  |
| **Required context**  | The exact status-check name branch protection waits for                      |
| **Lazy consensus**    | Governance rule: silence for 5 business days means acceptance                |

---

_Maintained alongside the code. If you change behavior covered here, change this
file in the same PR._
