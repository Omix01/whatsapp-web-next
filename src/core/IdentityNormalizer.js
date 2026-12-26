'use strict';

/**
 * Identity and model normalization for the optional wa-js engine bridge.
 *
 * This is the single place that converts WhatsApp identifier shapes
 * (`_serialized`, `$1`, `user`/`server`, `Wid`, `MsgKey`, plain strings) to
 * stable strings, converts public wwebjs structures to WPP arguments, and
 * rebuilds public structures from serialized WPP snapshots.
 *
 * The live compatibility of serialized WPP snapshots is not verified yet; the
 * module works offline with the shapes the future page bridge is expected to
 * forward.
 */

const Message = require('../structures/Message');
const Chat = require('../structures/Chat');
const Contact = require('../structures/Contact');
const GroupNotification = require('../structures/GroupNotification');
const MessageMedia = require('../structures/MessageMedia');
const ChatFactory = require('../factories/ChatFactory');
const ContactFactory = require('../factories/ContactFactory');
const { WppSerializationError, WppBridgeError } = require('./WppErrors');

const MAX_ARG_DEPTH = 20;
const DEFAULT_LID_CACHE_TTL_MS = 60 * 1000;
const DEFAULT_LID_CACHE_MAX_ENTRIES = 500;

const MESSAGE_HINTS = [
    'body',
    'caption',
    'mediaKey',
    'directPath',
    'from',
    'to',
    'fromMe',
    'hasMedia',
    'mentionedIds',
    'quotedMsg',
    'pollName',
    'eventName',
];
const CHAT_HINTS = [
    'formattedTitle',
    'isReadOnly',
    'unreadCount',
    'archive',
    'pin',
    'isLocked',
    'isMuted',
    'muteExpiration',
    'msgs',
    'groupMetadata',
    'lastMessage',
    'contact',
];
const CONTACT_HINTS = [
    'userid',
    'pushname',
    'isBusiness',
    'isEnterprise',
    'isMe',
    'isUser',
    'isWAContact',
    'isMyContact',
    'verifiedName',
    'sectionHeader',
    'statusMute',
];

function nonEmptyString(value) {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
}

/**
 * Convert a supported WhatsApp identifier shape to its stable string form.
 *
 * @param {*} value - `_serialized`, `$1`, `{ user, server }`, `Wid`, `MsgKey`
 *   or a plain string/number.
 * @returns {?string} Normalized identifier, or `null` when it cannot be read.
 */
function normalizeId(value) {
    if (value === null || value === undefined) return null;
    if (typeof value === 'string') return nonEmptyString(value);
    if (typeof value === 'number') {
        return Number.isFinite(value) ? String(value) : null;
    }
    if (typeof value !== 'object') return null;

    const serialized =
        nonEmptyString(value._serialized) || nonEmptyString(value.$1);
    if (serialized) return serialized;

    const user = nonEmptyString(value.user);
    const server = nonEmptyString(value.server);
    if (user && server) return `${user}@${server}`;

    if (value.remote && nonEmptyString(value.id)) {
        const remote = normalizeId(value.remote);
        if (remote) {
            const fromMe = value.fromMe === true ? 'true' : 'false';
            return `${fromMe}_${remote}_${nonEmptyString(value.id)}`;
        }
    }

    return null;
}

function hasAnyKey(value, keys) {
    return keys.some(
        (key) =>
            Object.prototype.hasOwnProperty.call(value, key) &&
            value[key] !== undefined,
    );
}

function classifySnapshot(snapshot) {
    if (hasAnyKey(snapshot, CHAT_HINTS)) return 'chat';
    if (hasAnyKey(snapshot, CONTACT_HINTS)) return 'contact';
    if (
        hasAnyKey(snapshot, MESSAGE_HINTS) ||
        (hasAnyKey(snapshot, ['t', 'timestamp']) &&
            hasAnyKey(snapshot, ['type', 'ack', 'from', 'to']))
    ) {
        return 'message';
    }
    if (snapshot.id !== undefined && snapshot.ack !== undefined) {
        return 'send';
    }
    return 'raw';
}

function snapshotObject(value) {
    if (value === null || typeof value !== 'object') return value;
    if (typeof value.serialize === 'function') {
        try {
            return value.serialize();
        } catch (error) {
            throw new WppSerializationError(
                'Failed to serialize a WPP result.',
                { cause: error },
            );
        }
    }
    if (typeof value.toJSON === 'function') {
        try {
            return value.toJSON();
        } catch (error) {
            throw new WppSerializationError(
                'Failed to serialize a WPP result.',
                { cause: error },
            );
        }
    }
    return value;
}

function normalizeChatId(snapshot) {
    if (typeof snapshot.id === 'string') {
        return { ...snapshot, id: { _serialized: snapshot.id } };
    }
    return snapshot;
}

function normalizeMessageSnapshot(snapshot) {
    if (typeof snapshot.id === 'string') {
        const serialized = snapshot.id;
        const firstSeparator = serialized.indexOf('_');
        const lastSeparator = serialized.lastIndexOf('_');
        let id = { _serialized: serialized };
        if (firstSeparator > 0 && lastSeparator > firstSeparator) {
            const fromMe = serialized.slice(0, firstSeparator);
            const remote = serialized.slice(firstSeparator + 1, lastSeparator);
            const msgId = serialized.slice(lastSeparator + 1);
            if ((fromMe === 'true' || fromMe === 'false') && remote && msgId) {
                id = {
                    _serialized: serialized,
                    fromMe: fromMe === 'true',
                    remote,
                    id: msgId,
                };
            }
        }
        return { ...snapshot, id };
    }
    return snapshot;
}

function isStructure(value) {
    return (
        value instanceof Message ||
        value instanceof Chat ||
        value instanceof Contact ||
        value instanceof GroupNotification
    );
}

function convertArg(value, depth, seen) {
    if (value === null) return null;
    const valueType = typeof value;
    if (
        valueType === 'string' ||
        valueType === 'number' ||
        valueType === 'boolean'
    ) {
        return value;
    }
    if (valueType === 'undefined') return undefined;
    if (valueType === 'function' || valueType === 'symbol') {
        throw new WppSerializationError(
            `Arguments cannot contain ${valueType} values.`,
        );
    }
    if (valueType === 'bigint') {
        throw new WppSerializationError(
            'Arguments cannot contain bigint values.',
        );
    }
    if (depth > MAX_ARG_DEPTH) {
        throw new WppSerializationError(
            'Argument exceeds the maximum nesting depth.',
        );
    }
    if (value instanceof MessageMedia) {
        return {
            mimetype: value.mimetype,
            filename: value.filename ?? null,
            data: value.data,
        };
    }
    if (isStructure(value)) {
        const id =
            normalizeId(value.id) ||
            normalizeId(value.chatId) ||
            normalizeId(value.wid);
        if (!id) {
            throw new WppSerializationError(
                'Structure argument is missing a serializable id.',
            );
        }
        return id;
    }
    if (value instanceof Date) {
        return value.toISOString();
    }
    if (seen.has(value)) {
        throw new WppSerializationError(
            'Arguments cannot contain circular references.',
        );
    }
    seen.add(value);
    try {
        if (Array.isArray(value)) {
            return value.map((item) => convertArg(item, depth + 1, seen));
        }
        if (value instanceof Map) {
            const result = {};
            for (const [key, entry] of value.entries()) {
                result[String(key)] = convertArg(entry, depth + 1, seen);
            }
            return result;
        }
        if (value instanceof Set) {
            return Array.from(value, (item) =>
                convertArg(item, depth + 1, seen),
            );
        }
        const result = {};
        for (const [key, entry] of Object.entries(value)) {
            result[key] = convertArg(entry, depth + 1, seen);
        }
        return result;
    } finally {
        seen.delete(value);
    }
}

class IdentityNormalizer {
    /**
     * @param {Object} [options]
     * @param {Object} [options.client] - Client used to rebuild public models.
     * @param {Function} [options.now] - Clock injection for cache tests.
     * @param {number} [options.lidPnTtlMs] - LID/PN cache TTL.
     * @param {number} [options.lidPnMaxEntries] - Bounded cache entries.
     */
    constructor(options = {}) {
        this.client = options.client || null;
        this._now = typeof options.now === 'function' ? options.now : Date.now;
        this._lidTtlMs =
            Number.isFinite(options.lidPnTtlMs) && options.lidPnTtlMs > 0
                ? options.lidPnTtlMs
                : DEFAULT_LID_CACHE_TTL_MS;
        this._lidMaxEntries =
            Number.isInteger(options.lidPnMaxEntries) &&
            options.lidPnMaxEntries > 0
                ? options.lidPnMaxEntries
                : DEFAULT_LID_CACHE_MAX_ENTRIES;
        /** @type {Map<string, { value: string, expiresAt: number }>} */
        this._lidCache = new Map();
    }

    /**
     * Normalize a supported identifier to its stable string form.
     *
     * @param {*} value
     * @returns {?string}
     */
    normalizeId(value) {
        return normalizeId(value);
    }

    /**
     * Convert a public wwebjs value to a bridge-safe WPP argument.
     *
     * @param {*} value
     * @returns {*}
     */
    toWppArg(value) {
        return convertArg(value, 0, new WeakSet());
    }

    /**
     * Rebuild a public wwebjs structure from a serialized WPP result.
     *
     * Send results (`{ id, ack, ... }`) resolve through `getMessageById` by
     * default; pass `{ raw: true }` to receive the plain snapshot instead.
     *
     * @param {*} value
     * @param {Object} [options]
     * @param {boolean} [options.raw=false] - Return the plain snapshot.
     * @param {'message'|'chat'|'contact'|'send'} [options.kind] - Force model
     *   kind instead of shape-based detection.
     * @returns {*}
     */
    fromWppResult(value, options = {}) {
        if (Array.isArray(value)) {
            return value.map((item) => this.fromWppResult(item, options));
        }
        if (isStructure(value)) {
            return options.raw ? snapshotObject(value) : value;
        }

        const snapshot = snapshotObject(value);
        if (options.raw) return snapshot;
        if (snapshot === null || typeof snapshot !== 'object') return snapshot;
        if (Array.isArray(snapshot)) return snapshot;

        const kind = options.kind || classifySnapshot(snapshot);
        if (kind === 'message') {
            return new Message(this.client, normalizeMessageSnapshot(snapshot));
        }
        if (kind === 'chat') {
            return ChatFactory.create(this.client, normalizeChatId(snapshot));
        }
        if (kind === 'contact') {
            return ContactFactory.create(
                this.client,
                normalizeChatId(snapshot),
            );
        }
        if (kind === 'send') {
            return this._resolveSendResult(snapshot);
        }
        return snapshot;
    }

    _resolveSendResult(snapshot) {
        const id = normalizeId(snapshot.id);
        if (!id) {
            throw new WppSerializationError(
                'Send result does not contain a readable message id.',
            );
        }
        if (!this.client || typeof this.client.getMessageById !== 'function') {
            throw new WppBridgeError(
                'Client.getMessageById is required to normalize send results.',
                { code: 'WPP_BRIDGE' },
            );
        }
        return this.client.getMessageById(id);
    }

    /**
     * Store a LID/PN pair in the bounded cache (both lookup directions).
     *
     * @param {Object} mapping - Object with `lid` plus `pn` (or `phone`).
     * @returns {boolean} `true` when both identifiers were usable.
     */
    rememberLidPn(mapping) {
        if (!mapping || typeof mapping !== 'object') return false;
        const lid = normalizeId(mapping.lid);
        const pn = normalizeId(mapping.pn ?? mapping.phone);
        if (!lid || !pn) return false;

        const expiresAt = this._now() + this._lidTtlMs;
        this._setLidEntry(lid, pn, expiresAt);
        this._setLidEntry(pn, lid, expiresAt);
        return true;
    }

    /**
     * Look up the cached counterpart of a LID or phone-number identifier.
     *
     * @param {*} identifier
     * @returns {?string}
     */
    lookupLidPn(identifier) {
        const key = normalizeId(identifier);
        if (!key) return null;
        const entry = this._lidCache.get(key);
        if (!entry) return null;
        if (entry.expiresAt <= this._now()) {
            this._lidCache.delete(key);
            return null;
        }
        return entry.value;
    }

    /**
     * Drop every cached LID/PN entry.
     */
    clearLidPnCache() {
        this._lidCache.clear();
    }

    get lidPnCacheSize() {
        return this._lidCache.size;
    }

    _setLidEntry(key, value, expiresAt) {
        this._lidCache.delete(key);
        this._lidCache.set(key, { value, expiresAt });
        while (this._lidCache.size > this._lidMaxEntries) {
            const oldest = this._lidCache.keys().next().value;
            if (oldest === undefined) break;
            this._lidCache.delete(oldest);
        }
    }
}

module.exports = {
    IdentityNormalizer,
    normalizeId,
};
