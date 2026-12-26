# Errors

::: info Status
The typed error catalog is **planned** with the wa-js engine facade. The current
release throws standard JavaScript `Error` objects with descriptive messages.
This page documents the planned contract and how upstream error names map to it.
:::

## What exists today

- Operations reject with standard `Error` instances; preserve and log the
  message and stack.
- Common failures and first checks are listed in
  [Troubleshooting](/ops/troubleshooting).

## Planned typed errors

| Planned error class          | When it is thrown                                                          | Source of truth               |
| ---------------------------- | -------------------------------------------------------------------------- | ----------------------------- |
| `ClientNotReadyError`        | A client method is called before `initialize()` completes or the page dies | `Client` lifecycle            |
| `WppUnavailableError`        | `client.wpp.*` called before the injected wa-js bundle reports ready       | Planned wa-js facade          |
| `EngineVersionMismatchError` | wa-js supported WhatsApp Web range excludes the running page               | Version gate before injection |
| `CompatibilityDriftError`    | A required binding/module id is missing and no override/test is registered | Read-only compatibility probe |

`client.wpp` always exists before `initialize()`; its `isAvailable` flag is
`false` until the engine is ready, and calls reject with `WppUnavailableError`
instead of `undefined is not a function`.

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
- a minimal reproduction without personal data.
