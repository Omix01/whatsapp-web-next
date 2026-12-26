# Migrate from another project

Every guide follows the same shape: what carries over, what does not, a mapping
table, limitations and a verification checklist. Read
[what each support tier promises](/compat/) first. For capability-by-capability
coverage across all 12 projects, see [Ecosystem API coverage](/ecosystem/).

| Project                  | Runtime                       | Tier                 | Guide                                        | Upstream docs                                                 |
| ------------------------ | ----------------------------- | -------------------- | -------------------------------------------- | ------------------------------------------------------------- |
| whatsapp-web.js          | Node.js + Puppeteer           | T1 — Native          | [Migrate](/migrate/whatsapp-web-js)          | [docs.wwebjs.dev](https://docs.wwebjs.dev/)                   |
| wa-js                    | Browser bundle (`window.WPP`) | T1 — Facade (opt-in) | [Migrate](/migrate/wa-js)                    | [wppconnect.io/wa-js](https://wppconnect.io/wa-js/)           |
| Baileys                  | Node.js native WebSocket      | T2 — Guide + mapping | [Migrate](/migrate/baileys)                  | [baileys.wiki](https://baileys.wiki)                          |
| whatsmeow                | Go                            | T3 — Concept map     | [Migrate](/migrate/whatsmeow)                | [pkg.go.dev](https://pkg.go.dev/go.mau.fi/whatsmeow)          |
| open-wa                  | HTTP API + Socket             | T2 — Guide + mapping | [Migrate](/migrate/open-wa)                  | [openwa.dev](https://openwa.dev)                              |
| astra-engine             | Python Playwright             | T3 — Concept map     | [Migrate](/migrate/astra-engine)             | [astra-engine docs](https://astra-engine.readthedocs.io)      |
| aiowapy                  | Python native protocol        | T3 — Concept map     | [Migrate](/migrate/aiowapy)                  | [aiowapy docs](https://aiowapy.github.io/aiowapy/)            |
| waSocket                 | Go                            | T3 — Concept map     | [Migrate](/migrate/wasocket)                 | [pkg.go.dev](https://pkg.go.dev/search?q=waSocket)            |
| WaSP                     | Unified API over engines      | T2 — Guide + mapping | [Migrate](/migrate/wasp)                     | [ibrahimrajabli/wasp](https://github.com/ibrahimrajabli/wasp) |
| camouchat-whatsapp       | Python + WA-JS hybrid         | T2 — Guide + mapping | [Migrate](/migrate/camouchat-whatsapp)       | [CamouChat-Team](https://github.com/CamouChat-Team)           |
| OpenWA                   | HTTP API gateway              | T3 — Interop route   | [Migrate](/migrate/openwa-gateway)           | [open-wa.org](https://open-wa.org)                            |
| whatsmeow_flutter_bridge | Flutter/Dart FFI bridge       | T3 — Interop route   | [Migrate](/migrate/whatsmeow-flutter-bridge) | [pub.dev](https://pub.dev/packages/whatsmeow_flutter_bridge)  |

Upstream licences in the generated [ecosystem matrix](/ecosystem/) were checked
against each repository or package archive on 2026-12-26. Note that open-wa uses
the source-available H-DNH-1.1 licence and waSocket licences vary by fork; none
of the T2/T3 guides grants code-reuse rights.

## Honest expectations

- **T1** projects are the drop-in tier by design. Only `whatsapp-web.js` is
  drop-in today: change the package name and import. `wa-js` users can opt in to
  the `client.wpp` facade (`options.wpp.enabled: true`, default `false`) and keep
  wa-js namespace names; the integration is unit-tested offline with live
  WhatsApp Web validation still pending.
- **T2** projects are Node/JS-adjacent, but the engine or API shape differs.
  Expect real rewrite work: use the mapping table, then the verification
  checklist.
- **T3** projects run on a different runtime (Go, Python, Dart) or are HTTP
  gateways. `whatsapp-web-next` is a Node.js library and does **not** reimplement
  those runtimes. The guides map concepts and keep the door open for an
  HTTP-gateway interop route once it exists.
- **None of these guides is a runtime adapter.** Code from another project does
  not execute unchanged inside `whatsapp-web-next`; port it to the `Client` API
  using the mapping tables.

If a mapping table entry is missing or wrong for your migration, open a
documentation issue with the call you are porting.

## Bringing code from another project into this repo

There is no mechanism today that runs another project's code unchanged inside
`whatsapp-web-next`. A contribution from another project must fit one of these
paths:

1. **Documentation and mapping (works today):** update the project's migration
   guide and `compat/ecosystem-api.json`, then run `npm run ecosystem:generate`
   and `npm run docs:check`.
2. **Port a capability to the `Client` API (works today):** rewrite the logic
   behind `Client` and its structures, add offline unit tests, and record it in
   the addition ledger. Check the upstream licence first; copyleft or unverified
   licences block copying code.
3. **Runtime adapter or facade (opt-in except native `whatsapp-web.js`):**
   requires an owner, a version gate, offline tests and live validation. The
   `wa-js` `client.wpp` facade is the first adapter: wired into `Client`, opt-in
   behind `options.wpp.enabled: true`, offline-tested and awaiting live WhatsApp
   Web validation. T2 and T3 projects do not get copy-paste adapters.
