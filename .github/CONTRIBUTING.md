# Contributing to whatsapp-web-next

Thanks for helping improve `whatsapp-web-next`. This project welcomes pull
requests from everyone — first-time contributors included. You do not need to
open an issue before a small, focused PR.

## Ways to contribute

- **Bug reports** with a minimal reproduction. Use the
  [bug report template](https://github.com/Omix01/whatsapp-web-next/issues/new?template=bug_report.md).
- **Feature requests** describing the use case. Use the
  [feature request template](https://github.com/Omix01/whatsapp-web-next/issues/new?template=feature_request.md).
- **Pull requests** for fixes, compatibility updates, tests, typings, and
  documentation.
- **Triage help** — reproducing issues and confirming reports on other OSes or
  WhatsApp Web versions is valuable.

## Review and merge commitments

- New issues are triaged within **3 business days**.
- Every pull request receives an initial review within **5 business days**.
- Compatibility fixes for new WhatsApp Web builds are prioritized.
- PRs that pass CI, include tests where practical, and follow the guidelines
  below can be merged without extended back-and-forth.

If a PR goes quiet, comment on it with a short status update; maintainers will
respond.

## Development setup

1. Fork and clone the repository, then check out `main`.
2. Install dependencies:

    ```sh
    npm install
    ```

3. Make your change on a topic branch, for example
   `fix/media-upload-timeout`.
4. Run the checks locally:

    ```sh
    npm run self-check   # full offline self-verification gate
    npm run check        # ESLint + Prettier (same check CI runs)
    npm test             # integration suite, requires a live test session
    ```

5. Open a pull request against `main`.

Node.js `v22.22.1` or newer is required. Some media features need a local Google
Chrome installation in addition to the bundled Chromium.

## Pull request guidelines

- Keep PRs focused. One logical change per PR, especially for compatibility
  fixes that may need a fast release.
- Use [Conventional Commits](https://www.conventionalcommits.org/) for both the
  PR title and commit messages, e.g. `fix(client): handle socket reconnect`.
  Valid types include `feat`, `fix`, `docs`, `test`, `chore`, and `refactor`.
- Add or update tests when behavior changes. If a test is impractical, explain
  why in the PR description.
- Update `index.d.ts`, `examples/`, or docs when the public API changes.
- Never include credentials, session data (`.wwebjs_auth/`), or phone numbers in
  a PR or issue.
- Do not modify `LICENSE` or remove existing copyright headers.

## Commit and branch conventions

- Branch from `main`; rebase rather than merge when keeping a branch current.
- Squash fixup commits before review when convenient.
- Link related issues with `closes #123` or `fixes #123`.

## Code style

ESLint and Prettier define the style. Run `npm run format` to apply Prettier
automatically, then `npm run check` to verify. CI enforces both linting and
formatting, so PRs with style failures will not be merged.

## Tests

The test suite in `tests/` is an integration suite. It needs a live WhatsApp
test session and the environment variables documented in `.env.example`:

```sh
cp .env.example .env   # then fill in WWEBJS_TEST_REMOTE_ID and WWEBJS_TEST_CLIENT_ID
npm test
npx mocha --grep "sendMessage"   # tests matching a name
```

CI does **not** run this suite because it requires account credentials. CI runs
`npm run check` (ESLint + Prettier) and verifies the npm package contents. When
your change affects live behavior, describe the manual test you ran in the PR.
Unit tests must not depend on network access.

## Questions and support

General questions belong in
[GitHub Discussions](https://github.com/Omix01/whatsapp-web-next/discussions),
not the issue tracker. See [SUPPORT.md](SUPPORT.md) for details.

## License

By contributing, you agree that your contributions are licensed under the
Apache License, Version 2.0, the same license as the project. See
[`LICENSE`](../LICENSE) and [`NOTICE`](../NOTICE).
