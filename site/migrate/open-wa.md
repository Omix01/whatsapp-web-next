# Migrate from open-wa

**Support level: T2 — Migration guide + mapping.**

[open-wa](https://openwa.dev) exposes WhatsApp automation as an HTTP API plus
Socket client, with parameter tables for methods. `whatsapp-web-next` is a
Node.js library that talks directly to WhatsApp Web through Puppeteer.

## Who this is for

Teams that call an open-wa HTTP server (or its Node client) and want to move to
an embedded Node.js client, or to compare both before deciding.

## What carries over

- Parameter vocabulary: recipient identifiers, chat ids and message ids map to
  the same concepts.
- Core operations: send text/media, receive messages, list chats, retrieve
  message metadata, group actions.
- Environment variables and process configuration translate to `Client`
  options.

## Mapping

| open-wa parameter / operation | whatsapp-web-next                                        | Notes                                              |
| ----------------------------- | -------------------------------------------------------- | -------------------------------------------------- |
| `to` (recipient alias)        | `chatId` argument of `client.sendMessage(chatId, …)`     | Normalize to the ids returned by the client        |
| `chatId`                      | `msg.from` / `chat.id._serialized`                       | Chat structure `.id`                               |
| `messageId`                   | `msg.id._serialized`                                     | Message structure id                               |
| Send text endpoint / method   | `client.sendMessage(chatId, text)`                       | Same threading/serialization concerns              |
| Send media endpoint / method  | `new MessageMedia(mime, data, filename)` + `sendMessage` | Media is loaded from base64/path by your Node code |
| Fetch chats / messages        | `client.getChats()`, `chat.fetchMessages({ limit })`     | Check the generated [API reference](/api/)         |
| Session save/restore          | `LocalAuth` / `RemoteAuth`                               | No API key: the process owns the browser session   |
| Socket/HTTP events            | `client.on(...)` events                                  | See [Events](/compat/events)                       |

## Before and after

```js
// open-wa HTTP (illustrative shape)
await client.sendText('000000000000000@c.us', 'hello');

// whatsapp-web-next
const { Client, LocalAuth } = require('whatsapp-web-next');
const client = new Client({ authStrategy: new LocalAuth() });
await client.initialize();
await client.sendMessage('000000000000000@c.us', 'hello');
```

## Deployment differences

| Concern             | open-wa HTTP server                      | whatsapp-web-next embedded client                                           |
| ------------------- | ---------------------------------------- | --------------------------------------------------------------------------- |
| Process model       | Separate server; callers use HTTP/socket | Your Node.js app owns `Client`                                              |
| Authentication      | API key on the HTTP layer                | Not applicable; choose an auth strategy (`NoAuth`/`LocalAuth`/`RemoteAuth`) |
| TLS / reverse proxy | You terminate TLS in front of the server | No HTTP surface to secure by default                                        |
| Multi-tenant        | One process per session/container        | One `Client` (and browser) per session                                      |
| Health checks       | HTTP health endpoint                     | Your app's own readiness checks (`ready` event, diagnostics)                |

## Limitations and non-goals

- No HTTP endpoint parity is shipped today. A compatibility HTTP gateway is an
  optional later-phase item; do not assume open-wa paths will exist.
- No anti-ban or bulk-sending features.
- Buttons and lists are deprecated by WhatsApp.
- open-wa is distributed under the source-available **H-DNH-1.1** licence, not
  an OSI licence. This guide is documentation-only; do not copy its code without
  a licence review.

## Verification checklist

- [ ] Send text, image/document and reply flows work.
- [ ] Incoming messages map to `message` handlers with correct `from`.
- [ ] Session survives restart with the chosen auth strategy.
- [ ] Any caller that depended on open-wa's HTTP surface is either rewritten in
      Node or listed as blocked on the planned gateway.

## Upstream documentation

- open-wa documentation: <https://openwa.dev>
- open-wa repository: <https://github.com/open-wa/wa-automate-nodejs>
