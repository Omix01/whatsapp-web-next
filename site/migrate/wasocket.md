# Migrate from waSocket

**Support level: T3 — Concept map.**

`waSocket` is a Go implementation of the WhatsApp Web multidevice API (a fork
in the Baileys/whatsmeow lineage). Its godoc documentation leads with exported
error variables (for example `ErrClientIsNil`, `ErrQRAlreadyConnected`) and
method signatures.

`whatsapp-web-next` is a Node.js browser-backed client. **No in-process
compatibility exists** between Go and Node.js.

::: info Package identity
Several forks publish under the name `waSocket`. Pin the exact module path you
use from [pkg.go.dev](https://pkg.go.dev/search?q=waSocket) before comparing
method signatures; this page maps concepts and error categories, not a specific
fork's full surface.
:::

## Who this is for

Go teams using waSocket who want a high-level Node.js client, or need to
understand how its error model maps to a typed client error catalog.

## Error mapping

`whatsapp-web-next` currently throws standard `Error` instances on the wwebjs
path; typed `Wpp*` errors are used by the opt-in `client.wpp` facade (see
[Errors](/compat/errors)).

| waSocket error (godoc category)        | Meaning                                         | whatsapp-web-next handling (planned)                                                   |
| -------------------------------------- | ----------------------------------------------- | -------------------------------------------------------------------------------------- |
| `ErrClientIsNil`                       | Method called before a client exists / is ready | Call on an uninitialized client rejects with a typed `ClientNotReadyError`             |
| `ErrQRAlreadyConnected`                | QR requested when already connected             | Check `ready`/`authenticated` state; QR event only fires during login                  |
| Invalid / expired QR or pairing errors | Login flow failed                               | `qr`/`code` events and `auth_failure` event                                            |
| Disconnected / network errors          | Socket transport failure                        | `disconnected` event + browser recovery; implement outer reconnect backoff             |
| Message / media / group method errors  | Operation failed                                | Rejected promise with the underlying cause; preserve message and stack for diagnostics |

Do not match on exact upstream variable names at runtime; they do not exist in
Node.js. Map them once during the rewrite.

## Concept mapping

| waSocket / Go concept        | whatsapp-web-next equivalent                    |
| ---------------------------- | ----------------------------------------------- |
| Client constructor + context | `new Client(options)`                           |
| Device/session store         | `LocalAuth` / `RemoteAuth`                      |
| Login via QR or pairing code | `qr` / `code` events, then `ready`              |
| `SendMessage`-style methods  | `client.sendMessage(chatId, content, options)`  |
| Event handler registration   | `client.on(...)` — see [Events](/compat/events) |
| Group helpers                | `GroupChat` structure methods                   |
| Media helpers                | `client.downloadMedia(message)`, `MessageMedia` |

## Limitations and non-goals

- Different runtime (Go vs. Node.js); no bindings, no FFI, no shared types.
- No code reuse from waSocket; documentation-only mapping unless a port passes
  the project's licence allowlist (verify the exact fork's licence first).
- No raw protocol access.

## Verification checklist

- [ ] Every waSocket error branch you handle has a typed or documented
      counterpart in your Node rewrite.
- [ ] QR/pairing, ready and reconnect flows are re-tested.
- [ ] Runtime deployment changes from Go binary to Node.js ≥ 22.22.1 + browser.

## Upstream documentation

- waSocket packages on pkg.go.dev: <https://pkg.go.dev/search?q=waSocket>
  (pin the exact module path you use).
