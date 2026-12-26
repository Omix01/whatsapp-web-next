# Roadmap

This roadmap is a statement of intent, not a promise of dates. Priorities can
change when WhatsApp Web changes, when a security issue appears, or when the
community brings a compelling use case. Every item is tracked in
[Issues](https://github.com/Omix01/whatsapp-web-next/issues) or
[Discussions](https://github.com/Omix01/whatsapp-web-next/discussions).

## Now

- **Keep `whatsapp-web.js` compatibility green.** Run the weekly WhatsApp Web
  version check, test new builds, and ship fixes promptly.
- **Maintain the documentation hub and ecosystem API matrix.** Keep the 12
  migration guides, generated capability/provenance matrix and stale-asset
  checks in sync with `compat/manifest.json` and `compat/ecosystem-api.json`.
- **Keep the compatibility toolkit tested.** The read-only probe, classifier,
  plan validator/applier, overlay registry and `compat:doctor` live in
  `tools/compat/`; scheduled probe, watch, retirement and upstream-radar
  workflows stay inactive until the runner, labels and token decisions are made.
- **Make contributions easy.** Maintain templates, a fast CI check, and a
  review turnaround target of five business days.
- **Harden the supply chain.** CodeQL, dependency review, OpenSSF Scorecard,
  Dependabot, and protected releases are enabled.
- **Improve first-run experience.** Keep installation and quick-start docs
  accurate, including the GitHub install fallback.

## Next

- **wa-js engine live validation.** The opt-in `client.wpp` facade is wired
  into `Client` behind `options.wpp.enabled: true` (default `false`), using a
  verified vendored `@wppconnect/wa-js@4.4.3` bundle, version-gated loader and
  page bridge. Offline unit tests pass and 2026-12-26 live validation on
  WhatsApp Web `2.3000.1060839729` covered loader/read paths, self-chat text
  sends through both `client.sendMessage()` and
  `client.wpp.chat.sendTextMessage()`, native `chat.new_message` delivery,
  page reload re-injection, and a pre-auth fresh-session `qr` event with typed
  `WPP_UNAVAILABLE`. Media/reaction sends, canonical and pairing-event WPP
  fallbacks, failure-driven rollback to a previous bundle and non-Windows
  platforms remain to be validated before wider rollout or a default change.
- **Compatibility HTTP gateway (optional).** Design an opt-in HTTP surface for
  open-wa/OpenWA-style interop; it is not shipped and is not an in-process
  emulation of another runtime.
- **Communities support.** Complete the remaining community-related client
  features and document their limits.
- **Better typing coverage.** Audit `index.d.ts` against the runtime API and add
  type tests for public structures and client options.
- **Test depth.** Expand unit coverage for message serialization, media
  handling, and authentication strategies that do not require a live account.

## Later

- **Compatibility adapter feasibility.** Evaluate per-project shims for Node
  projects only where the mapping can be maintained honestly; do not promise
  drop-in execution for different runtimes or SDKs.
- **Plugin hooks.** Explore a small, documented extension surface for message
  middleware without coupling it to internal WhatsApp Web objects.
- **Observability.** Consider opt-in structured logging and metrics for
  long-running bots.
- **Performance.** Profile cold start and message throughput on large accounts.

## How priorities are chosen

1. A WhatsApp Web compatibility break.
2. A security issue.
3. A regression in a supported feature.
4. Community demand with a clear, maintainable use case.
5. Internal quality work that reduces future breakage.

## Proposing a roadmap change

Open a discussion in **Ideas**, describe the problem and the users affected,
and link any related issues. Maintainers will respond with a decision or move
the item into **Next** when there is a concrete design and someone willing to
help implement it.
