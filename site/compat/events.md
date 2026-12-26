# Events

The public event contract is the 31 `Client` events defined in
`src/util/Constants.js`. They are stable across the `whatsapp-web.js` API and
`whatsapp-web-next`.

## Canonical event list

| Event                       | WPP fallback (planned mapping)                   | Notes                                                           |
| --------------------------- | ------------------------------------------------ | --------------------------------------------------------------- |
| `authenticated`             | `conn.authenticated`                             | Canonical once per page generation                              |
| `auth_failure`              | — (no documented WPP restore-failure event)      | Primary path only                                               |
| `ready`                     | `conn.main_ready`                                | wwebjs `ready` stays authoritative                              |
| `qr`                        | `conn.qrcode_change`, `conn.auth_code_change`    | Never log QR payloads                                           |
| `code`                      | `conn.link_code_change`, `conn.auth_code_change` | Pairing code path; do not emit `code` and `qr` for one attempt  |
| `loading_screen`            | —                                                | Primary path only                                               |
| `disconnected`              | `conn.logout`, `conn.online(false)`              | Never synthesize from one failed health check                   |
| `change_state`              | `conn.stream_info_changed`, `conn.online`        | Unknown WPP enums are ignored                                   |
| `change_battery`            | —                                                | Primary path only                                               |
| `remote_session_saved`      | —                                                | `RemoteAuth` specific                                           |
| `message`                   | `chat.new_message` (`fromMe === false`)          | Dedupe by message id                                            |
| `message_create`            | `chat.new_message` (`fromMe === true`)           | Same id, different canonical type                               |
| `message_ciphertext`        | —                                                | wwebjs-specific placeholder path                                |
| `message_ciphertext_failed` | —                                                | 15 s placeholder timer is wwebjs-specific                       |
| `message_ack`               | `chat.msg_ack_change`                            | One canonical event per id; dedupe by `id + ack`                |
| `message_edit`              | `chat.msg_edited`                                | Dedupe by id + body hash                                        |
| `message_revoke_me`         | `chat.msg_revoke` (`sender_revoke`)              | Map WPP `type` to the me/everyone split                         |
| `message_revoke_everyone`   | `chat.msg_revoke` (`revoke`, `admin_revoke`)     | Same                                                            |
| `message_reaction`          | `chat.new_reaction`                              | Dedupe by message id + sender + text + timestamp                |
| `media_uploaded`            | —                                                | Primary path only                                               |
| `unread_count`              | `chat.unread_count_changed`                      | Payload is a `Chat`, not the WPP event object                   |
| `vote_update`               | `chat.poll_response`                             | Rebuild as `PollVote`; do not leak raw WPP ids                  |
| `call`                      | `call.incoming_call`                             | Map to the `Call` structure                                     |
| `chat_removed`              | —                                                | WPP has a delete action, not a removal event                    |
| `chat_archived`             | —                                                | WPP has an archive action, not an archive-change event          |
| `contact_changed`           | —                                                | Primary path only                                               |
| `group_join`                | `group.participant_changed` (join/add)           | Synthesize a `GroupNotification`; live verification required    |
| `group_leave`               | `group.participant_changed` (leave/remove)       | Substitute `GroupNotification` with remove/leave subtype        |
| `group_admin_changed`       | `group.participant_changed` (promote/demote)     | Subtype promote/demote                                          |
| `group_membership_request`  | —                                                | WPP exposes it as an action, not an event                       |
| `group_update`              | —                                                | No documented WPP event for subject/description/picture changes |

**Coverage:** all 31 events have a primary wwebjs source today. **19** have a
designed WPP fallback mapping, but that canonical-event fallback is **not wired
into `Client` yet**; **12** are wwebjs-internal or have no documented WPP
equivalent. In the planned fallback, the WPP source is used only when the
primary listener is absent for that page generation, and duplicate canonical
emissions are dropped by a ledger.

## Native wa-js events (`client.wpp.on`, opt-in engine)

When `options.wpp.enabled` is `true` and the vendored engine is ready,
`client.wpp.on(...)` forwards native WPP event names through the page bridge.
Verified names from the wa-js documentation include (they are not part of
the canonical `Client` event contract; the bridge transport was live-checked
with a synthetic WPP event, and real `chat.new_message` delivery was observed
once per self-chat text send on 2026-12-26, while receive-side, ack, revoke,
reaction, group, call and pairing WPP events remain unverified live):

- `conn.authenticated`, `conn.main_ready`, `conn.main_loaded`, `conn.online`,
  `conn.logout`, `conn.qrcode_change`, `conn.auth_code_change`,
  `conn.link_code_change`
- `chat.new_message`, `chat.msg_ack_change`, `chat.msg_edited`,
  `chat.msg_revoke`, `chat.new_reaction`, `chat.poll_response`,
  `chat.unread_count_changed`, `chat.new_chat`, `chat.presence_change`
- `group.participant_changed`
- `call.incoming_call`, `call.state_changed`
- `status.sync`, `blocklist.sync`, `order.payment_status`

These names come from the wa-js API as verified in the engine design
investigation; the full contract is the
[wa-js TypeDoc reference](https://wppconnect.io/wa-js/).

## Example

```js
const { Client } = require('whatsapp-web-next');
const client = new Client();

client.on('message', async (msg) => {
    console.log('from:', msg.from, 'body:', msg.body);
});

client.on('message_reaction', (reaction) => {
    console.log('reaction:', reaction.emoji);
});

client.initialize();
```

Never log QR payloads, session data, phone numbers or message contents from
production events into shared issues.
