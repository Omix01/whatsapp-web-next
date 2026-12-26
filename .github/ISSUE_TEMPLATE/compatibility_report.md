---
name: Compatibility report
about: Report a WhatsApp Web version or wa-js engine compatibility problem
title: '[compat] '
labels: compatibility
assignees: ''
---

## Summary

<!-- What stopped working, and when? For example: a WhatsApp Web update
     changed a module id or an engine binding. -->

## Environment

- `whatsapp-web-next` version:
- WhatsApp Web version (`await client.getWWebVersion()`):
- `@wppconnect/wa-js` engine version (if using `client.wpp`):
- Node.js version (`node -v`):
- Active overlay ids (if any):

## Sanitized doctor output

<!-- From a repository clone run `npm run compat:doctor` and paste the JSON.
     It prints only allowlisted versions, overlay ids and the saved audit
     fingerprint/exit code. -->

```json
{}
```

## Minimal reproduction

<!-- A short, self-contained script that shows the problem. -->

```js
// code here
```

## Expected behavior

<!-- What did you expect to happen? -->

## Actual behavior

<!-- What happened instead? Include the error name, message and stack trace. -->

## Privacy checklist

- [ ] I removed phone numbers, JIDs/LIDs, QR codes, session files, tokens and
      message contents from this report.
