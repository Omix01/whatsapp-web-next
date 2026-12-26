'use strict';

/**
 * Canonical event bus with a bounded dedupe ledger.
 *
 * `publish()` is the only path that should call `client.emit` for canonical
 * client events once the engine is wired. Event sources (`wwjs` / `wpp`) and
 * other metadata stay internal and are never appended to public listener
 * arguments. Duplicate emissions with the same dedupe key within the TTL are
 * dropped; a generation bump clears the ledger.
 */

const { createHash } = require('node:crypto');
const { normalizeId } = require('./IdentityNormalizer');
const { WppBridgeError } = require('./WppErrors');

const DEFAULT_MAX_ENTRIES = 2000;
const DEFAULT_TTL_MS = 5 * 60 * 1000;

function sha256(value) {
    return createHash('sha256')
        .update(String(value ?? ''), 'utf8')
        .digest('hex');
}

function messageIdOf(payload) {
    if (!payload) return null;
    if (typeof payload === 'string') return normalizeId(payload);
    if (typeof payload !== 'object') return null;
    return (
        normalizeId(payload.id) ||
        normalizeId(payload.msgId) ||
        normalizeId(payload)
    );
}

function groupParticipantsOf(payload, meta) {
    const raw =
        payload?.recipientIds ?? payload?.recipients ?? meta.participants ?? [];
    const list = Array.isArray(raw) ? raw : [raw];
    return list
        .map((participant) => normalizeId(participant))
        .filter((participant) => participant !== null)
        .sort();
}

/**
 * Build the dedupe key for a canonical event, or `null` when the event is not
 * deduped (or the payload lacks the identifiers needed to dedupe safely).
 *
 * Message body hashes are stored instead of raw message text so the ledger
 * never retains message content.
 *
 * @param {string} type - Canonical event name.
 * @param {*} payload - First public event argument.
 * @param {Object} [meta] - Internal metadata (source, generation, ack, ...).
 * @returns {?string}
 */
function dedupeKey(type, payload, meta = {}) {
    const context = meta && typeof meta === 'object' ? meta : {};

    switch (type) {
        case 'message':
        case 'message_create': {
            const id = messageIdOf(payload);
            return id ? `msg:${id}:${type}` : null;
        }
        case 'message_ack': {
            const id = messageIdOf(payload);
            const ack = context.ack !== undefined ? context.ack : payload?.ack;
            if (!id || ack === undefined || ack === null) return null;
            return `ack:${id}:${ack}`;
        }
        case 'message_edit': {
            const id = messageIdOf(payload);
            if (!id) return null;
            const newBody =
                context.newBody !== undefined ? context.newBody : payload?.body;
            return `edit:${id}:${sha256(newBody)}`;
        }
        case 'message_revoke_everyone':
        case 'message_revoke_me': {
            const refId =
                messageIdOf(payload) || messageIdOf(context.revokedMsg);
            if (!refId) return null;
            const kind = type === 'message_revoke_me' ? 'me' : 'everyone';
            return `revoke:${refId}:${kind}`;
        }
        case 'message_reaction': {
            const reaction =
                payload && typeof payload === 'object' ? payload : {};
            const msgId =
                normalizeId(reaction.msgId) ||
                normalizeId(reaction.parentMsgKey) ||
                normalizeId(reaction.id);
            if (!msgId) return null;
            const sender =
                normalizeId(reaction.senderId) ||
                normalizeId(reaction.senderUserJid) ||
                normalizeId(reaction.sender) ||
                '';
            const text =
                reaction.reaction ??
                reaction.reactionText ??
                reaction.text ??
                '';
            const timestamp = reaction.timestamp ?? reaction.t ?? '';
            return `reaction:${msgId}:${sender}:${String(text)}:${String(timestamp)}`;
        }
        case 'unread_count': {
            const chat = payload && typeof payload === 'object' ? payload : {};
            const chatId =
                normalizeId(chat.id) ||
                normalizeId(chat.chatId) ||
                normalizeId(chat);
            const count =
                chat.unreadCount !== undefined
                    ? chat.unreadCount
                    : chat.count !== undefined
                      ? chat.count
                      : context.count;
            if (!chatId || count === undefined || count === null) return null;
            return `unread:${chatId}:${String(count)}`;
        }
        case 'call': {
            const call = payload && typeof payload === 'object' ? payload : {};
            const callId =
                normalizeId(call.id) ||
                normalizeId(call.callId) ||
                normalizeId(call);
            if (!callId) return null;
            const state =
                call.state ?? call.status ?? context.state ?? 'incoming';
            return `call:${callId}:${String(state)}`;
        }
        case 'authenticated':
        case 'ready': {
            const generation =
                context.generation !== undefined ? context.generation : 0;
            return `conn:${type}:${String(generation)}`;
        }
        default:
            break;
    }

    if (typeof type === 'string' && type.startsWith('group_')) {
        const notification =
            payload && typeof payload === 'object' ? payload : {};
        const groupId =
            normalizeId(notification.chatId) ||
            normalizeId(notification.id?.remote) ||
            normalizeId(notification.groupId);
        if (!groupId) return null;
        const action =
            notification.type ??
            notification.subtype ??
            context.action ??
            type.slice('group_'.length);
        const participants = groupParticipantsOf(notification, context);
        const rawTimestamp =
            notification.timestamp ?? notification.t ?? context.timestamp ?? 0;
        const numericTimestamp = Number(rawTimestamp);
        const bucket = Number.isFinite(numericTimestamp)
            ? Math.floor(numericTimestamp / 5)
            : 0;
        return `group:${groupId}:${String(action)}:${participants.join(',')}:${bucket}`;
    }

    return null;
}

class EventBus {
    /**
     * @param {Object} [options]
     * @param {Object} [options.client] - Object with an `emit(type, ...args)` method.
     * @param {Function} [options.emit] - Explicit emitter override.
     * @param {Function} [options.now] - Clock injection for TTL tests.
     * @param {number} [options.maxEntries] - Maximum ledger entries (default 2000).
     * @param {number} [options.ttlMs] - Ledger TTL in ms (default 5 minutes).
     * @param {number} [options.generation] - Initial generation.
     */
    constructor(options = {}) {
        this._client = options.client || null;
        this._emit = typeof options.emit === 'function' ? options.emit : null;
        this._now = typeof options.now === 'function' ? options.now : Date.now;
        this._maxEntries =
            Number.isInteger(options.maxEntries) && options.maxEntries >= 0
                ? options.maxEntries
                : DEFAULT_MAX_ENTRIES;
        this._ttlMs =
            Number.isFinite(options.ttlMs) && options.ttlMs >= 0
                ? options.ttlMs
                : DEFAULT_TTL_MS;
        this._generation =
            Number.isInteger(options.generation) && options.generation >= 0
                ? options.generation
                : 0;
        /** @type {Map<string, number>} */
        this._ledger = new Map();
    }

    get generation() {
        return this._generation;
    }

    get ledgerSize() {
        this._pruneExpired(this._now());
        return this._ledger.size;
    }

    /**
     * Update the generation; a change clears the dedupe ledger.
     *
     * @param {number} generation
     * @returns {number}
     */
    setGeneration(generation) {
        if (!Number.isInteger(generation) || generation < 0) {
            throw new TypeError(
                'EventBus generation must be a non-negative integer.',
            );
        }
        if (generation !== this._generation) {
            this._generation = generation;
            this._ledger.clear();
        }
        return this._generation;
    }

    /**
     * Increment the generation and clear the dedupe ledger.
     *
     * @returns {number}
     */
    bumpGeneration() {
        this._generation += 1;
        this._ledger.clear();
        return this._generation;
    }

    clearLedger() {
        this._ledger.clear();
    }

    /**
     * Publish a single-payload canonical event.
     *
     * @param {string} type
     * @param {*} [payload]
     * @param {Object} [meta] - Internal metadata, never forwarded to listeners.
     * @returns {boolean} `true` when emitted, `false` when deduped.
     */
    publish(type, payload, meta = {}) {
        if (
            arguments.length <= 1 ||
            (arguments.length === 2 && payload === undefined)
        ) {
            return this._dispatch(type, [], meta);
        }
        return this._dispatch(type, [payload], meta);
    }

    /**
     * Publish a canonical event with multiple public arguments.
     *
     * @param {string} type
     * @param {Array<*>} [args]
     * @param {Object} [meta] - Internal metadata, never forwarded to listeners.
     * @returns {boolean}
     */
    publishArgs(type, args = [], meta = {}) {
        if (!Array.isArray(args)) {
            throw new TypeError(
                'EventBus.publishArgs expects an array of arguments.',
            );
        }
        return this._dispatch(type, args.slice(), meta);
    }

    _dispatch(type, args, meta) {
        if (typeof type !== 'string' || type.length === 0) {
            throw new TypeError(
                'EventBus event type must be a non-empty string.',
            );
        }
        if (
            !this._emit &&
            (!this._client || typeof this._client.emit !== 'function')
        ) {
            throw new WppBridgeError(
                'EventBus cannot emit without a client emitter.',
                { code: 'WPP_EVENT_BUS' },
            );
        }

        const context = meta && typeof meta === 'object' ? { ...meta } : {};
        if (context.generation === undefined) {
            context.generation = this._generation;
        }
        if (
            type === 'message_ack' &&
            args.length > 1 &&
            context.ack === undefined
        ) {
            context.ack = args[1];
        }
        if (
            type === 'message_edit' &&
            args.length > 1 &&
            context.newBody === undefined
        ) {
            context.newBody = args[1];
        }
        if (
            type === 'message_revoke_everyone' &&
            args.length > 1 &&
            context.revokedMsg === undefined
        ) {
            context.revokedMsg = args[1];
        }

        const key = dedupeKey(type, args[0], context);
        if (key !== null) {
            if (this._isDuplicate(key)) return false;
            this._remember(key);
        }

        if (this._emit) {
            this._emit(type, ...args);
        } else {
            this._client.emit(type, ...args);
        }
        return true;
    }

    _pruneExpired(now) {
        while (this._ledger.size > 0) {
            const oldestKey = this._ledger.keys().next().value;
            const expiresAt = this._ledger.get(oldestKey);
            if (expiresAt > now) break;
            this._ledger.delete(oldestKey);
        }
    }

    _isDuplicate(key) {
        const now = this._now();
        this._pruneExpired(now);
        const expiresAt = this._ledger.get(key);
        if (expiresAt === undefined) return false;
        this._ledger.delete(key);
        this._ledger.set(key, now + this._ttlMs);
        return true;
    }

    _remember(key) {
        const now = this._now();
        this._ledger.delete(key);
        if (this._ttlMs > 0) {
            this._ledger.set(key, now + this._ttlMs);
        }
        while (this._ledger.size > this._maxEntries) {
            const oldestKey = this._ledger.keys().next().value;
            if (oldestKey === undefined) break;
            this._ledger.delete(oldestKey);
        }
    }
}

module.exports = {
    EventBus,
    dedupeKey,
    DEFAULT_MAX_ENTRIES,
    DEFAULT_TTL_MS,
};
