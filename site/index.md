---
layout: home

hero:
    name: whatsapp-web-next
    text: WhatsApp Web for Node.js, with a migration path for every ecosystem
    tagline: Community-maintained, fast compatibility fixes, and honest documentation for 12 WhatsApp automation projects.
    actions:
        - theme: brand
          text: Get started
          link: /guide/
        - theme: alt
          text: Migrate from another project
          link: /migrate/
        - theme: alt
          text: GitHub
          link: https://github.com/Omix01/whatsapp-web-next

features:
    - title: whatsapp-web.js compatible
      details: Same Client, structures, events and auth strategies. Move an existing bot by changing the package name and the import.
    - title: wa-js compatibility facade (planned)
      details: A pinned @wppconnect/wa-js engine behind one client.wpp facade, so wa-js namespaces work without a second browser session.
    - title: Docs for the whole ecosystem
      details: Migration guides, API mapping tables and explicit non-goals for wwebjs, wa-js, Baileys, whatsmeow, open-wa, WaSP, OpenWA and more.
    - title: Built for fast compatibility fixes
      details: Read-only compatibility probing, registered temporary overrides, automatic retirement when upstream ships the fix, and an upstream PR radar.
---

## Pick your current project

| Project                                                                       | Runtime                       | Support level         | Guide                                        |
| ----------------------------------------------------------------------------- | ----------------------------- | --------------------- | -------------------------------------------- |
| [whatsapp-web.js](https://docs.wwebjs.dev/)                                   | Node.js + Puppeteer           | T1 — Native           | [Migrate](/migrate/whatsapp-web-js)          |
| [wa-js](https://wppconnect.io/wa-js/)                                         | Browser bundle (`window.WPP`) | T1 — Facade (planned) | [Migrate](/migrate/wa-js)                    |
| [Baileys](https://baileys.wiki)                                               | Node.js native WebSocket      | T2 — Guide + mapping  | [Migrate](/migrate/baileys)                  |
| [whatsmeow](https://pkg.go.dev/go.mau.fi/whatsmeow)                           | Go                            | T3 — Concept map      | [Migrate](/migrate/whatsmeow)                |
| [open-wa](https://openwa.dev)                                                 | HTTP API + Socket             | T2 — Guide + mapping  | [Migrate](/migrate/open-wa)                  |
| [astra-engine](https://astra-engine.readthedocs.io)                           | Python Playwright             | T3 — Concept map      | [Migrate](/migrate/astra-engine)             |
| [aiowapy](https://yarfer800.github.io/aiowapy)                                | Python native protocol        | T3 — Concept map      | [Migrate](/migrate/aiowapy)                  |
| [waSocket](https://pkg.go.dev/search?q=waSocket)                              | Go                            | T3 — Concept map      | [Migrate](/migrate/wasocket)                 |
| [WaSP](https://github.com/ibrahimrajabli/wasp)                                | Unified API over engines      | T2 — Guide + mapping  | [Migrate](/migrate/wasp)                     |
| [camouchat-whatsapp](https://github.com/CamouChat-Team)                       | Python + WA-JS hybrid         | T2 — Guide + mapping  | [Migrate](/migrate/camouchat-whatsapp)       |
| [OpenWA](https://open-wa.org)                                                 | HTTP API gateway              | T3 — Interop route    | [Migrate](/migrate/openwa-gateway)           |
| [whatsmeow_flutter_bridge](https://pub.dev/packages/whatsmeow_flutter_bridge) | Flutter/Dart FFI bridge       | T3 — Interop route    | [Migrate](/migrate/whatsmeow-flutter-bridge) |

Read the [compatibility model](/compat/) to see what each tier promises — and what it does not.

## Documentation map

- [Getting started](/guide/) — install, first client, how the pieces fit.
- [Migrate from another project](/migrate/) — one page per project, with mapping tables and limits.
- [Compatibility](/compat/) — support matrix, [events](/compat/events) and [errors](/compat/errors).
- [Troubleshooting](/ops/troubleshooting) — first checks for common failures.
- [Auto-heal and upstream PR intake](/contribute/compatibility) — how compatibility fixes are detected, shipped and retired.
- [API reference](/api/) — generated JSDoc for the Node.js API.

## How compatibility stays green

1. **Consume upstream first.** `@wppconnect/wa-js` is updated continuously and remains the source of truth for WhatsApp Web internals.
2. **Detect drift read-only.** A probe records binding names, module ids and presence — never chats, numbers or tokens.
3. **Resolve safely.** Prefer an upstream fix; otherwise ship a small, tested, registered override.
4. **Retire automatically.** When upstream contains the fix, tests prove the override redundant and it is removed.
