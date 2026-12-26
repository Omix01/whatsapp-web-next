# Getting started

`whatsapp-web-next` is an independent, community-maintained evolution of
[`whatsapp-web.js`](https://github.com/wwebjs/whatsapp-web.js). It gives Node.js
applications a high-level API for WhatsApp Web by driving WhatsApp Web in a
Puppeteer-managed browser session.

- **Runtime:** Node.js `>= 22.22.1`
- **Browser:** Puppeteer-managed Chrome (automatic recovery when the cached
  browser is missing; see [Troubleshooting](/ops/troubleshooting))
- **License:** Apache-2.0
- **Not affiliated with WhatsApp or Meta**

## Install

```sh
npm install whatsapp-web-next
# or
yarn add whatsapp-web-next
# or
pnpm add whatsapp-web-next
```

Install directly from GitHub when you need unreleased changes:

```sh
npm install github:Omix01/whatsapp-web-next
# pin a tag or commit for reproducible builds
npm install github:Omix01/whatsapp-web-next#v1.0.0
```

## Quick start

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

Sessions are persisted with an auth strategy: `LocalAuth` (filesystem),
`RemoteAuth` (remote store, requires the optional `archiver` dependency) or
`NoAuth`.

### Lifecycle and cleanup

`client.initialize()` is single-flight: a second call rejects while
initialization is still running, and a connected client must call `destroy()`
or `logout()` before initializing again. If initialization fails after the
browser launches, the client closes the browser, destroys the auth strategy,
detaches page listeners and releases its profile claim before rethrowing the
error.

Call `client.destroy()` or `client.logout()` when finished. Both clear timers,
detach page listeners, abort a pending injection, dispose the optional wa-js
bridge and release the profile claim, so the same `Client` can be initialized
again. Re-injection reuses per-page binding checks instead of re-querying every
callback on each navigation.

## Multiple accounts and profiles

`ProfileManager` runs several accounts side by side, each in its own Chrome
profile:

```js
const { ProfileManager } = require('whatsapp-web-next');

const profiles = new ProfileManager(); // root defaults to ./.wwebjs_auth
const first = profiles.client('personal');
const second = profiles.client('work');

await first.initialize();
await second.initialize();
```

Profiles use the `session-<name>` directories already used by `LocalAuth`, so
existing sessions keep working, and can be inspected with `profiles.list()`.
Only one live client per profile is allowed in a process (`PROFILE_IN_USE`);
stale Chromium lock files are cleared before launch, while a live host lock
rejects with `PROFILE_LOCKED`. Call `client.destroy()` or `client.logout()` to
release the profile. See [Troubleshooting](/ops/troubleshooting) for recovery.

## How the pieces fit

```text
Your Node.js app
   │
   ▼
Client (whatsapp-web.js-compatible API, auth, session, lifecycle)
   │
   ├── WWebJS bridge (window.WWebJS)        ← shipped, default path
   └── wa-js facade (client.wpp)            ← opt-in: options.wpp.enabled: true
   │
   ▼
Puppeteer-managed Chrome → WhatsApp Web
```

- **Default path:** the library injects the `window.WWebJS` bridge into
  WhatsApp Web and exposes the familiar `Client` + structures API.
- **Opt-in engine:** `client.wpp` always exists, but `options.wpp.enabled`
  defaults to `false`. When enabled, a verified vendored
  `@wppconnect/wa-js@4.4.3` bundle is injected into the same page behind a
  version-gated loader and page bridge. Any loader or bridge failure leaves
  `client.wpp.isAvailable === false` and keeps the wwebjs path working. See
  [Migrate from wa-js](/migrate/wa-js).

```js
const client = new Client({
    wpp: { enabled: true },
});
```

The wa-js path is unit-tested offline and was live-validated on WhatsApp Web
`2.3000.1060839729` on 2026-12-26 (reads, self-chat text send via wwebjs and
`client.wpp`, native `chat.new_message`, reload re-injection and pre-auth QR
typed error); media/reaction sends, canonical and pairing-event fallbacks,
failure-driven rollback and non-Windows platforms are still pending. Pages that
describe planned behavior say so explicitly.

## Feature status

| Feature                                          | Status                                   |
| ------------------------------------------------ | ---------------------------------------- |
| Multi Device                                     | Supported                                |
| Send and receive messages                        | Supported                                |
| Send and receive media (images/audio/documents)  | Supported                                |
| Send media (video)                               | Supported (requires Google Chrome)       |
| Send stickers                                    | Supported                                |
| Send contact cards, location                     | Supported                                |
| Send buttons and lists                           | Deprecated by WhatsApp                   |
| Message replies, reactions, polls                | Supported                                |
| Poll votes, channels                             | Supported                                |
| Group management (invite, join, settings, admin) | Supported                                |
| Communities                                      | Incomplete — tracked in the roadmap      |
| Catalog writes                                   | Not guaranteed — check open issues first |

Missing something? Open a
[feature request](https://github.com/Omix01/whatsapp-web-next/issues/new/choose).

## Next steps

- [Compatibility model](/compat/) — what T1/T2/T3 mean.
- [Migrate](/migrate/) — moving from another project.
- [Troubleshooting](/ops/troubleshooting) — first checks for common failures.
- [API reference](/api/) — generated from source.
- [README](https://github.com/Omix01/whatsapp-web-next#readme) — full project
  documentation, principles and governance links.
