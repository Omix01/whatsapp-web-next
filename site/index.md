---
layout: home

hero:
    name: whatsapp-web-next
    text: Keep your whatsapp-web.js code.
    tagline: A maintained, drop-in Client for Node.js — plus honest migration guides, a 17-capability API map and open compatibility work across 12 WhatsApp automation projects. No fake cross-runtime compatibility. Watch the 12-second tour below.
    actions:
        - theme: brand
          text: Get started
          link: /guide/
        - theme: alt
          text: Migrate from another project
          link: /migrate/
        - theme: alt
          text: Ecosystem API
          link: /ecosystem/
        - theme: alt
          text: GitHub
          link: https://github.com/Omix01/whatsapp-web-next

features:
    - icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 3v5M15 3v5"/><path d="M7 8h10v3a5 5 0 0 1-10 0z"/><path d="M12 16v5"/></svg>'
      title: Drop-in continuity
      details: Same Client, structures, events and auth strategies. The only drop-in path today — move an existing whatsapp-web.js bot by changing the package name and the import.
    - icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2.1 4.9-4.9 2.1 2.1-4.9z"/></svg>'
      title: 12-project migration hub
      details: Honest T1/T2/T3 support tiers, concept mapping tables, explicit non-goals and before/after examples. T2 and T3 guides are not runtime adapters.
    - icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/></svg>'
      title: 17-capability API map
      details: A generated business-logic matrix across all 12 projects that separates inherited upstream behaviour from what this project adds — with provenance and gap review.
    - icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 5 6v5.5c0 4.4 3 7.6 7 9.5 4-1.9 7-5.1 7-9.5V6z"/><path d="m9 12 2 2 4-4"/></svg>'
      title: Auto-heal, in the open
      details: Read-only probe, R1-R6 classification, fingerprinted plans, allowlisted apply and an overlay registry — implemented and tested in tools/compat. Scheduled automation is not active yet.
---

<ThreadRule />

## The 12-second tour {#tour}

Six chapters in one 12-second loop — what stays compatible today, what every other project honestly gets, and how the work is proven offline. Let it play, or jump to any chapter.

<ExplainerTour />

| Chapter                             | What it shows                                                                                                                                                                                                                           |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 · Drop-in continuity              | Change the package name and the import in `whatsapp-web.js` code — `Client`, structures, events and auth strategies stay the same.                                                                                                      |
| 2 · 12 projects, three honest tiers | T1 works today (`whatsapp-web.js` native; `wa-js` opt-in facade). T2 is a guide + mapping for a real rewrite. T3 is concept or interop only.                                                                                            |
| 3 · Ecosystem API map               | Generated from `compat/ecosystem-api.json`: 17 capabilities × 12 projects = 204 cells, 114 mapped and 90 open gaps, with upstream vs added provenance. A gap means not mapped in this matrix — not proof a feature is missing upstream. |
| 4 · Profiles and lifecycle          | `ProfileManager` named accounts on the `session-<name>` layout, stale-lock cleanup, `PROFILE_IN_USE` / `PROFILE_LOCKED` guards, single-flight `initialize()` and cleanup on `destroy()` / `logout()`.                                   |
| 5 · Read-only auto-heal             | Probe, R1–R6 classifier, fingerprinted plan validation, allowlisted apply and overlay registry in `tools/compat`. Scheduled automation is **OFF** and nothing auto-merges.                                                              |
| 6 · Offline proof                   | `npm run self-check` runs all 8 stages — syntax, lint + format, types, leak-checked unit tests, compat tests, docs check, compat check and the docs build — without network access.                                                     |

The same loop is committed as generated GIFs (`docs/media/tour-light.gif`, `docs/media/tour-dark.gif`) for README and offline previews.

<ThreadRule />

::: info What works today

- **Drop-in today — only `whatsapp-web.js`:** change the package name and the import. The `Client`, structures, events and auth strategies stay the same.
- **Opt-in, live-validated:** the `client.wpp` facade for `wa-js` (`options.wpp.enabled: true`, default `false`) with a vendored, verified bundle and version-gated page bridge. Live-validated on WhatsApp Web `2.3000.1060839729` on 2026-12-26 (loader and read paths, self-chat text send through both `client.sendMessage()` and `client.wpp.chat.sendTextMessage()`, native `chat.new_message` delivery, `getChats`/`getState`, page reload re-injection, and pre-auth QR event with typed `WPP_UNAVAILABLE`); media/reaction sends, canonical and pairing-event WPP fallbacks, failure-driven rollback and non-Windows platforms are still pending.
- **Guided rewrite:** T2 projects (Baileys, open-wa, WaSP, camouchat-whatsapp) get mapping tables and before/after examples; their code does not run unchanged.
- **Concept or interop only:** T3 projects (different runtimes or gateways) have no in-process compatibility. An HTTP gateway is planned, not shipped.
  :::

## Pick your current project

| Project                                                                       | Runtime                       | Support level        | Guide                                        |
| ----------------------------------------------------------------------------- | ----------------------------- | -------------------- | -------------------------------------------- |
| [whatsapp-web.js](https://docs.wwebjs.dev/)                                   | Node.js + Puppeteer           | T1 — Native          | [Migrate](/migrate/whatsapp-web-js)          |
| [wa-js](https://wppconnect.io/wa-js/)                                         | Browser bundle (`window.WPP`) | T1 — Facade (opt-in) | [Migrate](/migrate/wa-js)                    |
| [Baileys](https://baileys.wiki)                                               | Node.js native WebSocket      | T2 — Guide + mapping | [Migrate](/migrate/baileys)                  |
| [whatsmeow](https://pkg.go.dev/go.mau.fi/whatsmeow)                           | Go                            | T3 — Concept map     | [Migrate](/migrate/whatsmeow)                |
| [open-wa](https://openwa.dev)                                                 | HTTP API + Socket             | T2 — Guide + mapping | [Migrate](/migrate/open-wa)                  |
| [astra-engine](https://astra-engine.readthedocs.io)                           | Python Playwright             | T3 — Concept map     | [Migrate](/migrate/astra-engine)             |
| [aiowapy](https://aiowapy.github.io/aiowapy/)                                 | Python native protocol        | T3 — Concept map     | [Migrate](/migrate/aiowapy)                  |
| [waSocket](https://pkg.go.dev/search?q=waSocket)                              | Go                            | T3 — Concept map     | [Migrate](/migrate/wasocket)                 |
| [WaSP](https://github.com/ibrahimrajabli/wasp)                                | Unified API over engines      | T2 — Guide + mapping | [Migrate](/migrate/wasp)                     |
| [camouchat-whatsapp](https://github.com/CamouChat-Team)                       | Python + WA-JS hybrid         | T2 — Guide + mapping | [Migrate](/migrate/camouchat-whatsapp)       |
| [OpenWA](https://open-wa.org)                                                 | HTTP API gateway              | T3 — Interop route   | [Migrate](/migrate/openwa-gateway)           |
| [whatsmeow_flutter_bridge](https://pub.dev/packages/whatsmeow_flutter_bridge) | Flutter/Dart FFI bridge       | T3 — Interop route   | [Migrate](/migrate/whatsmeow-flutter-bridge) |

<AnimatedPicture name="ecosystem" class="wwn-figure" alt="Twelve WhatsApp automation projects grouped into T1, T2 and T3 support tiers connect to the whatsapp-web-next hub." />

Read the [compatibility model](/compat/) to see what each tier promises — and what it does not. For capability-by-capability coverage, upstream vs added provenance and auto-generated gap review, open [Ecosystem API coverage](/ecosystem/).

<ThreadRule />

## What is upstream vs what we added

| Area                                                                            | Status                                                                                                                                                                                                                                                                                                                                            | Where                                               |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `whatsapp-web.js` API, structures, events and auth strategies                   | Shipped — inherited                                                                                                                                                                                                                                                                                                                               | [API reference](/api/) · [Events](/compat/events)   |
| Migration guides, support tiers, generated business-logic API matrix            | Shipped — our addition                                                                                                                                                                                                                                                                                                                            | [Migrate](/migrate/) · [Ecosystem API](/ecosystem/) |
| Read-only auto-heal toolkit, plan validator, overlay registry, `compat:doctor`  | Shipped — repo tooling (experimental, automation off)                                                                                                                                                                                                                                                                                             | [Auto-heal & PR radar](/contribute/compatibility)   |
| `client.wpp` wa-js facade (`WaJsLoader`, `WppBridge`, `WppFacade`, `WppErrors`) | Opt-in (`options.wpp.enabled: true`), live-validated on WA Web `2.3000.1060839729` (reads, self-chat text send via wwebjs and `client.wpp`, native `chat.new_message`, reload re-injection, pre-auth QR typed error); fallbacks and failure-driven rollback pending; `ActionQueue` serializes `client.wpp` calls (Client methods not wrapped yet) | [wa-js migration](/migrate/wa-js)                   |
| Optional HTTP gateway and scheduled automation activation                       | Planned — not shipped                                                                                                                                                                                                                                                                                                                             | [OpenWA interop](/migrate/openwa-gateway)           |

## Documentation map

- [Getting started](/guide/) — install, first client, how the pieces fit.
- [Migrate from another project](/migrate/) — one page per project, with mapping tables and limits.
- [Ecosystem API coverage](/ecosystem/) — generated business-logic matrix across 12 projects, provenance and gap backlog.
- [Compatibility](/compat/) — support matrix, [events](/compat/events) and [errors](/compat/errors).
- [Troubleshooting](/ops/troubleshooting) — first checks for common failures.
- [Auto-heal and upstream PR intake](/contribute/compatibility) — how compatibility fixes are detected, shipped and retired.
- [API reference](/api/) — generated JSDoc for the Node.js API.

<ThreadRule />

## How compatibility stays green

<AnimatedPicture name="autoheal" class="wwn-figure" alt="Auto-heal pipeline: a travelling highlight scans five steps — WhatsApp Web changes, read-only probe, classify R1 to R6, validate a fingerprinted plan and allowlist, then upstream PR or registered temporary override." />

1. **Consume upstream first.** `@wppconnect/wa-js` is updated continuously and remains the source of truth for WhatsApp Web internals.
2. **Detect drift read-only.** A probe records binding names, module ids and presence — never chats, numbers or tokens.
3. **Resolve safely.** Prefer an upstream fix; otherwise ship a small, tested, registered override.
4. **Retire when upstream catches up.** When upstream contains the fix, tests prove the override redundant and it is removed.

The read-only probe, R1–R6 classifier, fingerprinted plan validation, overlay registry and `compat:doctor` CLI are implemented and tested in `tools/compat/`. Scheduled probe, watch, retirement and upstream-radar workflows are **not active yet**, and nothing auto-merges. See [Auto-heal & PR radar](/contribute/compatibility).
