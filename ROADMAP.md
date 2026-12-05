# Roadmap

This roadmap is a statement of intent, not a promise of dates. Priorities can
change when WhatsApp Web changes, when a security issue appears, or when the
community brings a compelling use case. Every item is tracked in
[Issues](https://github.com/Omix01/whatsapp-web-next/issues) or
[Discussions](https://github.com/Omix01/whatsapp-web-next/discussions).

## Now

- **Keep compatibility green.** Run the weekly WhatsApp Web version check, test
  new builds, and ship fixes promptly.
- **Make contributions easy.** Maintain templates, a fast CI check, and a
  review turnaround target of five business days.
- **Harden the supply chain.** CodeQL, dependency review, OpenSSF Scorecard,
  Dependabot, and protected releases are enabled.
- **Improve first-run experience.** Keep installation and quick-start docs
  accurate, including the GitHub install fallback.

## Next

- **Communities support.** Complete the remaining community-related client
  features and document their limits.
- **Better typing coverage.** Audit `index.d.ts` against the runtime API and add
  type tests for public structures.
- **Test depth.** Expand unit coverage for message serialization, media
  handling, and authentication strategies that do not require a live account.
- **Migration notes.** Document differences from `whatsapp-web.js` for users
  moving an existing bot.
- **Documentation site.** Publish generated API docs from CI instead of
  committing generated HTML.

## Later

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
