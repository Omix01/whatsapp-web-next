# Migrate from wa-js

**Support level: T1 — Facade (planned).**

::: warning Status
The `client.wpp` facade is **not shipped in v1.0.0 yet**. This page documents the
migration contract and the planned integration. The current release injects the
`window.WWebJS` bridge only.
:::

## Who this is for

Projects that already use [`@wppconnect/wa-js`](https://github.com/wppconnect-team/wa-js)
in a browser automation setup (`window.WPP`), and want the same namespaces
behind `whatsapp-web-next`'s `Client` without owning a second browser session.

## How the planned facade works

```text
window.WPP  (browser, pinned @wppconnect/wa-js bundle)
    │  injected into the same WhatsApp Web page
    ▼
client.wpp  (Node.js recursive facade on Client)
    │  one owner of Puppeteer, auth, session and page lifecycle
    ▼
same public API names: client.wpp.chat.sendTextMessage(...)
```

- `client.wpp` exists before `initialize()`; `client.wpp.isAvailable` is `false`
  until the injected bundle reports ready.
- Calls before readiness reject with a typed unavailable error — never
  `undefined is not a function`.
- wwebjs calls stay on the wwebjs path and `client.wpp.*` calls stay on the WPP
  path. There is **no automatic mirroring**, which prevents duplicate sends.
- Results are serialized to plain snapshots across the bridge; raw WPP objects
  do not leak into Node.js.

## API mapping

| wa-js                                           | whatsapp-web-next (planned)              | Notes                              |
| ----------------------------------------------- | ---------------------------------------- | ---------------------------------- |
| `WPP.<namespace>.<fn>(...args)`                 | `client.wpp.<namespace>.<fn>(...args)`   | Same namespace and argument order  |
| `WPP.on('chat.new_message', handler)`           | `client.wpp.on('chat.new_message', …)`   | Native WPP event names are kept    |
| `WPP.loader.onReady(cb)` / `WPP.isReady`        | `client.wpp.isAvailable` / `whenReady()` | Readiness is awaited by the facade |
| `WPP.supportedWhatsappWeb`                      | version gate before injection            | Engine range must include the page |
| `WPP.conn.getMyUserId()`                        | `client.wpp.conn.getMyUserId()`          | `conn` namespace                   |
| `WPP.chat.sendTextMessage(chatId, text, opts)`  | `client.wpp.chat.sendTextMessage(...)`   | Identical call shape               |
| `WPP.group.*`, `WPP.contact.*`, `WPP.profile.*` | same namespaces                          | See the table below                |

### Namespaces exposed through `client.wpp`

`blocklist`, `call`, `cart`, `catalog`, `chat`, `community`, `conn`, `contact`,
`ev`, `group`, `indexdb`, `labels`, `lists`, `newsletter`, `order`, `privacy`,
`profile`, `status`, `util`, `whatsapp`, plus `loader` and `config`.

Exact signatures live in the
[wa-js TypeDoc reference](https://wppconnect.io/wa-js/).

## Readiness handshake

wa-js exposes its own loader flags and callbacks:
`isInjected`, `isReady`, `isFullReady`, `isLoggedIn`, `onInjected`, `onReady`,
`onFullReady`, `onLoggedIn`. The planned facade waits for readiness before
resolving calls and never injects a bundle whose supported WhatsApp Web range
excludes the running page.

::: info Version gate dependency
At the time of writing, the repository pin `2.3000.1017054665` is older than
the declared support range of `@wppconnect/wa-js` 4.8.6. The engine PR must
either bump the pin (with live validation) or bundle a compatible wa-js release
first. Injection is never silently attempted against an unsupported page.
:::

## Events

The 31 canonical `Client` events stay the public contract. 19 of them have a
WPP fallback source; native WPP events are available through
`client.wpp.on(...)`. The full matrix is on the [Events page](/compat/events).

## Step-by-step when the facade ships

1. Keep `@wppconnect/wa-js` as a direct dependency only if you also import its
   types; otherwise let `whatsapp-web-next` manage the pinned bundle.
2. Replace `WPP.<namespace>.<fn>` calls with `client.wpp.<namespace>.<fn>`.
3. Move browser-side `WPP` event listeners to `client.wpp.on(...)`.
4. Remove your own page-injection/bootstrap code for the wa-js bundle.
5. Wait for `ready` (or `client.wpp.whenReady()`) before issuing calls.
6. Delete custom session/bootstrap code that duplicates `LocalAuth`/`RemoteAuth`.

## Limitations

- No automatic delegation between wwebjs and WPP paths.
- `window.WPP` cannot be unloaded in place; rollback requires a page reload.
- Only 19 of 31 canonical events have a WPP equivalent; do not expect 1:1.
- Temporary compatibility overrides may be shipped by `whatsapp-web-next` when
  WhatsApp Web breaks before upstream wa-js releases a fix. They are registered,
  tested and retired when upstream catches up — see
  [Auto-heal & PR radar](/contribute/compatibility).

## Verification checklist

- [ ] `client.wpp.isAvailable` becomes `true` only after WhatsApp Web is ready.
- [ ] A call made before ready rejects with the typed unavailable error.
- [ ] Text, media and reaction calls work through both the wwebjs API and
      `client.wpp`.
- [ ] No duplicate `message` / `message_create` events are emitted.
- [ ] `WPP` globals are not required in your application code.

## Upstream documentation

- wa-js documentation: <https://wppconnect.io/wa-js/>
- wa-js repository: <https://github.com/wppconnect-team/wa-js>
- Engine readiness flags: `src/loader/index.ts` in the wa-js repository.
