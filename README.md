<div align="center">

# whatsapp-web-next

**An actively maintained, community-driven WhatsApp Web client library for Node.js.**

Fast compatibility updates · Transparent roadmap · Responsive PR reviews

[![npm](https://img.shields.io/npm/v/whatsapp-web-next.svg)](https://www.npmjs.com/package/whatsapp-web-next)
[![npm downloads](https://img.shields.io/npm/d18m/whatsapp-web-next)](https://www.npmjs.com/package/whatsapp-web-next)
[![GitHub contributors](https://img.shields.io/github/contributors-anon/Omix01/whatsapp-web-next)](https://github.com/Omix01/whatsapp-web-next/graphs/contributors)
[![API docs](https://img.shields.io/badge/docs-API-blue.svg)](https://omix01.github.io/whatsapp-web-next/)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22.22.1-brightgreen.svg)](https://nodejs.org/)

</div>

## About

`whatsapp-web-next` is an independent, community-maintained evolution of the
[`whatsapp-web.js`][upstream] library. It gives Node.js applications a
high-level API for WhatsApp Web — sending and receiving messages, media,
stickers, polls, reactions, and group operations — by driving WhatsApp Web in a
managed [Puppeteer][puppeteer] browser session.

The project exists to keep the library moving:

- **Fast compatibility fixes** when WhatsApp Web changes its internal client.
- **Timely releases** with clear, human-readable changelogs.
- **Open contribution workflow** — pull requests are reviewed and merged in the
  open, with a published triage and review process.
- **Transparent roadmap** — planned work and known compatibility issues are
  tracked publicly in [Issues][issues] and [Discussions][discussions].
- **Responsive community support** through GitHub Discussions.

## Links

- [Documentation hub][docs] — guides, migration pages for 12 projects, compatibility model
- [API reference](https://omix01.github.io/whatsapp-web-next/api/)
- [Compatibility toolkit](tools/compat/README.md) — read-only probe, plan validator and temporary override registry
- [GitHub repository][repo]
- [Issues][issues] · [Discussions][discussions] · [Releases][releases]
- [Roadmap](ROADMAP.md) · [Governance](GOVERNANCE.md)
- [Examples][examples]
- [Contributing guide](.github/CONTRIBUTING.md) · [Code of Conduct](.github/CODE_OF_CONDUCT.md)
- [Security Policy](.github/SECURITY.md)
- [Changelog][releases]

## Installation

**Node.js `v22.22.1` or higher is required.** Node 22 is the oldest line that
loads the ESM-only dependency majors this package now ships with.

```sh
npm install whatsapp-web-next
# or
yarn add whatsapp-web-next
# or
pnpm add whatsapp-web-next
```

### Install directly from GitHub

Use this if you need unreleased changes or the npm package is not yet available
for your registry:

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

More usage patterns live in [`example.js`][examples]. For session persistence,
see the authentication strategies in [`src/authStrategies`](src/authStrategies).

### Browser availability

The client launches the Chrome build that Puppeteer installs. If that build is
missing or only partially extracted (an interrupted download, a scanner
quarantining files), the client does not fail: it first launches a Chrome that
is already installed on the machine, and only re-downloads the pinned build when
no system browser exists. The behavior can be controlled through `puppeteer`:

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

## Supported features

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

Missing something? Open a [feature request][new-issue].

## Project principles

1. **Compatibility first.** When WhatsApp Web ships a breaking change, fixing
   the library is the top priority.
2. **Review in the open.** PRs get a clear status, actionable review, and a
   decision — no silent backlog.
3. **Small, safe releases.** Changes pass CI, are covered by a documented
   manual test when they touch live WhatsApp behavior, and appear in the release
   notes. No sweeping rewrites without prior discussion.
4. **Respectful collaboration.** Technical decisions are argued on their merits.

## Contributing

Contributions are welcome — code, tests, documentation, and reproducible bug
reports. Start with the [Contributing Guide](.github/CONTRIBUTING.md) and the
[Pull Request Template](.github/PULL_REQUEST_TEMPLATE.md).

- Bugs: [open a bug report][new-issue]
- Features and design questions: [start a Discussion][discussions]
- Security-sensitive reports: follow the [Security Policy](.github/SECURITY.md)
  and use GitHub private vulnerability reporting instead of a public issue.

We aim to triage new issues within **3 business days** and to give every pull
request an initial review within **5 business days**.

## Disclaimer

This is an unofficial library. It is not affiliated with, associated with,
authorized by, endorsed by, or in any way officially connected with WhatsApp
LLC or Meta Platforms, Inc. The official WhatsApp website is
[whatsapp.com][whatsapp]. "WhatsApp" and related names, marks, emblems, and
images are trademarks of their respective owners.

WhatsApp does not permit unofficial clients or bots on its platform. Using this
library may violate WhatsApp's Terms of Service and may result in your account
being restricted or banned. Use it at your own risk, and review
[`DISCLAIMER.md`](.github/DISCLAIMER.md) before deploying to production.

## Credits & License

`whatsapp-web-next` is derived from
[`wwebjs/whatsapp-web.js`][upstream], originally created by Pedro S. Lopez and
developed by its contributors. The upstream project is licensed under
[Apache-2.0][apache-2.0], and this project preserves the original `LICENSE`,
copyright notices, and source-file headers.

- Original work: Copyright 2019 Pedro S. Lopez and whatsapp-web.js contributors
- New modifications: Copyright 2026 Omix01 and whatsapp-web-next contributors
- Derivations and attribution details: [`NOTICE`](NOTICE)

Both the original work and this project's modifications are distributed under
the Apache License, Version 2.0. You may obtain a copy of the license at
<https://www.apache.org/licenses/LICENSE-2.0>.

Unless required by applicable law or agreed to in writing, software distributed
under the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR
CONDITIONS OF ANY KIND, either express or implied. See the [`LICENSE`](LICENSE)
file for the specific language governing permissions and limitations.

[docs]: https://omix01.github.io/whatsapp-web-next/
[upstream]: https://github.com/wwebjs/whatsapp-web.js
[repo]: https://github.com/Omix01/whatsapp-web-next
[issues]: https://github.com/Omix01/whatsapp-web-next/issues
[discussions]: https://github.com/Omix01/whatsapp-web-next/discussions
[releases]: https://github.com/Omix01/whatsapp-web-next/releases
[examples]: https://github.com/Omix01/whatsapp-web-next/blob/main/example.js
[new-issue]: https://github.com/Omix01/whatsapp-web-next/issues/new/choose
[google-chrome]: https://github.com/wwebjs/whatsapp-web.js/blob/main/README.md
[deprecated]: https://github.com/wwebjs/whatsapp-web.js/blob/main/README.md
[puppeteer]: https://pptr.dev/
[whatsapp]: https://www.whatsapp.com/
[apache-2.0]: https://www.apache.org/licenses/LICENSE-2.0
