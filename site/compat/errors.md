# Errors

::: info Status
The typed error classes, recursive `WppFacade` proxy, engine loader and page bridge are wired into `Client`. `client.wpp` always exists on a `Client` instance; by default `options.wpp.enabled` is `false`, so `client.wpp.isAvailable` stays `false` and calls reject with `WppUnavailableError`. Existing wwebjs operations still throw standard JavaScript `Error` objects. The wa-js path was live-validated on WhatsApp Web `2.3000.1060839729` on 2026-12-26 (reads, self-chat text send via wwebjs and `client.wpp`, page reload re-injection, and a pre-auth fresh-session QR event where `client.wpp` rejected with `WPP_UNAVAILABLE`); media/reaction sends, canonical and pairing-event fallbacks and failure-driven rollback are still pending live validation.
:::

## What exists today

- wwebjs operations reject with standard `Error` instances; preserve and log the
  message and stack.
- Common failures and first checks are listed in
  [Troubleshooting](/ops/troubleshooting).
- `client.wpp.*` calls and bridge failures reject with the typed errors below,
  exported from the package root (`require('whatsapp-web-next')`).
- Runtime modules: `src/core/WppErrors.js`, `src/core/WppFacade.js`,
  `src/util/WaJsLoader.js`, `src/util/WppBridge.js` and
  `src/util/Injected/WppBridge.js`. `src/core/ActionQueue.js` serializes
  `client.wpp` bridge calls on its normal lane; `src/core/IdentityNormalizer.js`
  and `ActionQueue` wrapping of `Client` methods are not wired yet.

## Typed error classes

Implemented in `src/core/WppErrors.js`, exported from the package root and used
by the `client.wpp` runtime:

| Error class               | When it is used                                                                | Source of truth               |
| ------------------------- | ------------------------------------------------------------------------------ | ----------------------------- |
| `WppError`                | Base class; sanitizes WhatsApp identifiers (JIDs/LIDs, bare phone-like tokens) | `src/core/WppErrors.js`       |
| `WppUnavailableError`     | `client.wpp.*` called before the injected wa-js bundle reports ready           | `src/core/WppErrors.js`       |
| `WppVersionMismatchError` | wa-js supported WhatsApp Web range excludes the running page                   | Version gate before injection |
| `WppBridgeError`          | A page bridge call, path or event validation fails                             | `src/core/WppErrors.js`       |
| `WppSerializationError`   | Arguments or results cannot cross the wa-js page bridge                        | `src/core/WppErrors.js`       |

Planned, not implemented yet:

| Planned error class       | When it is thrown                                                          | Source of truth               |
| ------------------------- | -------------------------------------------------------------------------- | ----------------------------- |
| `ClientNotReadyError`     | A client method is called before `initialize()` completes or the page dies | `Client` lifecycle            |
| `CompatibilityDriftError` | A required binding/module id is missing and no override/test is registered | Read-only compatibility probe |

`client.wpp` always exists before `initialize()`; its `isAvailable` flag is
`false` until `options.wpp.enabled` is `true` and the injected engine bundle
reports ready, and calls reject with `WppUnavailableError` instead of
`undefined is not a function`. Loader failures do not escape `initialize()`:
the client reports `client.wpp.isAvailable === false` and stays on the wwebjs
path. The engine path was live-validated on WhatsApp Web `2.3000.1060839729` on 2026-12-26 (reads, self-chat text send via wwebjs and `client.wpp`, page reload re-injection, and a pre-auth QR event where `client.wpp` rejected with `WPP_UNAVAILABLE`); media/reaction sends, canonical and pairing-event fallbacks and failure-driven rollback are still pending live validation.

## Upstream error names

### waSocket (Go)

| Upstream error variable     | Meaning                                           | Planned Node.js handling                                |
| --------------------------- | ------------------------------------------------- | ------------------------------------------------------- |
| `ErrClientIsNil`            | Operation attempted without an initialized client | `ClientNotReadyError`                                   |
| `ErrQRAlreadyConnected`     | QR requested while already connected              | No error; login events only fire when login is required |
| Transport/disconnect errors | Connection dropped                                | `disconnected` event; outer reconnect backoff           |

### whatsapp-web.js-style messages

| Symptom message                          | Cause                                                        | Fix                                                                                                 |
| ---------------------------------------- | ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| `auth timeout`                           | WhatsApp Web failed to load in time                          | Check network/proxy and the pinned `webVersion`; increase `authTimeoutMs`                           |
| `Cannot find module 'archiver'`          | `RemoteAuth` used without the optional `archiver` dependency | `npm install archiver`                                                                              |
| `require() of ES Module … not supported` | Node.js below `22.22.1`                                      | Upgrade Node.js                                                                                     |
| Browser fails to launch                  | Puppeteer's cached Chrome is missing or partial              | Automatic recovery uses a system browser (Chrome, Chromium, Edge or Brave); or set `executablePath` |

## Reporting compatibility problems

Do not paste phone numbers, WhatsApp IDs, session files, QR payloads or tokens
into an issue. Include only:

- `whatsapp-web-next` version and Node.js version;
- WhatsApp Web build version (if known);
- the error name/message;
- the sanitized `npm run compat:doctor` JSON from a repository clone (see
  [Auto-heal and upstream PR radar](/contribute/compatibility));
- a minimal reproduction without personal data.
