# Troubleshooting

First checks for common failures. Never paste phone numbers, WhatsApp IDs
(LID/PN/JID), QR payloads, pairing codes, session files, `apiHash`, tokens or the
contents of `.wwebjs_auth/` into an issue.

| Symptom                                         | First check                                                                                                                                                                                                      |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auth timeout` during `initialize()`            | Is WhatsApp Web loading at all? Increase `authTimeoutMs`; check the pinned `webVersion` and network/proxy                                                                                                        |
| QR event never fires                            | Existing session in `.wwebjs_auth/` for that `clientId`; delete it or use a new id                                                                                                                               |
| `Cannot find module 'archiver'`                 | Optional dependency not installed; `npm install archiver` or avoid `RemoteAuth`                                                                                                                                  |
| `require() of ES Module … not supported`        | Running Node.js below 22.22.1; check `node -v` and the `engines` floor                                                                                                                                           |
| Media download fails                            | Is global `fetch` reachable? Custom `RequestInit` options are passed through; check proxy/TLS                                                                                                                    |
| Video send fails                                | Known codec limitation; use Google Chrome                                                                                                                                                                        |
| Browser fails to launch                         | Puppeteer's cached Chrome is missing/partial; recovery should find system Chrome, or set `executablePath`                                                                                                        |
| Contact lookup returns `null`                   | Expected for stale ids; guard for `null` and do not treat it as an exception                                                                                                                                     |
| Buttons or lists do not render                  | Deprecated by WhatsApp; prefer text, media and polls                                                                                                                                                             |
| `npm audit` wants a downgrade                   | Expected for `archiver`; read the advisory chain before applying                                                                                                                                                 |
| QR event fires but login loops                  | Session directory may be corrupted or reused by another process; one process per `userDataDir`                                                                                                                   |
| `client.wpp.isAvailable` stays `false`          | `options.wpp.enabled` defaults to `false`; when enabled check the WhatsApp Web version range, bundle integrity, and `.wwebjs_cache/wa-js/active.json` failure marker. Loader/bridge failures keep wwebjs working |
| `WppUnavailableError` from `client.wpp`         | Call made while the engine is disabled, not attached (loader/bridge unavailable), or after a page generation change; check `client.wpp.isAvailable`                                                              |
| `PROFILE_IN_USE` on `initialize()`              | One live client per Chrome profile directory in a process; call `destroy()` on the other client or use a different `ProfileManager` name                                                                         |
| `PROFILE_LOCKED` before launch                  | A Chromium lock is held by a live process on this host; close that browser or choose another profile. Stale lock files are cleared automatically                                                                 |
| `initialize()` says already running/initialized | Call `initialize()` once per client; after a failure or before re-initializing, call `destroy()` or `logout()` so the previous run is cleaned up first                                                           |

## WhatsApp Web version pin

The pin is tracked from the
[`wppconnect-team/wa-version`](https://github.com/wppconnect-team/wa-version)
catalog. To check whether a newer build is available without changing files:

```sh
node tools/version-checker/update-version --dry-run
```

If you opt into `webVersionCache: { type: 'remote' }` with wa-version HTML
snapshots and get `VersionResolveError`, the snapshot for that build is missing
or pruned; remove the `-alpha` mismatch, use `strict: false` to fall back to live
WhatsApp Web, or keep the default `local` cache. See
[WhatsApp Web versions and wa-version snapshots](/migrate/whatsapp-web-js#whatsapp-web-versions-and-wa-version-snapshots).

## Browser recovery

The client launches the Chrome build that Puppeteer installs. If that build is
missing or only partially extracted, the client first tries an installed Chrome,
Chromium, Edge or Brave (or `CHROME_PATH`/`CHROME_BIN` when set) and only
re-downloads the pinned build when no system browser exists.
Control it with:

```js
new Client({
    puppeteer: {
        // Disable automatic recovery and fail fast instead.
        repairMissingBrowser: false,
        // Or point at a specific browser yourself.
        // executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    },
});
```

By default `options.userAgent` is `false` (the browser's real User-Agent and Client Hints are kept) and Puppeteer's `--disable-ipc-flooding-protection` default flag is ignored so Chrome keeps its normal history-state rate limit. Pass `ignoreDefaultArgs: ['--enable-automation']` to add more ignored defaults; the flooding-protection flag is merged automatically unless `ignoreDefaultArgs: true`. For a headed browser, set `puppeteer: { headless: false }`.

## Getting help

- Search [existing issues](https://github.com/Omix01/whatsapp-web-next/issues).
- Open a [new issue](https://github.com/Omix01/whatsapp-web-next/issues/new/choose)
  with a minimal reproduction and sanitized logs.
- Read the [Events reference](/compat/events) when an expected event never fires.
