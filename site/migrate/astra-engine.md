# Migrate from astra-engine

**Support level: T3 — Concept map.**

[astra-engine](https://astra-engine.readthedocs.io) is a Python Playwright
browser automation library for WhatsApp — "real browser, no protocol reverse
engineering". `whatsapp-web-next` shares that philosophy (Puppeteer-managed
WhatsApp Web) but runs on Node.js.

**No in-process compatibility:** Python and Node.js are different runtimes.

## Who this is for

Python developers using astra-engine who want the same browser-automation model
with a Node.js client and TypeScript typings, or who are deciding between the
two.

## Concept mapping

| astra-engine concept (Python Playwright) | whatsapp-web-next equivalent                                  |
| ---------------------------------------- | ------------------------------------------------------------- |
| Launch Playwright + browser context      | `new Client()` launches Puppeteer-managed Chrome              |
| Session/profile directory                | `LocalAuth` (or `RemoteAuth` for remote storage)              |
| Login / QR wait                          | `qr` event, `ready` event                                     |
| High-level browser actions (send/read)   | `Client` methods + structures (`Message`, `Chat`, `Contact`…) |
| Event callbacks / polling loops          | `client.on(...)` — see [Events](/compat/events)               |
| Explicit non-loaded feature list         | See the [feature table](/guide/#feature-status)               |

## Feature status

| Capability                                    | whatsapp-web-next status                                  |
| --------------------------------------------- | --------------------------------------------------------- |
| Text messages, replies, reactions             | Supported                                                 |
| Media (images, audio, documents, video)       | Supported (video requires Google Chrome)                  |
| Stickers, locations, contacts                 | Supported                                                 |
| Groups (invite, join, settings, participants) | Supported                                                 |
| Polls and votes                               | Supported                                                 |
| Channels                                      | Supported                                                 |
| Communities                                   | Incomplete                                                |
| Calls                                         | Event is exposed (`call`); control APIs are not the focus |

## Interop route

Python applications can either rewrite in Node.js using the mapping above, or
wait for the optional HTTP gateway and call it from Python. The gateway is not
shipped yet.

## Limitations and non-goals

- No Python package, no FFI, no Python bindings.
- No port of astra-engine code; documentation-only mapping until a licence-checked
  port passes the project's port gate.

## Verification checklist

- [ ] Every Playwright selector/hack in your Python project has a client-API
      equivalent or is dropped.
- [ ] Your Python deployment is replaced by a Node.js ≥ 22.22.1 process.
- [ ] Browser profile/session data is migrated to an auth strategy or a fresh
      login is accepted.

## Upstream documentation

- astra-engine documentation: <https://astra-engine.readthedocs.io>
- PyPI: <https://pypi.org/project/astra-engine/>
- Source: <https://github.com/paman7647/Astra>
