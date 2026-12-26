# Migrate from whatsapp-web.js

**Support level: T1 — Native.** `whatsapp-web-next` is an independent,
community-maintained evolution of `whatsapp-web.js`. The public `Client` API,
structures, events and auth strategies are designed to carry over.

## Who this is for

Existing Node.js bots and services that use `whatsapp-web.js`.

## What carries over

- `Client` lifecycle (`initialize()`, events, `destroy()`) and public methods.
- Structures (`Message`, `Chat`, `Contact`, `GroupChat`, `MessageMedia`, …) and
  auth strategies (`NoAuth`, `LocalAuth`, `RemoteAuth`).
- Event names — see the full [31-event reference](/compat/events).

## What changes

| Area              | whatsapp-web.js        | whatsapp-web-next                                                      |
| ----------------- | ---------------------- | ---------------------------------------------------------------------- |
| Package name      | `whatsapp-web.js`      | `whatsapp-web-next`                                                    |
| Node.js floor     | depends on your pin    | `>= 22.22.1` (ESM-only dependency majors)                              |
| WhatsApp Web pin  | upstream pin           | pinned in `src/util/Constants.js` and `tools/version-checker/.version` |
| Buttons and lists | present (deprecated)   | still present but deprecated by WhatsApp                               |
| Contact lookup    | older behaviour        | returns `null` for stale ids instead of throwing                       |
| Browser start     | fail if Chrome missing | recovers with a system browser, or re-downloads the pinned build       |

## Step-by-step

1. **Upgrade Node.** Check `node -v`; install Node 22.22.1 or newer.

2. **Swap the dependency.**

    ```sh
    npm uninstall whatsapp-web.js
    npm install whatsapp-web-next
    ```

3. **Change the import** in every entry point and test helper.

    ```diff
    - const { Client, LocalAuth } = require('whatsapp-web.js');
    + const { Client, LocalAuth } = require('whatsapp-web-next');
    ```

4. **Review pinned-version options.** If your code sets `webVersion` or
   `webVersionCache`, align them with the version pinned by this package
   (`webVersion` in `src/util/Constants.js`) — otherwise you force a WhatsApp
   Web build that may not match the bridge. See
   [WhatsApp Web versions and wa-version snapshots](#whatsapp-web-versions-and-wa-version-snapshots)
   below.

5. **Review deprecations.** Buttons and lists are deprecated by WhatsApp and may
   stop rendering for recipients. Prefer plain text, media and polls.

6. **Handle `null` contacts.** Do not assume `getContact()` throws for stale ids
   or missing contacts; guard for `null`.

7. **Check the event handlers.** Behaviour is compatible, but read
   [Events](/compat/events) for the 31 names and the planned wa-js fallback
   notes.

## Limitations and differences

- **Not affiliated** with WhatsApp, Meta or the `whatsapp-web.js` maintainers.
- **Version cadence:** WhatsApp Web version updates are detected from the
  [`wppconnect-team/wa-version`](https://github.com/wppconnect-team/wa-version)
  catalog by the `Update` workflow and opened as pull requests. The updater
  needs no browser and no npm dependency; review and validate each PR before
  merging and releasing.
- **Communities** are incomplete.
- **`*session.json` / `.wwebjs_auth/` session data is personal.** Never commit
  it or paste it into issues.

## WhatsApp Web versions and wa-version snapshots

whatsapp-web-next tracks WhatsApp Web builds through
[`wppconnect-team/wa-version`](https://github.com/wppconnect-team/wa-version).
That repository publishes a small `versions.json` catalog (`currentVersion`,
`currentAlpha`, `released`, `expire`, snapshot names) plus prebuilt HTML
snapshots under `html/`. whatsapp-web-next reads only the catalog; it does not
depend on the ~206 MB `@wppconnect/wa-version` npm package at runtime or in CI.

- **Pin:** `webVersion` in `src/util/Constants.js` and
  `tools/version-checker/.version` hold the base version without the catalog's
  `-alpha` suffix (for example pin `2.3000.1060835689` maps to catalog entry
  `2.3000.1060835689-alpha`).
- **Automatic PRs:** `.github/workflows/update.yml` runs the zero-browser
  updater weekly and on manual dispatch. It fetches `versions.json` from raw
  GitHub with a jsDelivr fallback, updates both pin files, and keeps example
  pins in `README.md` and this migration page in sync (`npm run docs:check`
  fails on drift); it then opens a pull request with the catalog release/expiry
  dates and snapshot URL. Nothing is merged automatically.
- **Local check:** preview an update without writing files, or point the
  updater at a local catalog snapshot/mirror for offline runs:

    ```sh
    node tools/version-checker/update-version --dry-run
    node tools/version-checker/update-version --dry-run --catalog ./versions.json
    ```

    `WA_VERSION_CATALOG` overrides the catalog source. GitHub Actions outputs
    (`wa_version`, `wa_catalog_entry`, `wa_released`, `wa_expire`,
    `wa_snapshot_url`, `wa_changed`) are written when `GITHUB_OUTPUT` is set.

- **Opt-in snapshot cache:** the default `webVersionCache` stays `local`. You
  can instead serve the wa-version HTML snapshot through `RemoteWebCache` to
  avoid loading the live WhatsApp Web page for that build:

    ```js
    const client = new Client({
        // Keep this aligned with webVersion in src/util/Constants.js.
        webVersion: '2.3000.1060835689',
        webVersionCache: {
            type: 'remote',
            // Catalog entries and snapshots carry the -alpha suffix.
            remotePath:
                'https://raw.githubusercontent.com/wppconnect-team/wa-version/main/html/{version}-alpha.html',
            // Fail fast if the snapshot is missing instead of falling back.
            strict: true,
        },
    });
    ```

    Caveats: this is a third-party, community-maintained archive; snapshots
    can be pruned when old builds expire and are not a substitute for testing
    against live WhatsApp Web. `strict: false` (the default) falls back to
    loading WhatsApp Web live when the snapshot cannot be fetched. A
    jsDelivr mirror is available at
    `https://cdn.jsdelivr.net/gh/wppconnect-team/wa-version@main/html/{version}-alpha.html`.

## Verification checklist

- [ ] `node -v` is `>= 22.22.1`.
- [ ] `npm ls whatsapp-web.js` is empty; only `whatsapp-web-next` remains.
- [ ] `client.on('ready')` fires with an existing or fresh session.
- [ ] Sending and receiving a text message works (`!ping` → `pong`).
- [ ] Your media, group and auth code paths still pass.
- [ ] If you use `RemoteAuth`, the optional `archiver` dependency is installed.

## Upstream documentation

- whatsapp-web.js docs: <https://docs.wwebjs.dev/>
- whatsapp-web.js repository: <https://github.com/wwebjs/whatsapp-web.js>
- This repository's README and `HANDOFF.md` for maintainer-level details.
