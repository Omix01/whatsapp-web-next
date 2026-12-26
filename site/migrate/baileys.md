# Migrate from Baileys

**Support level: T2 — Migration guide + mapping.**

[Baileys](https://baileys.wiki) is a Node.js native WebSocket implementation of
the WhatsApp Web multidevice protocol — no browser. `whatsapp-web-next` drives
WhatsApp Web in a Puppeteer-managed browser instead. Both are Node.js, but the
engine model differs, so this is a real migration, not a package rename.

## Who this is for

Node.js services that use Baileys and want a higher-level, browser-backed client
with a `whatsapp-web.js`-style API.

## What carries over

- JavaScript/TypeScript runtime and event-driven bot logic.
- Core concepts: sending/receiving messages, media, groups, reactions, polls.
- Your own business logic and queueing around the client.

## What does not carry over

- `makeWASocket`, auth-state stores and the Noise/Signal protocol layer.
- Baileys JID conventions as the primary id format — normalize user/group ids at
  the boundary.
- Headless operation without Chrome: `whatsapp-web-next` always runs a browser.

## Concept mapping

| Baileys                                                                    | whatsapp-web-next                                                          | Notes                                                                              |
| -------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `makeWASocket({ auth: state })` + `useMultiFileAuthState()`                | `new Client({ authStrategy: new LocalAuth() })`                            | Auth state becomes a browser session directory                                     |
| Remote auth store (database/Redis)                                         | `new RemoteAuth({ store, clientId, backupSyncIntervalMs })`                | Needs the optional `archiver` dependency                                           |
| `sock.ev.on('messages.upsert', …)`                                         | `client.on('message', …)` / `client.on('message_create', …)`               | Incoming vs. your own outgoing messages                                            |
| `sock.sendMessage(jid, { text })`                                          | `client.sendMessage(chatId, text)`                                         | User ids: Baileys `@s.whatsapp.net`; normalize to the id format the client returns |
| `sock.sendMessage(jid, { image: { url } })`                                | `new MessageMedia(...)` + `client.sendMessage(chatId, media, { caption })` | See [MessageMedia](/api/MessageMedia.html)                                         |
| `messages.update` (ACK/edit/revoke)                                        | `message_ack`, `message_edit`, `message_revoke_*`                          | See [Events](/compat/events)                                                       |
| Group metadata / participants (`groupMetadata`, `groupParticipantsUpdate`) | `client.getChatById(groupId)` → `GroupChat` methods                        | Adding, removing, promoting and demoting participants                              |
| `sock.ev.on('connection.update', …)` + reconnect loop                      | `client.on('disconnected')`, `change_state`                                | Browser recovery handles missing browsers; implement your own backoff for sessions |
| Pairing code / QR events                                                   | `qr` and `code` events                                                     | Same lifecycle events in the canonical client                                      |

## Configuration table

| Production concern   | Baileys default approach                       | Equivalent in whatsapp-web-next                                                                |
| -------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Session storage      | JSON files (`useMultiFileAuthState`) or custom | `LocalAuth` (filesystem) or `RemoteAuth` (remote store)                                        |
| Browser              | none                                           | Puppeteer Chrome; `repairMissingBrowser: true` by default; set `executablePath` if needed      |
| Reconnection         | Your reconnect loop + `DisconnectReason`       | Keep your outer backoff; handle `disconnected`/`change_state`; don't recreate sessions blindly |
| Caching              | In-process caches (contacts, groups, messages) | Chat/message fetch APIs; `webVersionCache` controls WhatsApp Web HTML caching                  |
| WhatsApp Web version | Follows protocol updates                       | Pinned `webVersion`; automated PRs track new builds                                            |

## Before and after

```js
// Baileys (illustrative)
const {
    default: makeWASocket,
    useMultiFileAuthState,
} = require('@whiskeysockets/baileys');
const { state } = await useMultiFileAuthState('auth');
const sock = makeWASocket({ auth: state });
sock.ev.on('messages.upsert', async ({ messages }) => {
    const msg = messages[0];
    if (!msg.key.fromMe)
        await sock.sendMessage(msg.key.remoteJid, { text: 'pong' });
});

// whatsapp-web-next
const { Client, LocalAuth } = require('whatsapp-web-next');
const client = new Client({ authStrategy: new LocalAuth({ clientId: 'bot' }) });
client.on('message', async (msg) => {
    if (msg.body === '!ping') await msg.reply('pong');
});
client.initialize();
```

## Limitations and non-goals

- No protocol-level access and no reimplementation of Noise/Signal.
- Browser process overhead; not suited to thousands of concurrent sessions on
  one host.
- Bulk sending / anti-ban features are not provided.
- Buttons and lists are deprecated by WhatsApp.

## Verification checklist

- [ ] Session created with `LocalAuth`/`RemoteAuth`; reconnecting reuses it.
- [ ] Incoming and outgoing messages are handled without duplicates.
- [ ] Media upload and download work with the optional native tooling you use
      (`ffmpeg` for voice/video conversions).
- [ ] Group operations map to `GroupChat` methods and pass on a test group.
- [ ] Reconnect path emits `disconnected` and recovers without losing sessions.

## Upstream documentation

- Baileys documentation: <https://baileys.wiki>
- Baileys repository: <https://github.com/WhiskeySockets/Baileys>
