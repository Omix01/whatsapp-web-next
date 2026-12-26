# Migrate from wa-js

**Support level: T1 — Facade (opt-in).**

::: warning Status
`client.wpp` is wired into `Client` behind `options.wpp.enabled: true` (default
`false`) using a verified, vendored `@wppconnect/wa-js@4.4.3` bundle and a
version-gated page bridge. It is unit-tested offline and was live-validated on
2026-12-26 against WhatsApp Web `2.3000.1060839729` (loader/read paths,
self-chat text send through both `client.sendMessage()` and
`client.wpp.chat.sendTextMessage()`, native `chat.new_message` delivery,
`getChats`/`getState`, page reload re-injection, and a pre-auth fresh-session
`qr` event with typed `WPP_UNAVAILABLE`). Media/reaction sends, canonical and
pairing-event WPP fallbacks, failure-driven rollback to a previous bundle and
non-Windows platforms are still unverified. Any loader or bridge failure leaves
`client.wpp.isAvailable === false` and keeps the wwebjs path working.
:::

## Who this is for

Projects that already use [`@wppconnect/wa-js`](https://github.com/wppconnect-team/wa-js)
in a browser automation setup (`window.WPP`), and want the same namespaces
behind `whatsapp-web-next`'s `Client` without owning a second browser session.

## How the facade works

```text
@wppconnect/wa-js 4.4.3  (vendored bundle, SHA-256 manifest + npm SHA-512)
    │  WaJsLoader verifies the WhatsApp Web version range, then injects
    ▼
window.WPP  (browser, same WhatsApp Web page)
    │  page bridge window.__wwjsWppBridge (v1: call/subscribe/health)
    ▼
client.wpp  (Node.js recursive facade on Client)
    │  one owner of Puppeteer, auth, session and page lifecycle
    ▼
same public API names: client.wpp.chat.sendTextMessage(...)
```

- `client.wpp` (alias `client.wppConnect`) exists before `initialize()`;
  `client.wpp.isAvailable` is `false` until `options.wpp.enabled` is `true`,
  the loader succeeds and the injected bundle reports ready.
- Calls before readiness reject with `WppUnavailableError` — never
  `undefined is not a function`.
- wwebjs calls stay on the wwebjs path and `client.wpp.*` calls stay on the WPP
  path. There is **no automatic mirroring** or delegation, which prevents
  duplicate sends.
- Arguments and results cross the page bridge as plain serialized snapshots;
  raw WPP objects do not leak into Node.js. Path depth is capped at 4 segments,
  blocked keys (`__proto__`, `constructor`, `prototype`) are rejected, and
  payloads are limited to 1 MB.
- Bridge calls are serialized through the client's `CoreEngine` `ActionQueue`
  (normal lane, no per-call timeout yet). Invalid paths/arguments reject before
  queueing; `on`/`once`/`off`/`waitFor` manage event subscriptions rather than
  queued calls.

## Enable it

```js
const { Client } = require('whatsapp-web-next');

const client = new Client({
    wpp: { enabled: true },
});

client.on('ready', async () => {
    if (!client.wpp.isAvailable) return; // loader or bridge unavailable
    await client.wpp.chat.sendTextMessage('123456789@c.us', 'hello');
});

client.initialize();
```

Useful `wpp` options (all optional):

| Option        | Default                         | Meaning                                                                             |
| ------------- | ------------------------------- | ----------------------------------------------------------------------------------- |
| `enabled`     | `false`                         | Load the verified vendored bundle during `inject()`                                 |
| `version`     | `null`                          | Pin a version from the vendored manifest; `null` picks the newest compatible bundle |
| `delegate`    | `'off'`                         | Reserved; only `'off'` is implemented                                               |
| `cacheDir`    | `.wwebjs_cache/wa-js`           | Cache directory for verified bundles, lock and `active.json`                        |
| `vendorRoot`  | packaged `vendor/wppconnect-wa` | Location of `MANIFEST.json` and pinned bundles                                      |
| `timeoutMs`   | `15000`                         | Readiness timeout while waiting for `WPP.isReady`                                   |
| `offline`     | `false`                         | Use cached/vendored bundles only; never fetch from the npm registry                 |
| `allowReload` | `true`                          | Allow one page reload to roll back to the last known good bundle                    |

The loader checks the bundle from cache, then the vendored copy, then (unless
`offline` is set) an HTTPS-only tarball from `registry.npmjs.org`, verifying
both the manifest SHA-256 and npm SHA-512 integrity plus bundle/tarball size
caps. Cache writes and `active.json` are atomic and guarded by a lock file.

## API mapping

| wa-js                                           | whatsapp-web-next (`client.wpp`, opt-in) | Notes                                                              |
| ----------------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------ |
| `WPP.<namespace>.<fn>(...args)`                 | `client.wpp.<namespace>.<fn>(...args)`   | Same namespace and argument order (up to 4 segments)               |
| `WPP.on('chat.new_message', handler)`           | `client.wpp.on('chat.new_message', …)`   | Native WPP event names are kept; `once`/`off`/`waitFor` also exist |
| `WPP.isReady` / `WPP.isInjected`                | `client.wpp.isAvailable` / `isReady`     | Snapshots are updated by the bridge health probe                   |
| `WPP.supportedWhatsappWeb`                      | version gate before injection            | Engine range must include the page version                         |
| `WPP.conn.getMyUserId()`                        | `client.wpp.conn.getMyUserId()`          | `conn` namespace                                                   |
| `WPP.chat.sendTextMessage(chatId, text, opts)`  | `client.wpp.chat.sendTextMessage(...)`   | Identical call shape                                               |
| `WPP.group.*`, `WPP.contact.*`, `WPP.profile.*` | same namespaces                          | See the table below                                                |

`client.wpp` also exposes `call(path, ...args)`,
`on/once/off/waitFor`, and read-only `version`, `supportedWhatsappWeb` and
`waWebVersion` properties.

### Namespaces exposed through `client.wpp`

`blocklist`, `call`, `cart`, `catalog`, `chat`, `community`, `conn`, `contact`,
`ev`, `group`, `indexdb`, `labels`, `lists`, `newsletter`, `order`, `privacy`,
`profile`, `status`, `util`, `whatsapp`, plus `loader` and `config`.

Exact signatures live in the
[wa-js TypeDoc reference](https://wppconnect.io/wa-js/).

## Readiness and version gate

wa-js exposes its own loader flags and callbacks:
`isInjected`, `isReady`, `isFullReady`, `isLoggedIn`, `onInjected`, `onReady`,
`onFullReady`, `onLoggedIn`. The loader injects the bundle, waits for
`WPP.isReady`, and never injects a bundle whose supported WhatsApp Web range
excludes the running page (`version-mismatch`).

::: info Version gate dependency
The vendored release is `@wppconnect/wa-js@4.4.3`, which declares
`whatsapp-web >=2.2326.10-beta`. The repository's pinned WhatsApp Web version
(`webVersion` in `src/util/Constants.js`, kept in sync with
`tools/version-checker/.version`) satisfies that range. Newer manifest entries
are only selected when the running WhatsApp Web version satisfies their
declared range.
:::

## Events

The 31 canonical `Client` events stay the public contract. 19 of them have a
designed WPP fallback source, but the canonical-event fallback is **not wired
into `Client` yet**. Native WPP events are available directly through
`client.wpp.on(...)` when the opt-in engine is ready. The full matrix is on the
[Events page](/compat/events).

## Step-by-step adoption

1. Keep `@wppconnect/wa-js` as a direct dependency only if you also import its
   types; otherwise let `whatsapp-web-next` manage the verified bundle.
2. Enable the engine with `new Client({ wpp: { enabled: true } })`.
3. Replace `WPP.<namespace>.<fn>` calls with `client.wpp.<namespace>.<fn>`.
4. Move browser-side `WPP` event listeners to `client.wpp.on(...)`.
5. Remove your own page-injection/bootstrap code for the wa-js bundle.
6. Wait for `ready` (or `client.wpp.waitFor(...)`) and check
   `client.wpp.isAvailable` before issuing calls.
7. Delete custom session/bootstrap code that duplicates `LocalAuth`/`RemoteAuth`.

## Limitations

- Opt-in only: `options.wpp.enabled` defaults to `false`. Live-validated paths
  on 2026-12-26 include reads, self-chat text sends, page reload re-injection
  and the pre-auth QR typed error; media/reaction sends, canonical and
  pairing-event fallbacks, failure-driven rollback and non-Windows platforms
  remain pending live validation.
- No automatic delegation or mirroring between wwebjs and WPP paths.
- `window.WPP` cannot be unloaded in place; rollback requires a page reload.
- Only 19 of 31 canonical events have a designed WPP mapping, and that fallback
  is not wired into `Client` yet; do not expect 1:1.
- Temporary compatibility overrides may be shipped by `whatsapp-web-next` when
  WhatsApp Web breaks before upstream wa-js releases a fix. They are registered,
  tested and retired when upstream catches up — see
  [Auto-heal & PR radar](/contribute/compatibility).

## Verification checklist

Offline checks (passing):

- [x] Loader verifies manifest, SHA-256, npm integrity and WhatsApp Web version
      range before injecting a bundle.
- [x] `client.wpp.isAvailable` becomes `true` only after the bundle reports
      ready; calls before readiness reject with `WppUnavailableError`.
- [x] Loader and bridge failures are contained and leave wwebjs working.

Live WhatsApp Web check (2026-12-26, WhatsApp Web `2.3000.1060839729`,
`@wppconnect/wa-js@4.4.3`, Windows system Chrome, fresh `LocalAuth` QR scan):

- [x] `initialize()` loaded the verified vendored bundle on the live build (which
      was newer than the repo pin `2.3000.1060835689` and inside the engine range
      `>=2.2326.10-beta`), and `window.WPP` reported version `4.4.3` with
      `isReady`/`isInjected`/`isFullReady` true.
- [x] `client.wpp` reported `isAvailable === true`, `isReady === true`,
      `version === '4.4.3'`, `supportedWhatsappWeb === '>=2.2326.10-beta'` and
      `waWebVersion === '2.3000.1060839729'`, matching
      `client.getWWebVersion()`.
- [x] Read-only WPP calls succeeded: `conn.isAuthenticated`, `conn.isMainReady`,
      `conn.isOnline`, `conn.isRegistered`, `conn.getPlatform` (`smba`),
      `conn.getBuildConstants`, `conn.getMyUserId` (type checked only, never
      logged) and `conn.isMainLoaded`.
- [x] A synthetic WPP event emitted on the page (`wwjsBridgeSelfTest`) was
      delivered exactly once to `client.wpp.on(...)` and stopped after
      `client.wpp.off(...)`; this proves the bridge transport, not a real
      WhatsApp event mapping.
- [x] Read-only wwebjs calls `getState()` (`CONNECTED`) and `getChats()`
      (14 `Chat` objects with serialized ids) worked alongside the facade.
- [x] Defensive paths behaved live: unknown WPP path → `WPP_BRIDGE`, blocked or
      too-deep paths → `WPP_INVALID_PATH`, `waitFor` timeout → `WPP_TIMEOUT`.

- [x] Self-chat text sends worked through both `client.sendMessage()` and
      `client.wpp.chat.sendTextMessage()`: each send produced one stored
      message, one `message_create`, one `message_ack` (ack `3`) and one native
      `chat.new_message` event, with no `message` event for the self-sent copy.
- [x] A page reload re-injected wwebjs and WPP (`window.WPP` ready `4.4.3`,
      bridge present); `ready` and `authenticated` fired once each, and
      `client.wpp.call('conn.isOnline')`, `getState()` (`CONNECTED`) and
      `getChats()` worked again afterwards.
- [x] A fresh `LocalAuth` session emitted the wwebjs `qr` event once with a
      non-empty string payload (never logged); before auth,
      `client.wpp.isAvailable`/`isReady` were `false` and a call rejected with
      `WPP_UNAVAILABLE`.

Still pending live validation:

- [ ] Media, reaction and quoted-reply sends through both APIs.
- [ ] Receive-side, revoke, reaction, group, call and pairing events through
      native `client.wpp.on(...)`; the canonical WPP fallback is not wired yet
      (19 of 31 events designed), and the WPP pairing-event fallback is not
      wired.
- [ ] Failure-driven rollback to a previous bundle (page reload re-injection
      was validated, but no bad or previous bundle was loaded live), the
      pairing-code flow, and platforms other than Windows Chrome.
- [ ] `WPP` globals are not required in your application code.

## Upstream documentation

- wa-js documentation: <https://wppconnect.io/wa-js/>
- wa-js repository: <https://github.com/wppconnect-team/wa-js>
- Engine readiness flags: `src/loader/index.ts` in the wa-js repository.
