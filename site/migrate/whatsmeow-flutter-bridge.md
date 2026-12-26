# Migrate from whatsmeow_flutter_bridge

**Support level: T3 — Platform guide + interop route.**

[whatsmeow_flutter_bridge](https://pub.dev/packages/whatsmeow_flutter_bridge)
connects Flutter/Dart applications to the Go `whatsmeow` library through FFI
and native builds. Its documentation focuses on a platform support matrix and
native build commands for iOS/macOS/Windows and other targets.

`whatsapp-web-next` is a Node.js library that drives WhatsApp Web in a browser.
**There is no Dart/Flutter binding, no FFI and no native mobile SDK.**

## Who this is for

Flutter/Dart teams evaluating how to move WhatsApp automation out of the mobile
app or deciding between a native bridge and a backend service.

## Platform support matrix

| Platform         | whatsmeow_flutter_bridge               | whatsapp-web-next                                   |
| ---------------- | -------------------------------------- | --------------------------------------------------- |
| Android          | via FFI / native builds (per its docs) | Not on-device; run a Node.js backend service        |
| iOS              | via FFI / native builds (per its docs) | Not on-device; run a Node.js backend service        |
| macOS            | supported target (per its docs)        | Backend service on macOS works (Node.js + Chrome)   |
| Windows          | supported target (per its docs)        | Backend service on Windows works (Node.js + Chrome) |
| Linux            | native builds (per its docs)           | Backend service on Linux works (Node.js + Chrome)   |
| Dart/Flutter API | Yes                                    | No — HTTP interop route only (planned)              |

Always check the package's own README for its current platform matrix; the
upstream column above is a summary, not a guarantee.

## Recommended integration pattern

Do **not** try to embed `whatsapp-web-next` in a mobile app. Run it as a
backend service:

```text
Flutter app  ──HTTPS/WebSocket──►  Your Node.js service (whatsapp-web-next + Client)
                                         │
                                         ▼
                                Puppeteer Chrome → WhatsApp Web
```

1. Keep the Flutter app as a client.
2. Put `whatsapp-web-next` in a Node.js ≥ 22.22.1 service on a server/desktop.
3. Expose only the endpoints the app needs (send, history, status). The optional
   HTTP gateway is a later-phase item; until then this is **your** service.

## Concept mapping

| whatsmeow_flutter_bridge concept | whatsapp-web-next equivalent                       |
| -------------------------------- | -------------------------------------------------- |
| Dart account/session manager     | Node.js service + `LocalAuth` / `RemoteAuth`       |
| QR / pairing flow                | `qr` / `code` events forwarded to your app UI      |
| Send text/media from Dart        | `client.sendMessage(...)` behind your HTTP API     |
| Event stream to Flutter          | Forward `client.on(...)` events over WebSocket/SSE |
| FFI/native build configuration   | No native build; deploy Node.js + browser          |

## Limitations and non-goals

- No Dart/Flutter package, no FFI bridge, no mobile embedded runtime.
- Not suitable for offline-first on-device automation.
- The bridge package is licensed under **MIT** (checked in the pub.dev package
  archive on 2026-12-26; its pubspec lists no repository URL). This guide is
  documentation-only; do not copy its code without a licence review.

## Verification checklist

- [ ] Flutter app talks only to your service, never directly to the browser.
- [ ] Server sizing accounts for one Chrome process per session.
- [ ] Auth tokens between app and your service are implemented by your team.
- [ ] Events needed by the app are forwarded reliably (reconnect/resume logic).

## Upstream documentation

- Package: <https://pub.dev/packages/whatsmeow_flutter_bridge>
