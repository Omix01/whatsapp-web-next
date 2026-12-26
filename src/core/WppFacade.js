'use strict';

/**
 * Recursive Proxy facade for the optional wa-js engine (`client.wpp`).
 *
 * `Client` attaches this facade in its constructor. Calls reject with
 * WppUnavailableError until `client._wppBridge` reports an available engine
 * bundle (opt-in via `options.wpp.enabled`, default false). The engine
 * loader/version gate and the page bridge are separate units.
 *
 * Bridge contract (implemented by the Node-side WppBridge):
 *   - isAvailable(): boolean
 *   - snapshot(): { isReady?: boolean, version?: string, supportedWhatsappWeb?: string, waWebVersion?: string }
 *   - call(path: string[], args: unknown[]): Promise<unknown>
 *   - subscribe(token: string, event: string, handler: Function): void
 *   - unsubscribe(token: string, event: string, handler: Function): void
 */

const {
    WppError,
    WppUnavailableError,
    WppBridgeError,
    WppSerializationError,
} = require('./WppErrors');

const MAX_PATH_DEPTH = 4;
const MAX_PAYLOAD_BYTES = 1024 * 1024;
const MAX_ARG_DEPTH = 20;
const SEGMENT_PATTERN = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const EVENT_PATTERN = /^[A-Za-z0-9_.:-]{1,120}$/;
const BLOCKED_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);
const SCALAR_PROPERTIES = new Set([
    'isAvailable',
    'isReady',
    'version',
    'supportedWhatsappWeb',
    'waWebVersion',
]);
const PATH_ALIASES = new Map([['chat.sendText', 'chat.sendTextMessage']]);
const DEFAULT_WAIT_MS = 30000;
const EMPTY_SNAPSHOT = Object.freeze({
    isReady: false,
    version: null,
    supportedWhatsappWeb: null,
    waWebVersion: null,
});
let facadeCounter = 0;

function getBridge(client) {
    const bridge = client && client._wppBridge;
    return bridge && typeof bridge === 'object' ? bridge : null;
}

function getActionQueue(client) {
    const actions = client && client._core && client._core.actions;
    return actions && typeof actions.run === 'function' ? actions : null;
}

function bridgeIsAvailable(bridge) {
    if (!bridge || typeof bridge.isAvailable !== 'function') return false;
    try {
        return bridge.isAvailable() === true;
    } catch (ignoredError) {
        return false;
    }
}

function safeSnapshotValue(value) {
    return typeof value === 'string' && value.length <= 128 ? value : null;
}

function readSnapshot(bridge) {
    if (!bridgeIsAvailable(bridge) || typeof bridge.snapshot !== 'function') {
        return EMPTY_SNAPSHOT;
    }
    try {
        const snapshot = bridge.snapshot();
        if (!snapshot || typeof snapshot !== 'object') return EMPTY_SNAPSHOT;
        return {
            isReady: snapshot.isReady === true,
            version: safeSnapshotValue(snapshot.version),
            supportedWhatsappWeb: safeSnapshotValue(
                snapshot.supportedWhatsappWeb,
            ),
            waWebVersion: safeSnapshotValue(snapshot.waWebVersion),
        };
    } catch (ignoredError) {
        return EMPTY_SNAPSHOT;
    }
}

function parsePathString(path) {
    if (typeof path !== 'string' || path.length === 0) {
        throw new WppBridgeError(
            'WPP bridge path must be a non-empty string.',
            {
                code: 'WPP_INVALID_PATH',
            },
        );
    }
    return path.split('.');
}

function assertSafePath(segments) {
    if (
        !Array.isArray(segments) ||
        segments.length === 0 ||
        segments.length > MAX_PATH_DEPTH
    ) {
        throw new WppBridgeError(
            `WPP bridge path must contain 1-${MAX_PATH_DEPTH} segments.`,
            { code: 'WPP_INVALID_PATH' },
        );
    }
    for (const segment of segments) {
        if (
            typeof segment !== 'string' ||
            !SEGMENT_PATTERN.test(segment) ||
            BLOCKED_SEGMENTS.has(segment)
        ) {
            throw new WppBridgeError('Invalid or blocked WPP bridge path.', {
                code: 'WPP_INVALID_PATH',
            });
        }
    }
    const alias = PATH_ALIASES.get(segments.join('.'));
    return alias ? alias.split('.') : segments.slice();
}

function assertSerializable(value, seen, depth, label) {
    if (
        typeof value === 'function' ||
        typeof value === 'symbol' ||
        typeof value === 'bigint'
    ) {
        throw new WppSerializationError(
            `Argument ${label} has unsupported type ${typeof value}.`,
        );
    }
    if (value === null || typeof value !== 'object') return;
    if (depth > MAX_ARG_DEPTH) {
        throw new WppSerializationError(
            `Argument ${label} exceeds the maximum nesting depth.`,
        );
    }
    if (seen.has(value)) {
        throw new WppSerializationError(
            `Argument ${label} contains a circular reference.`,
        );
    }
    seen.add(value);
    if (Array.isArray(value)) {
        value.forEach((item, index) =>
            assertSerializable(item, seen, depth + 1, `${label}[${index}]`),
        );
    } else if (value instanceof Map) {
        for (const [key, entryValue] of value.entries()) {
            assertSerializable(key, seen, depth + 1, `${label}<key>`);
            assertSerializable(entryValue, seen, depth + 1, `${label}<value>`);
        }
    } else if (value instanceof Set) {
        let index = 0;
        for (const item of value.values()) {
            assertSerializable(item, seen, depth + 1, `${label}[${index++}]`);
        }
    } else {
        for (const [key, entryValue] of Object.entries(value)) {
            assertSerializable(entryValue, seen, depth + 1, `${label}.${key}`);
        }
    }
    seen.delete(value);
}

function serializeArgs(args) {
    const seen = new WeakSet();
    for (let i = 0; i < args.length; i++) {
        assertSerializable(args[i], seen, 0, `args[${i}]`);
    }
    let json;
    try {
        json = JSON.stringify(args);
    } catch (error) {
        throw new WppSerializationError('Argument serialization failed.', {
            cause: error,
        });
    }
    if (typeof json !== 'string') json = '[]';
    if (Buffer.byteLength(json, 'utf8') > MAX_PAYLOAD_BYTES) {
        throw new WppSerializationError(
            'Argument payload exceeds the 1 MB bridge limit.',
        );
    }
    return JSON.parse(json);
}

function wrapBridgeFailure(error) {
    if (error instanceof WppError) return error;
    const message =
        error && typeof error.message === 'string'
            ? error.message
            : String(error);
    return new WppBridgeError(`WPP bridge call failed: ${message}`, {
        cause: error,
    });
}

/**
 * Create the recursive `client.wpp` facade for a Client instance.
 *
 * @param {object} client
 * @returns {object} recursive facade Proxy
 */
function createWppFacade(client) {
    const token = `wpp-facade-${++facadeCounter}`;
    /** @type {Map<string, Map<Function, { once: boolean, wrapper: Function }>>} */
    const subscriptions = new Map();
    const holder = { root: null };

    function requireBridge() {
        const bridge = getBridge(client);
        if (!bridgeIsAvailable(bridge)) {
            throw new WppUnavailableError();
        }
        return bridge;
    }

    async function invoke(pathSegments, args) {
        const safePath = assertSafePath(pathSegments);
        const safeArgs = serializeArgs(args);
        const bridge = requireBridge();
        if (typeof bridge.call !== 'function') {
            throw new WppBridgeError(
                'The wa-js bridge does not implement call().',
            );
        }
        const execute = () => bridge.call(safePath, safeArgs);
        const queue = getActionQueue(client);
        try {
            if (queue) {
                // Serialize page calls on the normal lane. No per-call timeout
                // until recovery can reconcile a possibly-sent write.
                return await queue.run(execute, { timeoutMs: 0 });
            }
            return await execute();
        } catch (error) {
            throw wrapBridgeFailure(error);
        }
    }

    async function call(path, ...args) {
        return invoke(parsePathString(path), args);
    }

    function assertEvent(event) {
        if (typeof event !== 'string' || !EVENT_PATTERN.test(event)) {
            throw new WppBridgeError('Invalid WPP event name.', {
                code: 'WPP_INVALID_EVENT',
            });
        }
    }

    function bridgeUnsubscribe(event, wrapper) {
        const bridge = getBridge(client);
        if (!bridge || typeof bridge.unsubscribe !== 'function') return;
        try {
            bridge.unsubscribe(token, event, wrapper);
        } catch (ignoredError) {
            // Cleanup is best-effort after a page generation change.
        }
    }

    function removeSubscription(event, handler) {
        const map = subscriptions.get(event);
        if (!map || !map.has(handler)) return false;
        const entry = map.get(handler);
        map.delete(handler);
        if (map.size === 0) subscriptions.delete(event);
        bridgeUnsubscribe(event, entry.wrapper);
        return true;
    }

    function addSubscription(event, handler, once) {
        assertEvent(event);
        if (typeof handler !== 'function') {
            throw new WppBridgeError('WPP event handler must be a function.', {
                code: 'WPP_INVALID_HANDLER',
            });
        }
        const bridge = requireBridge();
        if (typeof bridge.subscribe !== 'function') {
            throw new WppBridgeError(
                'The wa-js bridge does not implement subscribe().',
            );
        }
        let map = subscriptions.get(event);
        if (!map) {
            map = new Map();
            subscriptions.set(event, map);
        }
        if (map.has(handler)) return holder.root;
        const entry = { once, wrapper: null };
        let called = false;
        entry.wrapper = (...payload) => {
            if (once) {
                if (called) return;
                called = true;
                removeSubscription(event, handler);
            }
            try {
                handler(...payload);
            } catch (ignoredError) {
                // Listener failures must never break bridge dispatch.
            }
        };
        map.set(handler, entry);
        try {
            bridge.subscribe(token, event, entry.wrapper);
        } catch (error) {
            map.delete(handler);
            if (map.size === 0) subscriptions.delete(event);
            throw wrapBridgeFailure(error);
        }
        return holder.root;
    }

    function on(event, handler) {
        return addSubscription(event, handler, false);
    }

    function once(event, handler) {
        return addSubscription(event, handler, true);
    }

    function off(event, handler) {
        assertEvent(event);
        if (typeof handler !== 'function') return holder.root;
        removeSubscription(event, handler);
        return holder.root;
    }

    function waitFor(event, timeoutMs = DEFAULT_WAIT_MS) {
        return new Promise((resolve, reject) => {
            let timer = null;
            let settled = false;
            const listener = (payload) => {
                if (settled) return;
                settled = true;
                if (timer) {
                    clearTimeout(timer);
                    timer = null;
                }
                removeSubscription(event, listener);
                resolve(payload);
            };
            try {
                on(event, listener);
            } catch (error) {
                reject(error);
                return;
            }
            const effectiveTimeout =
                typeof timeoutMs === 'number' && Number.isFinite(timeoutMs)
                    ? timeoutMs
                    : DEFAULT_WAIT_MS;
            if (effectiveTimeout >= 0) {
                timer = setTimeout(() => {
                    if (settled) return;
                    settled = true;
                    removeSubscription(event, listener);
                    reject(
                        new WppBridgeError(
                            `Timed out waiting for WPP event ${event}.`,
                            { code: 'WPP_TIMEOUT' },
                        ),
                    );
                }, effectiveTimeout);
                if (typeof timer.unref === 'function') timer.unref();
            }
        });
    }

    function readScalar(property) {
        const bridge = getBridge(client);
        if (property === 'isAvailable') return bridgeIsAvailable(bridge);
        const snapshot = readSnapshot(bridge);
        if (property === 'isReady') return snapshot.isReady;
        return snapshot[property] ?? null;
    }

    const rootMethods = {
        call,
        on,
        once,
        off,
        waitFor,
    };

    function createNamespaceProxy(pathSegments) {
        const target = () => {};
        return new Proxy(target, {
            get(_target, property) {
                if (typeof property === 'symbol') return undefined;
                if (
                    property === 'then' ||
                    property === 'toJSON' ||
                    property === 'inspect'
                ) {
                    return undefined;
                }
                if (pathSegments.length === 0) {
                    if (SCALAR_PROPERTIES.has(property)) {
                        return readScalar(property);
                    }
                    if (Object.hasOwn(rootMethods, property)) {
                        return rootMethods[property];
                    }
                } else if (
                    pathSegments.length === 1 &&
                    pathSegments[0] === 'conn' &&
                    property === 'isReady'
                ) {
                    return readScalar('isReady');
                }
                return createNamespaceProxy([...pathSegments, property]);
            },
            apply(_target, _thisArg, args) {
                return invoke(pathSegments, args);
            },
        });
    }

    holder.root = createNamespaceProxy([]);
    return holder.root;
}

module.exports = {
    createWppFacade,
    MAX_PATH_DEPTH,
    MAX_PAYLOAD_BYTES,
};
