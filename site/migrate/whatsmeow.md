# Migrate from whatsmeow

**Support level: T3 — Concept map + interop route.**

[whatsmeow](https://pkg.go.dev/go.mau.fi/whatsmeow) is a Go library for the
WhatsApp Web multidevice API. It speaks the native protocol directly and has no
browser. `whatsapp-web-next` is a Node.js library that drives WhatsApp Web in
Puppeteer.

**whatsmeow and `whatsapp-web-next` cannot share a process.** There is no Go
FFI, no in-process bridge, and no plan to reimplement the protocol in Node.

## Who this is for

Go teams evaluating a move to a Node.js browser-backed client, or planning an
architecture that uses each where it fits.

## Concept mapping

| whatsmeow concept                                       | whatsapp-web-next equivalent                                                     |
| ------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `whatsmeow.Client` + `sqlstore` device store            | `Client` + `LocalAuth` / `RemoteAuth`                                            |
| QR pairing / `GetQRChannel`                             | `qr` and `code` events on the client                                             |
| `client.SendMessage(ctx, jid, msg)`                     | `client.sendMessage(chatId, content, options)`                                   |
| `client.AddEventHandler`                                | `client.on(...)` — see [Events](/compat/events)                                  |
| `types.JID` (`@s.whatsapp.net`, `@g.us`, `@lid`)        | WhatsApp ids returned by the client (`@c.us`, `@g.us`, LID handling is built in) |
| Contacts / groups / app state stores                    | Client APIs for chats, contacts, groups; session persistence via auth strategies |
| Media upload/download                                   | `client.downloadMedia(message)` + `MessageMedia`                                 |
| Calls, newsletters, polls (availability varies by tool) | Supported where documented in the [feature table](/guide/#feature-status)        |

## Interop routes

1. **Rewrite the application in Node.js** using the mapping above. This is the
   supported path today.
2. **Keep Go and bridge over HTTP** (optional, not yet available): expose
   `whatsapp-web-next` as a local HTTP gateway and call it from Go. The gateway
   is a later-phase design item; until it exists do not assume endpoint parity
   with any Go library.

## Licence note

whatsmeow is licensed under **MPL-2.0**. Do not copy its code into
`whatsapp-web-next`; this guide is documentation-only. Any upstream code reuse
must pass the project's port gate (reproducible, applicable, licence-compatible).

## Limitations and non-goals

- Different runtime: no code-level compatibility, no shared types or events.
- No native protocol implementation in `whatsapp-web-next`.
- No sidecar process is shipped by this repository.
- Features in your Go integration that read raw protocol frames have no direct
  equivalent in a browser-backed client.

## Verification checklist

- [ ] Every Go-side operation you need has a matching row in the concept table.
- [ ] Anything that depends on raw protocol payloads is redesigned or kept in Go.
- [ ] You have confirmed whether the planned HTTP gateway is a prerequisite for
      your architecture before planning the rewrite.

## Upstream documentation

- whatsmeow documentation: <https://pkg.go.dev/go.mau.fi/whatsmeow>
- whatsmeow repository: <https://github.com/tulir/whatsmeow>
