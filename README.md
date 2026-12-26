<div align="center">

# whatsapp-web-next

**A maintained, drop-in `whatsapp-web.js`-compatible client for Node.js — with honest migration guides and a 17-capability API map for 12 WhatsApp automation projects.**

Continuity for your existing bot, a clear map for every other WhatsApp automation project, and compatibility work you can verify offline.

[![npm](https://img.shields.io/npm/v/whatsapp-web-next.svg)](https://www.npmjs.com/package/whatsapp-web-next)
[![npm downloads](https://img.shields.io/npm/d18m/whatsapp-web-next)](https://www.npmjs.com/package/whatsapp-web-next)
[![CI](https://github.com/Omix01/whatsapp-web-next/actions/workflows/ci.yml/badge.svg)](https://github.com/Omix01/whatsapp-web-next/actions/workflows/ci.yml)
[![Docs](https://img.shields.io/badge/docs-hub-178a57.svg)](https://omix01.github.io/whatsapp-web-next/)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22.22.1-brightgreen.svg)](https://nodejs.org/)

<p>
<picture>
  <source media="(max-width: 700px)" srcset="docs/media/hero-phone.svg">
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/hero-dark.svg">
  <img alt="whatsapp-web-next: one client for every WhatsApp workflow. An animated chat shows an incoming ping answered with pong." src="docs/media/hero-light.svg" width="100%">
</picture>
</p>

[Get started](https://omix01.github.io/whatsapp-web-next/guide/) · [Why whatsapp-web-next](#why-whatsapp-web-next) · [12-second tour](#the-12-second-tour) · [Migrate your project](#migrate-from-your-current-project) · [API coverage](https://omix01.github.io/whatsapp-web-next/ecosystem/) · [Docs hub](https://omix01.github.io/whatsapp-web-next/) · [API reference](https://omix01.github.io/whatsapp-web-next/api/)

<p>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/tour-dark.gif">
  <img alt="12-second animated tour of whatsapp-web-next: keep whatsapp-web.js code, 12 projects in three honest tiers, a 17-capability API map with 114 mapped cells and 90 gaps, named profiles with a clean lifecycle, read-only auto-heal with automation off, and an 8-stage offline self-check." src="docs/media/tour-light.gif" width="640">
</picture>
</p>

<a href="https://omix01.github.io/whatsapp-web-next/#tour"><strong>▶ Play the interactive 12-second tour</strong></a> — jump between chapters, pause or play, light or dark.

</div>

## Why whatsapp-web-next

- **Your `whatsapp-web.js` bot keeps working.** Same `Client`, structures, events and auth strategies. Change the package name and the import — no rewrite.
- **Every other project gets a straight answer.** Twelve migration guides with honest T1/T2/T3 support tiers, concept mapping tables, before/after examples and explicit non-goals — migration documentation, not fake in-process compatibility across runtimes.
- **Business logic, mapped end to end.** The generated [ecosystem API matrix](https://omix01.github.io/whatsapp-web-next/ecosystem/) covers 17 capabilities across all 12 projects and separates inherited upstream behaviour from what this project adds. Review the gaps before you commit to a rewrite.
- **Multi-account from day one.** `ProfileManager` runs named accounts side by side on the existing `LocalAuth` `session-<name>` layout, with stale-lock cleanup and one-live-client guards so profiles do not collide in a process.
- **Compatibility work in the open.** The repo ships an experimental, unit-tested auto-heal toolkit: read-only probe, R1–R6 classifier, fingerprinted plan validation, allowlisted apply and overlay registry. Scheduled automation is designed but not active yet.
- **Proof you can run offline.** `npm run self-check` runs syntax checks, lint/format, type tests, leak-checked unit tests, compatibility tests, docs consistency checks and the full VitePress build.
- **Small, reviewed releases.** Clear changelogs, a public roadmap and issue triage — no sweeping rewrites without prior discussion.

## The 12-second tour

Six chapters, two seconds each — the whole project at a glance. Let the GIF above loop, or [open the interactive tour](https://omix01.github.io/whatsapp-web-next/#tour) to pick a chapter.

| #   | Chapter                             | What you learn in two seconds                                                                                                                                                                                                                                           |
| --- | ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Drop-in continuity**              | Change the package name and the import in your `whatsapp-web.js` code: `Client`, structures, events and auth strategies stay the same. It is the only drop-in path today.                                                                                               |
| 2   | **12 projects, three honest tiers** | T1 works today (`whatsapp-web.js` native; `wa-js` opt-in facade). T2 is a guide + mapping for a real rewrite. T3 is concept or interop only — no in-process compatibility, and the HTTP gateway is planned, not shipped.                                                |
| 3   | **One ecosystem API map**           | Generated from `compat/ecosystem-api.json`: 17 capabilities × 12 projects = 204 cells, 114 mapped and 90 open gaps, with upstream vs added provenance. A gap means not mapped in this matrix — not proof a feature is missing upstream.                                 |
| 4   | **Named profiles, clean lifecycle** | `ProfileManager` runs named accounts side by side on the `session-<name>` layout, clears stale locks, guards one live client per profile (`PROFILE_IN_USE` / `PROFILE_LOCKED`), keeps `initialize()` single-flight and releases everything on `destroy()` / `logout()`. |
| 5   | **Read-only auto-heal**             | Probe, R1–R6 classifier, fingerprinted plan validation, allowlisted apply and overlay registry live in `tools/compat/`. Scheduled automation is **OFF** and nothing auto-merges.                                                                                        |
| 6   | **Proof you can run offline**       | `npm run self-check` runs all 8 stages — syntax, lint + format, types, leak-checked unit tests, compat tests, docs check, compat check and the docs build — without network access.                                                                                     |

Prefer the GIFs? [light](docs/media/tour-light.gif) · [dark](docs/media/tour-dark.gif). They are generated from code, never hand-edited; see [`docs/media/README.md`](docs/media/README.md).

## Will my project work out of the box?

**Only `whatsapp-web.js` code is drop-in today.** Change the package name and the import, and the `Client`, structures, events and auth strategies stay the same.

- **wa-js:** the opt-in `client.wpp` facade is wired into `Client` behind `options.wpp.enabled: true` (default `false`). It injects a SHA-256/SHA-512 verified, vendored `@wppconnect/wa-js@4.4.3` bundle through a version-gated page bridge. It is unit-tested offline and was live-validated on WhatsApp Web `2.3000.1060839729` on 2026-12-26 (loader and read paths, self-chat text send through both `client.sendMessage()` and `client.wpp.chat.sendTextMessage()`, native `chat.new_message` delivery, `getChats`/`getState`, page reload re-injection, and pre-auth QR event with typed `WPP_UNAVAILABLE`). Media/reaction sends, canonical and pairing-event WPP fallbacks, failure-driven rollback and non-Windows platforms are still pending. Any loader or bridge failure leaves wwebjs working.
- **Baileys, open-wa, WaSP, camouchat-whatsapp (T2):** migration guides and mapping tables, not adapters. Expect a real rewrite to the `whatsapp-web.js`-style API.
- **whatsmeow, astra-engine, aiowapy, waSocket, OpenWA, whatsmeow_flutter_bridge (T3):** different runtimes or HTTP gateways. These are concept maps and interop routes; there is no in-process compatibility and the HTTP gateway is not shipped yet.
- **Bringing code from another project into this repo:** it will not run unchanged. Port it behind the `Client` API and check the upstream licence first, because several projects are copyleft or unverified. The migration hub documents the mapping; it does not execute another project's SDK.

## Quick start

**Node.js `v22.22.1` or higher is required.** Node 22 is the oldest line that loads the ESM-only dependency majors this package now ships with.

The quick start below uses the only API shipped today: the `whatsapp-web.js`-compatible `Client`.

```sh
npm install whatsapp-web-next
# or
yarn add whatsapp-web-next
# or
pnpm add whatsapp-web-next
```

```js
const { Client } = require('whatsapp-web-next');
const qrcode = require('qrcode-terminal');

const client = new Client();

client.on('qr', (qr) => {
    qrcode.generate(qr, { small: true });
});

client.on('ready', () => {
    console.log('Client is ready!');
});

client.on('message', async (msg) => {
    if (msg.body === '!ping') {
        await msg.reply('pong');
    }
});

client.initialize();
```

More usage patterns live in [`examples/`](examples/README.md), including the full event and command example [`examples/example.js`](examples/example.js). For session persistence, see the authentication strategies in [`src/authStrategies`](src/authStrategies).

### Install directly from GitHub

Use this if you need unreleased changes or the npm package is not yet available for your registry:

```sh
npm install github:Omix01/whatsapp-web-next
# pin a tag or commit for reproducible builds
npm install github:Omix01/whatsapp-web-next#v1.0.0
```

### Browser availability

The client launches the Chrome build that Puppeteer installs. If that build is missing or only partially extracted, the client first launches an installed Chrome, Chromium, Edge or Brave (or `CHROME_PATH`/`CHROME_BIN` when set), and only re-downloads the pinned build when no system browser exists. Control this through `puppeteer`:

```js
new Client({
    puppeteer: {
        // Disable the automatic recovery and fail fast instead.
        repairMissingBrowser: false,
        // Or point at a specific browser yourself.
        // executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    },
});
```

By default the client does not override the browser's User-Agent (`options.userAgent` is `false`), so `navigator.userAgent`, Client Hints and the Worker realm stay consistent with the installed browser. Pass a string only when a site explicitly requires one. The launcher also keeps Chrome's default history-state rate limit by ignoring Puppeteer's `--disable-ipc-flooding-protection` flag; custom `ignoreDefaultArgs` arrays are merged with it unless set to `true`. For a regular headed browser, set `puppeteer: { headless: false }`.

### Lifecycle and cleanup

`client.initialize()` is single-flight: a second call rejects while initialization
is still running, and a connected client must call `destroy()` or `logout()`
before initializing again. If initialization fails after the browser launches,
the client closes the browser, destroys the auth strategy, detaches page
listeners and releases its profile claim before rethrowing the error.

Call `client.destroy()` or `client.logout()` when finished. Both clear timers,
detach page listeners, abort a pending injection, dispose the optional wa-js
bridge and release the profile claim, so the same `Client` can be initialized
again. Re-injection reuses per-page binding checks instead of re-querying every
callback on each navigation.

## Multiple accounts and browser profiles

Use `ProfileManager` to run several WhatsApp accounts side by side, each in its
own Chrome `userDataDir`:

```js
const { ProfileManager } = require('whatsapp-web-next');

const profiles = new ProfileManager({ root: './.wwebjs_auth' });
const personal = profiles.client('personal');
const work = profiles.client('work', { puppeteer: { headless: false } });

await personal.initialize();
await work.initialize();
// Keep each client alive; call destroy() when done.
```

Each name maps to `<root>/session-<name>`, the same layout as
`LocalAuth({ dataPath: root, clientId: name })`, so existing sessions keep
working. `profiles.list()`, `get(name)`, `create(name)` and `remove(name)` manage
profiles; `profiles.auth(name)` returns a bound `LocalAuth` strategy and
`profiles.cleanupLocks(name)` clears stale Chromium lock files. Only one live
client per profile is allowed in a process: a second client rejects with
`PROFILE_IN_USE`, and `remove()` refuses to delete an in-use profile. Before
launch, stale Chromium lock files are cleared automatically; a lock held by a
live process on the same host rejects with `PROFILE_LOCKED`. Call
`client.destroy()` or `client.logout()` to release the profile.

## Migrate from your current project

Each project gets a support tier, a migration guide, a business-logic API mapping and explicit non-goals. **Only `whatsapp-web.js` is drop-in today** — [see the fit for every project](#will-my-project-work-out-of-the-box). Full matrix, provenance and auto-generated gap review: **[Ecosystem API coverage](https://omix01.github.io/whatsapp-web-next/ecosystem/)**.

<!-- ecosystem:start -->

- **T1 — Native / Facade:** [whatsapp-web.js](https://omix01.github.io/whatsapp-web-next/migrate/whatsapp-web-js.html) (drop-in today) · [wa-js](https://omix01.github.io/whatsapp-web-next/migrate/wa-js.html) (opt-in facade — live-validated reads + self-chat text send; fallbacks pending)
- **T2 — Migration guide + mapping:** [Baileys](https://omix01.github.io/whatsapp-web-next/migrate/baileys.html) · [open-wa](https://omix01.github.io/whatsapp-web-next/migrate/open-wa.html) · [WaSP](https://omix01.github.io/whatsapp-web-next/migrate/wasp.html) · [camouchat-whatsapp](https://omix01.github.io/whatsapp-web-next/migrate/camouchat-whatsapp.html)
- **T3 — Guide + interop route:** [whatsmeow](https://omix01.github.io/whatsapp-web-next/migrate/whatsmeow.html) · [astra-engine](https://omix01.github.io/whatsapp-web-next/migrate/astra-engine.html) · [aiowapy](https://omix01.github.io/whatsapp-web-next/migrate/aiowapy.html) · [waSocket](https://omix01.github.io/whatsapp-web-next/migrate/wasocket.html) · [OpenWA](https://omix01.github.io/whatsapp-web-next/migrate/openwa-gateway.html) · [whatsmeow_flutter_bridge](https://omix01.github.io/whatsapp-web-next/migrate/whatsmeow-flutter-bridge.html)

<!-- ecosystem:end -->

**Tiers at a glance:**

- **T1 — Native / Facade:** keeps existing code working after a package rename and at most an import change. Only **whatsapp-web.js** is drop-in today. **wa-js** is an opt-in facade that is unit-tested offline and live-validated on WhatsApp Web `2.3000.1060839729` (reads, self-chat text send via wwebjs and `client.wpp`, native `chat.new_message`, page reload re-injection, pre-auth QR typed error); media/reaction sends, canonical and pairing-event fallbacks, failure-driven rollback and non-Windows platforms are still pending.
- **T2 — Migration guide + mapping:** for Node/JS-adjacent or different-engine projects. Mapping tables, before/after examples and limitations — expect a rewrite.
- **T3 — Guide + interop route:** for different runtimes (Go, Python, Dart) or gateway products. Concept maps and a planned HTTP gateway route; there is no in-process compatibility.

Read [what each tier promises](https://omix01.github.io/whatsapp-web-next/compat/) before migrating.

## What is upstream vs what we added

| Area                                                                            | Status                                                                                                                                                                                                                                                                                                                                            | Where                                                                                                                                 |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `whatsapp-web.js` API, structures, events, auth strategies                      | Shipped — inherited                                                                                                                                                                                                                                                                                                                               | [API reference](https://omix01.github.io/whatsapp-web-next/api/) · [Events](https://omix01.github.io/whatsapp-web-next/compat/events) |
| Migration guides, support tiers, business-logic API matrix                      | Shipped — our addition                                                                                                                                                                                                                                                                                                                            | [Docs hub](https://omix01.github.io/whatsapp-web-next/) · [Ecosystem API](https://omix01.github.io/whatsapp-web-next/ecosystem/)      |
| Read-only auto-heal toolkit, plan validator, overlay registry, `compat:doctor`  | Shipped — tooling in repo (experimental, automation off)                                                                                                                                                                                                                                                                                          | [`tools/compat`](tools/compat/README.md)                                                                                              |
| `client.wpp` wa-js facade (`WaJsLoader`, `WppBridge`, `WppFacade`, `WppErrors`) | Opt-in (`options.wpp.enabled: true`), live-validated on WA Web `2.3000.1060839729` (reads, self-chat text send via wwebjs and `client.wpp`, native `chat.new_message`, reload re-injection, pre-auth QR typed error); fallbacks and failure-driven rollback pending; `ActionQueue` serializes `client.wpp` calls (Client methods not wrapped yet) | [`src/core`](src/core) · [`src/util`](src/util) · [wa-js migration](https://omix01.github.io/whatsapp-web-next/migrate/wa-js.html)    |
| Optional compatibility HTTP gateway, scheduled automation activation            | Planned — not shipped                                                                                                                                                                                                                                                                                                                             | [OpenWA interop](https://omix01.github.io/whatsapp-web-next/migrate/openwa-gateway.html)                                              |

## Compatibility that stays green

<p>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/autoheal-dark.svg">
  <img alt="Auto-heal pipeline: WhatsApp Web changes, a read-only probe, classify R1 to R6, validate a fingerprinted plan and allowlist, then upstream PR or registered temporary override." src="docs/media/autoheal-light.svg" width="100%">
</picture>
</p>

The auto-heal design (ported from wa-js PR #3886) is:

1. **Consume upstream first.** Track WhatsApp Web changes and prefer upstream fixes in `@wppconnect/wa-js` or `wwebjs/whatsapp-web.js` over local patches.
2. **Detect drift read-only.** A probe records binding names, module ids and presence — never chats, numbers or tokens.
3. **Resolve safely.** Prefer an upstream fix; otherwise ship a small, tested, registered override with a fingerprint and retirement condition.
4. **Retire when upstream catches up.** When upstream contains the fix, tests prove the override redundant and it is removed. Nothing auto-merges.

**Toolkit status:** the read-only probe, R1–R6 classifier, fingerprinted plan validator/applier, overlay registry and `compat:doctor` CLI are implemented and tested in [`tools/compat/README.md`](tools/compat/README.md). Scheduled probe, watch, retirement and upstream-radar workflows are templates only and are **not active yet**; there is no auto-merge or auto-retire running today. See [Auto-heal & PR radar](https://omix01.github.io/whatsapp-web-next/contribute/compatibility.html). If you hit a compatibility issue, run `npm run compat:doctor` from a repository clone and open the compatibility report form.

## Documentation

- [Documentation hub](https://omix01.github.io/whatsapp-web-next/) — guides, migration pages for 12 projects, compatibility model
- [Ecosystem API & business-logic coverage](https://omix01.github.io/whatsapp-web-next/ecosystem/) — generated capability matrix, upstream vs added provenance, gap review
- [API reference](https://omix01.github.io/whatsapp-web-next/api/) — generated JSDoc for the Node.js API
- [Compatibility toolkit](tools/compat/README.md) — read-only probe, plan validator and temporary override registry
- [Events](https://omix01.github.io/whatsapp-web-next/compat/events.html) · [Errors](https://omix01.github.io/whatsapp-web-next/compat/errors.html) · [Troubleshooting](https://omix01.github.io/whatsapp-web-next/ops/troubleshooting.html)
- [Roadmap](ROADMAP.md) · [Governance](GOVERNANCE.md) · [Examples][examples]
- [Contributing guide](.github/CONTRIBUTING.md) · [Code of Conduct](.github/CODE_OF_CONDUCT.md) · [Security Policy](.github/SECURITY.md)

## Feature status

<details>
<summary>Full capability table (whatsapp-web.js-compatible surface)</summary>

| Feature                                          | Status                                       |
| ------------------------------------------------ | -------------------------------------------- |
| Multi Device                                     | ✅                                           |
| Send messages                                    | ✅                                           |
| Receive messages                                 | ✅                                           |
| Send media (images/audio/documents)              | ✅                                           |
| Send media (video)                               | ✅ [(requires Google Chrome)][google-chrome] |
| Send stickers                                    | ✅                                           |
| Receive media (images/audio/video/documents)     | ✅                                           |
| Send contact cards                               | ✅                                           |
| Send location                                    | ✅                                           |
| Send buttons                                     | ❌ [(deprecated by WhatsApp)][deprecated]    |
| Send lists                                       | ❌ [(deprecated by WhatsApp)][deprecated]    |
| Receive location                                 | ✅                                           |
| Message replies                                  | ✅                                           |
| Join groups by invite                            | ✅                                           |
| Get invite for group                             | ✅                                           |
| Modify group info (subject, description)         | ✅                                           |
| Modify group settings (send messages, edit info) | ✅                                           |
| Add group participants                           | ✅                                           |
| Kick group participants                          | ✅                                           |
| Promote/demote group participants                | ✅                                           |
| Mention users                                    | ✅                                           |
| Mention groups                                   | ✅                                           |
| Mute/unmute chats                                | ✅                                           |
| Block/unblock contacts                           | ✅                                           |
| Get contact info                                 | ✅                                           |
| Get profile pictures                             | ✅                                           |
| Set user status message                          | ✅                                           |
| React to messages                                | ✅                                           |
| Create polls                                     | ✅                                           |
| Channels                                         | ✅                                           |
| Vote in polls                                    | ✅                                           |
| Communities                                      | 🔜                                           |

</details>

Missing something? Open a [feature request][new-issue].

## Project principles

1. **Compatibility first.** When WhatsApp Web ships a breaking change, fixing the library is the top priority.
2. **Review in the open.** PRs get a clear status, actionable review, and a decision — no silent backlog.
3. **Small, safe releases.** Changes pass CI, are covered by a documented manual test when they touch live WhatsApp behavior, and appear in the release notes. No sweeping rewrites without prior discussion.
4. **Respectful collaboration.** Technical decisions are argued on their merits.

## Contributing

Contributions are welcome — code, tests, documentation, and reproducible bug reports. Start with the [Contributing Guide](.github/CONTRIBUTING.md) and the [Pull Request Template](.github/PULL_REQUEST_TEMPLATE.md).

- Bugs: [open a bug report][new-issue]
- Features and design questions: [start a Discussion][discussions]
- Security-sensitive reports: follow the [Security Policy](.github/SECURITY.md) and use GitHub private vulnerability reporting instead of a public issue.
- Before pushing, run `npm run self-check` (syntax checks, lint/format, types, leak-checked unit tests, compat tests, docs checks and the documentation build).
- Docs and ecosystem mappings: run `npm run docs:check` and `npm run ecosystem:check` before opening a PR.

We aim to triage new issues within **3 business days** and to give every pull request an initial review within **5 business days**.

## Disclaimer

This is an unofficial library. It is not affiliated with, associated with, authorized by, endorsed by, or in any way officially connected with WhatsApp LLC or Meta Platforms, Inc. The official WhatsApp website is [whatsapp.com][whatsapp]. "WhatsApp" and related names, marks, emblems, and images are trademarks of their respective owners.

WhatsApp does not permit unofficial clients or bots on its platform. Using this library may violate WhatsApp's Terms of Service and may result in your account being restricted or banned. Use it at your own risk, and review [`DISCLAIMER.md`](.github/DISCLAIMER.md) before deploying to production.

## Credits & License

`whatsapp-web-next` is derived from [`wwebjs/whatsapp-web.js`][upstream], originally created by Pedro S. Lopez and developed by its contributors. The upstream project is licensed under [Apache-2.0][apache-2.0], and this project preserves the original `LICENSE`, copyright notices, and source-file headers.

- Original work: Copyright 2019 Pedro S. Lopez and whatsapp-web.js contributors
- New modifications: Copyright 2026 Omix01 and whatsapp-web-next contributors
- Derivations and attribution details: [`NOTICE`](NOTICE)

Both the original work and this project's modifications are distributed under the Apache License, Version 2.0. You may obtain a copy of the license at <https://www.apache.org/licenses/LICENSE-2.0>.

Unless required by applicable law or agreed to in writing, software distributed under the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied. See the [`LICENSE`](LICENSE) file for the specific language governing permissions and limitations.

[upstream]: https://github.com/wwebjs/whatsapp-web.js
[issues]: https://github.com/Omix01/whatsapp-web-next/issues
[discussions]: https://github.com/Omix01/whatsapp-web-next/discussions
[releases]: https://github.com/Omix01/whatsapp-web-next/releases
[examples]: https://github.com/Omix01/whatsapp-web-next/tree/main/examples
[new-issue]: https://github.com/Omix01/whatsapp-web-next/issues/new/choose
[google-chrome]: https://github.com/wwebjs/whatsapp-web.js/blob/main/README.md
[deprecated]: https://github.com/wwebjs/whatsapp-web.js/blob/main/README.md
[puppeteer]: https://pptr.dev/
[whatsapp]: https://www.whatsapp.com/
[apache-2.0]: https://www.apache.org/licenses/LICENSE-2.0
