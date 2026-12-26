# Migrate from aiowapy

**Support level: T3 — Concept map.**

[aiowapy](https://aiowapy.github.io/aiowapy/) is a Python native-protocol
implementation (Noise + Signal). Its documentation is transparent about which
features are **not** implemented (calls, channels, polls, and others).

`whatsapp-web-next` takes the opposite architectural route: it runs WhatsApp Web
in a browser and does not implement the protocol. There is no in-process
compatibility with Python.

## Who this is for

Python teams using aiowapy who need features that the browser client already
supports (for example channels or polls) and are willing to move to Node.js, or
who need an honest comparison before choosing.

## Explicit limits (what does not exist here)

- **No Python API** and no plan to ship one.
- **No native protocol layer**: if you depend on raw Noise/Signal frames or
  offline protocol behaviour, this migration is not a fit.
- **No code reuse** from aiowapy (MIT) without a licence review; treat this
  page as documentation-only.
- **Browser required**: a Puppeteer-managed Chrome instance runs per client.

## Concept mapping

| aiowapy concept                    | whatsapp-web-next equivalent                             |
| ---------------------------------- | -------------------------------------------------------- |
| Python async client connect/login  | `Client#initialize()` + `qr`/`ready` events              |
| Session credentials / device store | `LocalAuth` or `RemoteAuth`                              |
| Send message                       | `client.sendMessage(chatId, content, options)`           |
| Incoming message handlers          | `client.on('message', …)` / `message_create`             |
| Media download/upload              | `client.downloadMedia(msg)` / `MessageMedia`             |
| Group operations                   | `GroupChat` methods on `client.getChatById(groupId)`     |
| Polls (if unavailable upstream)    | `client.sendMessage(chatId, new Poll(...))`; vote events |
| Channels (if unavailable upstream) | Channel support in the client and structures             |

## Parity table

| Feature         | aiowapy (per its docs)     | whatsapp-web-next                     |
| --------------- | -------------------------- | ------------------------------------- |
| Native protocol | Yes                        | No — browser-backed                   |
| Calls           | Explicitly not implemented | Incoming call event; limited controls |
| Channels        | Explicitly not implemented | Supported                             |
| Polls           | Explicitly not implemented | Supported (create + vote events)      |
| Python runtime  | Yes                        | No — Node.js ≥ 22.22.1                |

Always re-check aiowapy's own documentation for its current feature list; the
rows above reflect its publicly documented limits at the time this page was
written.

## Interop route

Keep aiowapy where it is, or move to Node.js. An optional HTTP gateway backed by
`whatsapp-web-next` is a later-phase item; it does not exist yet, so do not
design around it as if it were shipped.

## Verification checklist

- [ ] Confirm the features you rely on that aiowapy lacks are actually available
      in the [feature table](/guide/#feature-status).
- [ ] Confirm you can run Node.js ≥ 22.22.1 and a browser in your deployment.
- [ ] Rewrite message and group flows against the generated [API reference](/api/).

## Upstream documentation

- aiowapy documentation: <https://aiowapy.github.io/aiowapy/>
- aiowapy repository: <https://github.com/aiowapy/aiowapy>
