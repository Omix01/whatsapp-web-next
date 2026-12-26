# Migrate from WaSP

**Support level: T2 — Migration guide + mapping.**

[WaSP](https://github.com/ibrahimrajabli/wasp) is a unified API across
Baileys, whatsmeow and the WhatsApp Cloud API, with production-oriented features
such as queueing, anti-ban configuration and Redis/Postgres persistence.

`whatsapp-web-next` is a single-engine Node.js client: WhatsApp Web in a
Puppeteer-managed browser, with a `whatsapp-web.js`-compatible API.

## Who this is for

Teams using WaSP's unified abstraction who want to compare engines or move the
WhatsApp Web portion to a browser-backed Node.js client.

## What carries over

- Application-level concepts: send/receive, sessions, queues around the client.
- Your persistence layer (Redis/Postgres) for your own application state.

## What does not carry over

- The multi-engine abstraction (Baileys / whatsmeow / Cloud API switching).
- The WhatsApp Cloud API (official Meta API) — this project only drives
  WhatsApp Web.
- Built-in anti-ban / bulk-sending features: **not provided**.

## Cross-engine comparison

| Capability         | WaSP (Baileys / whatsmeow / Cloud API) | whatsapp-web-next                                         |
| ------------------ | -------------------------------------- | --------------------------------------------------------- |
| Engine(s)          | Three backends                         | One: WhatsApp Web in Puppeteer                            |
| Runtime            | Node.js (+ Go backend options)         | Node.js ≥ 22.22.1                                         |
| Auth/session       | Engine-specific stores                 | `LocalAuth` / `RemoteAuth`                                |
| Persistence        | Redis/Postgres integrations            | Auth strategies + your own storage for app data           |
| Queue / middleware | Built-in production middleware         | Your own queue; one write queue is planned for the facade |
| Anti-ban           | Configurable                           | Not provided — design responsible send limits             |
| WhatsApp Cloud API | Supported                              | Not supported                                             |
| Browser required   | Baileys/whatsmeow: no; Cloud API: no   | Yes                                                       |

## Mapping

| WaSP concept                     | whatsapp-web-next equivalent                                      |
| -------------------------------- | ----------------------------------------------------------------- |
| `sendText`-style unified methods | `client.sendMessage(chatId, text)`                                |
| Media send                       | `new MessageMedia(...)` + `sendMessage`                           |
| Session persistence              | `LocalAuth` (filesystem) or `RemoteAuth` (object storage adapter) |
| Queue / rate limiting            | Implement in your app around `Client`; respect WhatsApp limits    |
| Webhooks / event bus             | `client.on(...)` events; forward them into your own bus           |
| Cloud API templates              | Not applicable                                                    |

## Limitations and non-goals

- No multi-engine switching: if you need the Cloud API, keep that integration
  separate.
- No built-in anti-ban heuristics; do not expect WaSP queue/anti-ban config to
  exist here.
- No drop-in API compatibility with WaSP.

## Verification checklist

- [ ] WhatsApp Cloud API flows are separated from the WhatsApp Web client.
- [ ] Rate limits and send queues live in your application layer.
- [ ] Session storage choice (`LocalAuth` vs `RemoteAuth`) is decided and tested.
- [ ] Events are forwarded to your existing middleware/bus.

## Upstream documentation

- WaSP repository: <https://github.com/ibrahimrajabli/wasp>
