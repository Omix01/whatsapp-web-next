# Migrate from camouchat-whatsapp

**Support level: T2 — Migration guide + mapping.**

[camouchat-whatsapp](https://github.com/CamouChat-Team/camouchat-whatsapp) is a
Python project that combines a high-level Python API with WA-JS in the browser —
the same underlying browser-side building block as `whatsapp-web-next`'s opt-in
`client.wpp` facade.

## Who this is for

Python teams on camouchat-whatsapp who want the same WA-JS integration without
maintaining their own browser/WA-JS plumbing, or who are comparing architectures.

## Shared architecture

| Layer           | camouchat-whatsapp (Python)        | whatsapp-web-next (Node.js)                                      |
| --------------- | ---------------------------------- | ---------------------------------------------------------------- |
| Runtime         | Python                             | Node.js ≥ 22.22.1                                                |
| Browser         | Playwright                         | Puppeteer-managed Chrome                                         |
| WhatsApp bridge | WA-JS (`window.WPP`)               | `window.WWebJS` by default; opt-in pinned WA-JS via `client.wpp` |
| Public API      | Python controllers and API modules | `Client` + structures, plus opt-in `client.wpp.*`                |
| Session storage | Project-specific storage           | `LocalAuth` / `RemoteAuth`                                       |

Because both projects rely on WA-JS, the **conceptual** API surface is closest
to the opt-in [wa-js migration](/migrate/wa-js); the remaining difference is
Python vs. Node.js.

## Mapping

| camouchat-whatsapp module / controller (documented areas) | whatsapp-web-next equivalent (opt-in where noted)                                                                               |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| WA-JS integration layer                                   | Vendored `@wppconnect/wa-js@4.4.3` bundle + opt-in `client.wpp` (live-validated reads + self-chat text send; fallbacks pending) |
| Chat API controllers                                      | `client.getChats()`, `client.getChatById()`, `Chat` structure                                                                   |
| Message API controllers                                   | `client.on('message')`, `msg.reply()`, `client.sendMessage()`                                                                   |
| Controller / dispatcher layer                             | Your Node.js handlers around `Client` events                                                                                    |
| Storage layer                                             | Auth strategies + your own store for application data                                                                           |

If you need an exact module-by-module map, open a documentation issue with the
module list from your version of camouchat-whatsapp.

## Limitations and non-goals

- No Python compatibility layer; this is a rewrite to Node.js.
- `client.wpp` is opt-in (`options.wpp.enabled: true`, default `false`) and was
  live-validated on WhatsApp Web `2.3000.1060839729` on 2026-12-26 (reads,
  self-chat text send, page reload re-injection, pre-auth QR typed error);
  media/reaction sends, canonical and pairing-event fallbacks and
  failure-driven rollback are still pending live validation. By default only
  the wwebjs-compatible surface is active.
- No code reuse from camouchat-whatsapp without a licence check (docs-only
  mapping by default).
- Buttons and lists are deprecated by WhatsApp.

## Verification checklist

- [ ] Your controller responsibilities are mapped to `Client` events/methods.
- [ ] WA-JS calls you rely on have names in the
      [wa-js namespace list](/migrate/wa-js#namespaces-exposed-through-client-wpp).
- [ ] Session storage is migrated or a fresh login is accepted.
- [ ] Runtime deployment is Node.js ≥ 22.22.1 + Chrome.

## Upstream documentation

- Organisation: <https://github.com/CamouChat-Team>
- Repository: <https://github.com/CamouChat-Team/camouchat-whatsapp>
