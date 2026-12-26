'use strict';

/**
 * Page-side dispatcher for the optional wa-js engine.
 *
 * Evaluated in the page after `window.WPP` is ready. It never mutates WPP or
 * WWebJS; it only resolves calls, serializes snapshots and forwards native WPP
 * events to the Node-side bridge through `window.__wwjsWppEmit`.
 */
exports.LoadWppBridge = () => {
    const BRIDGE_VERSION = 1;
    const MAX_PATH_DEPTH = 4;
    const MAX_ARG_DEPTH = 4;
    const MAX_SERIALIZE_DEPTH = 6;
    const MAX_ARGS_BYTES = 1024 * 1024;
    const MAX_EVENTS = 50;
    const SEGMENT_PATTERN = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
    const BLOCKED_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);
    const EVENT_PATTERN = /^[A-Za-z0-9_.:-]{1,80}$/;
    const TOKEN_PATTERN = /^[A-Za-z0-9_.:-]{1,120}$/;

    if (
        window.__wwjsWppBridge &&
        window.__wwjsWppBridge.version === BRIDGE_VERSION
    ) {
        return;
    }

    /** @type {Map<string, Map<string, Function>>} */
    const subscriptions = new Map();
    let eventCount = 0;

    function errorResult(name, message) {
        return {
            ok: false,
            error: {
                name: String(name || 'Error').slice(0, 80),
                message: String(message || 'wa-js bridge error').slice(0, 500),
            },
        };
    }

    function serialize(value, depth = 0, seen = new WeakSet()) {
        if (
            value === null ||
            typeof value === 'string' ||
            typeof value === 'number' ||
            typeof value === 'boolean'
        ) {
            if (typeof value === 'number' && !Number.isFinite(value)) {
                return null;
            }
            return value;
        }
        if (typeof value === 'bigint') return value.toString();
        if (typeof value === 'undefined' || typeof value === 'function') {
            return undefined;
        }
        if (typeof value === 'symbol') return String(value);
        if (depth >= MAX_SERIALIZE_DEPTH) {
            return '[max-depth]';
        }
        if (seen.has(value)) return '[circular]';
        seen.add(value);
        try {
            if (typeof value.toJSON === 'function') {
                const jsonValue = value.toJSON();
                if (jsonValue !== value) {
                    return serialize(jsonValue, depth + 1, seen);
                }
            }
            if (typeof value.serialize === 'function') {
                return serialize(value.serialize(), depth + 1, seen);
            }
            if (Array.isArray(value)) {
                return value.map((item) => serialize(item, depth + 1, seen));
            }
            if (value instanceof Map) {
                const result = {};
                for (const [key, entry] of value.entries()) {
                    result[String(key)] = serialize(entry, depth + 1, seen);
                }
                return result;
            }
            if (value instanceof Set) {
                return Array.from(value.values(), (entry) =>
                    serialize(entry, depth + 1, seen),
                );
            }
            if (typeof value._serialized === 'string') {
                return value._serialized;
            }
            if (typeof value.$1 === 'string') {
                return value.$1;
            }
            const result = {};
            for (const [key, entry] of Object.entries(value)) {
                const serialized = serialize(entry, depth + 1, seen);
                if (typeof serialized !== 'undefined') {
                    result[key] = serialized;
                }
            }
            return result;
        } finally {
            seen.delete(value);
        }
    }

    function assertArgsSerializable(value, depth, seen, label) {
        const kind = typeof value;
        if (kind === 'function' || kind === 'symbol' || kind === 'bigint') {
            throw new Error(`Argument ${label} has unsupported type ${kind}.`);
        }
        if (value === null || kind !== 'object') return;
        if (depth > MAX_ARG_DEPTH) {
            throw new Error(`Argument ${label} exceeds the maximum depth.`);
        }
        if (seen.has(value)) {
            throw new Error(`Argument ${label} contains a circular reference.`);
        }
        seen.add(value);
        try {
            if (Array.isArray(value)) {
                value.forEach((item, index) =>
                    assertArgsSerializable(
                        item,
                        depth + 1,
                        seen,
                        `${label}[${index}]`,
                    ),
                );
            } else if (value instanceof Map) {
                for (const [key, entry] of value.entries()) {
                    assertArgsSerializable(
                        key,
                        depth + 1,
                        seen,
                        `${label}<key>`,
                    );
                    assertArgsSerializable(
                        entry,
                        depth + 1,
                        seen,
                        `${label}<value>`,
                    );
                }
            } else if (value instanceof Set) {
                let index = 0;
                for (const entry of value.values()) {
                    assertArgsSerializable(
                        entry,
                        depth + 1,
                        seen,
                        `${label}[${index++}]`,
                    );
                }
            } else {
                for (const [key, entry] of Object.entries(value)) {
                    assertArgsSerializable(
                        entry,
                        depth + 1,
                        seen,
                        `${label}.${key}`,
                    );
                }
            }
        } finally {
            seen.delete(value);
        }
    }

    function validateArgs(args) {
        if (!Array.isArray(args)) {
            throw new Error('WPP bridge arguments must be an array.');
        }
        const seen = new WeakSet();
        args.forEach((arg, index) =>
            assertArgsSerializable(arg, 0, seen, `args[${index}]`),
        );
        let encoded;
        try {
            encoded = JSON.stringify(args);
        } catch (error) {
            throw new Error('WPP bridge arguments cannot be serialized.', {
                cause: error,
            });
        }
        if (typeof encoded !== 'string' || encoded.length > MAX_ARGS_BYTES) {
            throw new Error('WPP bridge arguments exceed the 1 MB limit.');
        }
    }

    function validatePath(path) {
        if (
            !Array.isArray(path) ||
            path.length === 0 ||
            path.length > MAX_PATH_DEPTH
        ) {
            throw new Error(
                `WPP bridge path must contain 1-${MAX_PATH_DEPTH} segments.`,
            );
        }
        for (const segment of path) {
            if (
                typeof segment !== 'string' ||
                !SEGMENT_PATTERN.test(segment) ||
                BLOCKED_SEGMENTS.has(segment)
            ) {
                throw new Error('Invalid or blocked WPP bridge path.');
            }
        }
    }

    async function call(path, args) {
        try {
            validatePath(path);
            validateArgs(args);
            const root = window.WPP;
            if (
                !root ||
                (typeof root !== 'object' && typeof root !== 'function')
            ) {
                return errorResult(
                    'WppUnavailableError',
                    'window.WPP is not available.',
                );
            }
            let parent = null;
            let current = root;
            for (const segment of path) {
                if (
                    current === null ||
                    (typeof current !== 'object' &&
                        typeof current !== 'function') ||
                    !Object.prototype.hasOwnProperty.call(current, segment)
                ) {
                    return errorResult(
                        'WppBridgeError',
                        `WPP path not found: ${path.join('.')}`,
                    );
                }
                parent = current;
                current = current[segment];
            }
            if (typeof current === 'function') {
                current = await current.apply(parent, args);
            } else if (args.length > 0) {
                return errorResult(
                    'WppBridgeError',
                    `WPP target is not callable: ${path.join('.')}`,
                );
            }
            return { ok: true, value: serialize(current) };
        } catch (error) {
            return errorResult(
                error && error.name,
                error && error.message ? error.message : String(error),
            );
        }
    }

    function subscribe(token, event) {
        if (typeof token !== 'string' || !TOKEN_PATTERN.test(token)) {
            throw new Error('WPP subscription token is invalid.');
        }
        if (typeof event !== 'string' || !EVENT_PATTERN.test(event)) {
            throw new Error('WPP subscription event is invalid.');
        }
        let events = subscriptions.get(token);
        if (events && events.has(event)) return;
        if (eventCount >= MAX_EVENTS) {
            throw new Error(
                `WPP subscription limit of ${MAX_EVENTS} events reached.`,
            );
        }
        const root = window.WPP;
        if (!root || typeof root.on !== 'function') {
            throw new Error('window.WPP.on is not available.');
        }
        const handler = (...args) => {
            try {
                const payload =
                    args.length === 1 ? serialize(args[0]) : serialize(args);
                const emit = window.__wwjsWppEmit;
                if (typeof emit === 'function') {
                    Promise.resolve(emit(token, event, payload)).catch(
                        () => {},
                    );
                }
            } catch (ignoredError) {
                // A listener/serialization failure must never break WPP.
            }
        };
        root.on(event, handler);
        if (!events) {
            events = new Map();
            subscriptions.set(token, events);
        }
        events.set(event, handler);
        eventCount += 1;
    }

    function unsubscribe(token, event) {
        const events = subscriptions.get(token);
        if (!events || !events.has(event)) return;
        const handler = events.get(event);
        events.delete(event);
        eventCount -= 1;
        if (events.size === 0) subscriptions.delete(token);
        const root = window.WPP;
        if (root && typeof root.off === 'function') {
            try {
                root.off(event, handler);
            } catch (ignoredError) {
                // WPP may have been torn down by a navigation.
            }
        }
    }

    function unsubscribeAll(token) {
        const events = subscriptions.get(token);
        if (!events) return;
        for (const event of Array.from(events.keys())) {
            unsubscribe(token, event);
        }
    }

    function probeBoolean(target, key) {
        if (!target || typeof target !== 'object') return false;
        try {
            const value = target[key];
            if (typeof value === 'function') {
                return value.call(target) === true;
            }
            return value === true;
        } catch (ignoredError) {
            return false;
        }
    }

    function health() {
        const root = window.WPP;
        const conn = root && root.conn;
        let url = '';
        try {
            if (window.location) {
                url = `${window.location.origin || ''}${window.location.pathname || ''}`;
            }
        } catch (ignoredError) {
            url = '';
        }
        return {
            wpp: Boolean(root),
            ready: Boolean(root && root.isReady === true),
            authenticated: probeBoolean(conn, 'isAuthenticated'),
            mainLoaded: probeBoolean(conn, 'isMainLoaded'),
            online: probeBoolean(conn, 'isOnline'),
            url: String(url).slice(0, 200),
        };
    }

    window.__wwjsWppBridge = {
        version: BRIDGE_VERSION,
        call,
        subscribe,
        unsubscribe,
        unsubscribeAll,
        health,
    };
};
