# Compatibility model

This hub documents migration and compatibility for 12 projects. Every project
gets a **support tier** so expectations are explicit. The data lives in
`compat/manifest.json` in the repository and is checked in CI against the pages
in this site.

## Tiers

| Tier                     | Promise                                                                                                   | Projects                                                                     |
| ------------------------ | --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| **T1 — Native / Facade** | Existing code keeps working after a package rename and at most an import change.                          | whatsapp-web.js (native), wa-js (`client.wpp` facade, opt-in)                |
| **T2 — Guide + mapping** | Node/JS-adjacent runtime. Mapping tables, before/after examples, limitations and an interop recipe.       | Baileys, open-wa, WaSP, camouchat-whatsapp                                   |
| **T3 — Guide + interop** | Different runtime (Go/Python/Dart) or gateway. Concept map, explicit non-goals, HTTP gateway route later. | whatsmeow, aiowapy, astra-engine, waSocket, OpenWA, whatsmeow_flutter_bridge |

## Support matrix

| Project                  | Runtime                       | Tier | Status          | Guide                                        |
| ------------------------ | ----------------------------- | ---- | --------------- | -------------------------------------------- |
| whatsapp-web.js          | Node.js + Puppeteer           | T1   | Native          | [Migrate](/migrate/whatsapp-web-js)          |
| wa-js                    | Browser bundle (`window.WPP`) | T1   | Facade (opt-in) | [Migrate](/migrate/wa-js)                    |
| Baileys                  | Node.js native WebSocket      | T2   | Guide           | [Migrate](/migrate/baileys)                  |
| whatsmeow                | Go                            | T3   | Guide           | [Migrate](/migrate/whatsmeow)                |
| open-wa                  | HTTP API + Socket             | T2   | Guide           | [Migrate](/migrate/open-wa)                  |
| astra-engine             | Python Playwright             | T3   | Guide           | [Migrate](/migrate/astra-engine)             |
| aiowapy                  | Python native protocol        | T3   | Guide           | [Migrate](/migrate/aiowapy)                  |
| waSocket                 | Go                            | T3   | Guide           | [Migrate](/migrate/wasocket)                 |
| WaSP                     | Unified API over engines      | T2   | Guide           | [Migrate](/migrate/wasp)                     |
| camouchat-whatsapp       | Python + WA-JS hybrid         | T2   | Guide           | [Migrate](/migrate/camouchat-whatsapp)       |
| OpenWA                   | HTTP API gateway              | T3   | Guide           | [Migrate](/migrate/openwa-gateway)           |
| whatsmeow_flutter_bridge | Flutter/Dart FFI bridge       | T3   | Guide           | [Migrate](/migrate/whatsmeow-flutter-bridge) |

## Current engine status

| Layer                                  | Status                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `window.WWebJS` bridge                 | Shipped in v1.0.0                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| whatsapp-web.js-compatible API         | Shipped in v1.0.0                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `client.wpp` / vendored wa-js engine   | Opt-in (`options.wpp.enabled: true`, default `false`), wired into `Client` with `WaJsLoader` + page bridge; unit-tested offline and live-validated on WhatsApp Web `2.3000.1060839729` on 2026-12-26 (reads, self-chat text send via wwebjs and `client.wpp`, native `chat.new_message`, reload re-injection, pre-auth QR typed error); media/reaction sends, canonical and pairing-event fallbacks, failure-driven rollback and non-Windows platforms pending; see [Migrate from wa-js](/migrate/wa-js) |
| Typed error catalog                    | `src/core/WppErrors.js`, exported from the package root and used by `client.wpp`; see [Errors](/compat/errors)                                                                                                                                                                                                                                                                                                                                                                                           |
| Auto-heal toolkit / override registry  | Ported in `tools/compat/` (experimental, no scheduled automation); see [Auto-heal & PR radar](/contribute/compatibility)                                                                                                                                                                                                                                                                                                                                                                                 |
| HTTP gateway (open-wa / OpenWA-shaped) | Optional later phase, not shipped                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

## Explicit non-goals

- In-process compatibility for Go, Python or Dart libraries.
- Reimplementing the WhatsApp native protocol (Noise/Signal) in this repository.
- Multi-engine switching or the WhatsApp Cloud API (official Meta API).
- Anti-ban guarantees or bulk-sending features.
- 1:1 event parity with every upstream library. The canonical contract is the
  31 `Client` events; see [Events](/compat/events).

## Verified vs. planned

This site distinguishes what is verified against the code or upstream docs from
what is a plan:

- **Verified** statements come from the repository source, the pinned
  `whatsapp-web-next` package metadata, or the upstream documentation linked on
  each page.
- **Planned** statements describe the optional HTTP gateway and scheduled
  automation. They are not available in v1.0.0 unless a page says otherwise.
  The compatibility toolkit in `tools/compat/` is experimental and has no
  scheduled automation yet. The opt-in `client.wpp` facade is wired into
  `Client` and unit-tested offline, but live WhatsApp Web validation is still
  pending.

If you find a mismatch between a page and the actual behavior, open an issue on
[GitHub](https://github.com/Omix01/whatsapp-web-next/issu     
