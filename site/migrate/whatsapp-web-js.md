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
   `webVersionCache`, align them with the version pinned by this package —
   otherwise you force a WhatsApp Web build that may not match the bridge.

5. **Review deprecations.** Buttons and lists are deprecated by WhatsApp and may
   stop rendering for recipients. Prefer plain text, media and polls.

6. **Handle `null` contacts.** Do not assume `getContact()` throws for stale ids
   or missing contacts; guard for `null`.

7. **Check the event handlers.** Behaviour is compatible, but read
   [Events](/compat/events) for the 31 names and the planned wa-js fallback
   notes.

## Limitations and differences

- **Not affiliated** with WhatsApp, Meta or the `whatsapp-web.js` maintainers.
- **Version cadence:** WhatsApp Web version updates arrive as automated PRs and
  releases; review release notes before upgrading in production.
- **Communities** are incomplete.
- **Catalog write APIs** are not guaranteed; verify against current issues before
  relying on them.
- **`*session.json` / `.wwebjs_auth/` session data is personal.** Never commit
  it or paste it into issues.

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
