# Governance

`whatsapp-web-next` is an independent, community-maintained project. This
document explains who can make which decisions and how contributors can earn
more responsibility. It is intentionally lightweight: the project favors
shipping fixes over process for its own sake.

## Roles

### Users

Anyone who uses the library. Users can open issues, start discussions, and
report security problems through the process in [`SECURITY.md`](.github/SECURITY.md).

### Contributors

Anyone who has had a pull request, documentation change, or triage report
accepted. Contributors may:

- propose and implement changes,
- review pull requests in their area of experience,
- help reproduce and label issues.

### Triagers

Contributors who have shown consistent, careful involvement and are invited by
a maintainer. Triagers may label and close issues, manage discussions, and
route pull requests to the right reviewer.

### Maintainers

Maintainers have write access and are responsible for:

- reviewing and merging pull requests,
- cutting releases and compatibility updates,
- maintaining CI, security settings, and repository automation,
- enforcing the [Code of Conduct](.github/CODE_OF_CONDUCT.md).

The current maintainer is [@Omix01](https://github.com/Omix01). The list of
people with write access is always visible in the repository's collaborator
settings.

## Decision making

The project uses **lazy consensus**:

1. A proposal is made in an issue, discussion, or pull request.
2. Maintainers and contributors discuss it in public for at least **5 business
   days** for user-visible API changes. Small fixes do not need a waiting
   period.
3. If no maintainer objects with a technical reason, the proposal is accepted.
4. An objection must include a concrete concern (compatibility, security,
   maintenance cost, or user impact), not a preference for a different style.

Maintainers make the final call when consensus is not reached. Decisions are
recorded in the relevant issue or pull request so the reasoning is searchable
later.

## Compatibility and release decisions

- Fixes for a broken WhatsApp Web build take priority over feature work.
- Breaking API changes require a major release and a migration note.
- Security fixes may be prepared privately and released before public
  discussion.
- A release is cut only from `main` after CI passes.
- Version bumps are prepared in a `release/vX.Y.Z` pull request. Merging it
  publishes to npm with provenance, creates the tag, and writes the release
  notes.

## Becoming a maintainer

Maintainers are added when:

- the contributor has a track record of high-quality reviews and changes,
- they have demonstrated good judgment on compatibility and security,
- they are willing to share the on-call and release workload,
- existing maintainers agree by lazy consensus.

Maintainer access is removed after **6 months of inactivity**, after a
Code of Conduct violation, or at the maintainer's request. Access can be
restored after a conversation about current availability.

## Changes to this document

Governance changes are proposed by pull request and follow the same lazy
consensus process. Substantive changes should stay open for **7 days** so the
community can respond.

## License

This project and all contributions are licensed under the Apache License,
Version 2.0. See [`LICENSE`](LICENSE) and [`NOTICE`](NOTICE).
