# Errors

::: info Status
The typed error classes, serialized `ActionQueue` and recursive `WppFacade`
proxy live under `src/core/` and are covered by offline unit tests. They are
not wired into `Client` yet: v1.0.0 does not expose `client.wpp` and existing
operations still throw standard JavaScript `Error` objects. This page
documents the implemented core contract, the remaining planned classes and how
upstream error names map to it.
:::

## What exists today

- Operations reject with standard `Error` instances; preserve and log the
  message and stack.
- Common failures and first checks are listed in
  [Troubleshooting](/ops/troubleshooting).
- Offline core modules: `src/core/WppErrors.js`, `src/core/ActionQueue.js`
  and `src/core/WppFacade.js`.

## Typed error classes

Implemented in `src/core/WppErrors.js` (unit-tested, not wired into `Client`
yet):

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

When the facade is wired, `client.wpp` will always exist before `initialize()`;
its `isAvailable` flag is `false` until the engine is ready, and calls reject
with `WppUnavailableError` instead of `undefined is not a function`. Today the
facade units are only exercised by unit tests with a fake bridge.

## Upstream error names

### waSocket (Go)

| Upstream error variable     | Meaning                                           | Planned Node.js handling                                |
| --------------------------- | ------------------------------------------------- | ------------------------------------------------------- |
| `ErrClientIsNil`            | Operation attempted without an initialized client | `ClientNotReadyError`                                   |
| `ErrQRAlreadyConnected`     | QR requested while already connected              | No error; login events only fire when login is required |
| Transport/disconnect errors | Connection dropped                                | `disconnected` event; outer reconnect backoff           |

### whatsapp-web.js-style messages

| Symptom message                          | Cause                                                        | Fix                                                                       |
| ---------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------- |
| `auth timeout`                           | WhatsApp Web failed to load in time                          | Check network/proxy and the pinned `webVersion`; increase `authTimeoutMs` |
| `Cannot find module 'archiver'`          | `RemoteAuth` used without the optional `archiver` dependency | `npm install archiver`                                                    |
| `require() of ES Module … not supported` | Node.js below `22.22.1`                                      | Upgrade Node.js                                                           |
| Browser fails to launch                  | Puppeteer's cached Chrome is missing or partial              | Automatic recovery uses system Chrome; or set `executablePath`            |

## Reporting compatibility problems

Do not paste phone numbers, WhatsApp IDs, session files, QR payloads or tokens
into an issue. Include only:

- `whatsapp-web-next` version and Node.js version;
- WhatsApp Web build version (if known);
- the error name/message;
- the sanitized `npm run compat:doctor` JSON from a repository clone (see
  [Auto-heal and upstream PR radar](/contribute/compatibility));
- a minimal reproduction without personal data.
