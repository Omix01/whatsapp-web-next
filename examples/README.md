# Examples

Runnable usage examples for `whatsapp-web-next`. Every example uses the public
`whatsapp-web.js`-compatible `Client` API.

> **Before you run an example:** read the project
> [disclaimer](../README.md#disclaimer). Examples launch a real WhatsApp Web
> session, may require scanning a QR code (or pairing), and can send real
> messages when triggered. Use a test account first. Never commit
> `.wwebjs_auth/`, `.env`, phone numbers, LIDs/JIDs, QR codes, or session data.

## Run from a repository clone

Requires Node.js `>=22.22.1`.

```sh
npm install
node examples/example.js
```

Examples work from any working directory, but `LocalAuth` stores its session in
`.wwebjs_auth/` relative to the directory you launch from (ignored by git).

## What is here

| Example                    | What it shows                                                                                                                                                                                                                                                                                                                                                                    |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`example.js`](example.js) | Long-form tour of the public API: connection/auth events, message and group events, and chat commands such as `!ping`, `!echo`, `!sendto`, `!subject`, `!groupinfo`, `!chats`, `!mediainfo`, `!streamdownload`, `!location`, `!mentionUsers`, `!buttons`, `!list`, `!sendpoll`, `!vote`, `!edit`, and label helpers. Uses `LocalAuth` and a visible browser (`headless: false`). |
| _More coming_              | Small, focused examples for business workflows (notifications, auto-replies, order/status updates, reporting) should live in this folder as well.                                                                                                                                                                                                                                |

The interactive REPL helper lives in [`tools/shell.js`](../tools/shell.js) and
opens the same `Client` in a Node REPL; run it with `npm run shell` from a
repository clone.

## Adding an example

1. Use a short, descriptive filename under `examples/`, for example
   `examples/auto-reply.js` or `examples/order-notifier.js`.
2. Import the library with `require('../index')` (or
   `require('whatsapp-web-next')` when publishing a standalone snippet).
3. Keep credentials and identifiers out of the file — use environment
   variables or clearly synthetic placeholders such as
   `000000000000000@c.us`.
4. Add the example to the table above and make sure `npm run check` passes.
