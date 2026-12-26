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

## How the pieces fit

```text
Your Node.js app
   │
   ▼
Client (whatsapp-web.js-compatible API, auth, session, lifecycle)
   │
   ├── WWebJS bridge (window.WWebJS)        ← current release
   └── wa-js facade (client.wpp)            ← planned engine layer
   │
   ▼
Puppeteer-managed Chrome → WhatsApp Web
```

- **Today:** the library injects the `window.WWebJS` bridge into WhatsApp Web
  and exposes the familiar `Client` + structures API.
- **Planned:** a pinned `@wppconnect/wa-js` bundle is injected into the same
  page and exposed as `client.wpp.*` through one serialized write queue and one
  owner of the browser lifecycle. See [Migrate from wa-js](/migrate/wa-js).

The facade is not shipped in v1.0.0 yet; pages that describe planned behavior
say so explicitly.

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
