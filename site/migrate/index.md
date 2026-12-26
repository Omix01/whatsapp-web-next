# Migrate from another project

Every guide follows the same shape: what carries over, what does not, a mapping
table, limitations and a verification checklist. Read
[what each support tier promises](/compat/) first. For capability-by-capability
coverage across all 12 projects, see [Ecosystem API coverage](/ecosystem/).

| Project                  | Runtime                       | Tier                  | Guide                                        | Upstream docs                                                 |
| ------------------------ | ----------------------------- | --------------------- | -------------------------------------------- | ------------------------------------------------------------- |
| whatsapp-web.js          | Node.js + Puppeteer           | T1 — Native           | [Migrate](/migrate/whatsapp-web-js)          | [docs.wwebjs.dev](https://docs.wwebjs.dev/)                   |
| wa-js                    | Browser bundle (`window.WPP`) | T1 — Facade (planned) | [Migrate](/migrate/wa-js)                    | [wppconnect.io/wa-js](https://wppconnect.io/wa-js/)           |
| Baileys                  | Node.js native WebSocket      | T2 — Guide + mapping  | [Migrate](/migrate/baileys)                  | [baileys.wiki](https://baileys.wiki)                          |
| whatsmeow                | Go                            | T3 — Concept map      | [Migrate](/migrate/whatsmeow)                | [pkg.go.dev](https://pkg.go.dev/go.mau.fi/whatsmeow)          |
| open-wa                  | HTTP API + Socket             | T2 — Guide + mapping  | [Migrate](/migrate/open-wa)                  | [openwa.dev](https://openwa.dev)                              |
| astra-engine             | Python Playwright             | T3 — Concept map      | [Migrate](/migrate/astra-engine)             | [astra-engine docs](https://astra-engine.readthedocs.io)      |
| aiowapy                  | Python native protocol        | T3 — Concept map      | [Migrate](/migrate/aiowapy)                  | [aiowapy docs](https://yarfer800.github.io/aiowapy)           |
| waSocket                 | Go                            | T3 — Concept map      | [Migrate](/migrate/wasocket)                 | [pkg.go.dev](https://pkg.go.dev/search?q=waSocket)            |
| WaSP                     | Unified API over engines      | T2 — Guide + mapping  | [Migrate](/migrate/wasp)                     | [ibrahimrajabli/wasp](https://github.com/ibrahimrajabli/wasp) |
| camouchat-whatsapp       | Python + WA-JS hybrid         | T2 — Guide + mapping  | [Migrate](/migrate/camouchat-whatsapp)       | [CamouChat-Team](https://github.com/CamouChat-Team)           |
| OpenWA                   | HTTP API gateway              | T3 — Interop route    | [Migrate](/migrate/openwa-gateway)           | [open-wa.org](https://open-wa.org)                            |
| whatsmeow_flutter_bridge | Flutter/Dart FFI bridge       | T3 — Interop route    | [Migrate](/migrate/whatsmeow-flutter-bridge) | [pub.dev](https://pub.dev/packages/whatsmeow_flutter_bridge)  |

## Honest expectations

- **T1** projects keep their existing code. `whatsapp-web.js` users change the
  package name and import; `wa-js` users keep the same namespace names through
  the planned `client.wpp` facade.
- **T2** projects are Node/JS-adjacent, but the engine or API shape differs.
  Expect real rewrite work: use the mapping table, then the verification
  checklist.
- **T3** projects run on a different runtime (Go, Python, Dart) or are HTTP
  gateways. `whatsapp-web-next` is a Node.js library and does **not** reimplement
  those runtimes. The guides map concepts and keep the door open for an
  HTTP-gateway interop route once it exists.

If a mapping table entry is missing or wrong for your migration, open a
documentation issue with the call you are porting.
