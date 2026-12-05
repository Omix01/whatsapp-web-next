# Security Policy

## Supported versions

Security fixes are applied to the latest published minor release. Older
releases may not receive patches; upgrade to the latest version before
reporting an issue.

## Reporting a vulnerability

Please **do not** open a public issue for a security-sensitive report.

Use GitHub's private vulnerability reporting:

<https://github.com/Omix01/whatsapp-web-next/security/advisories/new>

If private reporting is unavailable, contact the maintainer
[@Omix01](https://github.com/Omix01) through GitHub and ask for a private
channel. Do not include exploit details in a public issue, discussion, or pull
request.

Please include:

- the affected version and environment,
- a description of the impact,
- reproduction steps or a proof of concept,
- any suggested mitigation.

You can expect an initial acknowledgement within **3 business days**. Please
allow time for a fix and coordinated disclosure before publishing details.

## Scope

This policy covers the `whatsapp-web-next` package and the code in this
repository. It does not cover WhatsApp itself, third-party dependencies, or
issues that require compromising the user's own machine or account
credentials. Report vulnerabilities in dependencies to the relevant upstream
project as well.

## Credential and session safety

Session data under `.wwebjs_auth/`, `.wwebjs_cache/`, QR codes, and phone
numbers are sensitive. Never attach them to an issue or pull request. If you
believe a credential was exposed, revoke the session and rotate any related
secrets immediately.
