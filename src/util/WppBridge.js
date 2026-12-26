'use strict';

/**
 * Node-side bridge for the optional wa-js engine.
 *
 * Implements the contract consumed by `createWppFacade`:
 *   - isAvailable()
 *   - snapshot()
 *   - call(path, args)
 *   - subscribe(token, event, handler)
 *   - unsubscribe(token, event, handler)
 *
 * The page bridge (`src/util/Injected/WppBridge.js`) owns `window.WPP` access
 * and forwards native events through the exposed `window.__wwjsWppEmit`
 * function. This class never logs payloads or identifiers.
 */

const { WppBridgeError, WppUnavailableError } = require('../core/WppErrors');
const { LoadWppBridge } = require('./Injected/WppBridge');
const { exposeFunctionIfAbsent } = require('./Puppeteer');

const EMPTY_SNAPSHOT = Object.freeze({
    isReady: false,
    version: null,
    supportedWhatsappWeb: null,
    waWebVersion: null,
});

const EVENT_NAME_PATTERN = /^[A-Za-z0-9_.:-]{1,80}$/;
const TOKEN_PATTERN = /^[A-Za-z0-9_.:-]{1,120}$/;
const SEGMENT_PATTERN = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const BLOCKED_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_PATH_DEPTH = 4;

function subscriptionKey(token, event) {
    return `${token}\u0000${event}`;
}

function safeString(value) {
    return typeof value === 'string' && value.length > 0 && value.length <= 128
        ? value
        : null;
}

function validatePath(path) {
    if (
        !Array.isArray(path) ||
        path.length === 0 ||
        path.length > MAX_PATH_DEPTH ||
        path.some(
            (segment) =>
                typeof segment !== 'string' ||
                !SEGMENT_PATTERN.test(segment) ||
                BLOCKED_SEGMENTS.has(segment),
        )
    ) {
        throw new WppBridgeError('Invalid or blocked WPP bridge path.', {
            code: 'WPP_INVALID_PATH',
        });
    }
}

class WppBridge {
    /**
     * @param {object|null} [client] - Owning Client (diagnostics only).
     * @param {object} [options] - Reserved.
     */
    constructor(client = null, options = {}) {
        this.client = client;
        this.options = options;
        this.page = null;
        this._available = false;
        this._snapshot = { ...EMPTY_SNAPSHOT };
        this._generation = 0;
        this._subscriptions = new Map();
        this._reason = 'not-initialized';
    }

    get generation() {
        return this._generation;
    }

    get unavailableReason() {
        return this._reason;
    }

    isAvailable() {
        return this._available === true && this.page !== null;
    }

    snapshot() {
        return { ...this._snapshot };
    }

    /**
     * Drop every subscription and mark the bridge unavailable without touching
     * the page. Called when a page generation ends or the Client is destroyed.
     */
    beginGeneration() {
        this._generation += 1;
        this._subscriptions.clear();
        this._available = false;
        this._snapshot = { ...EMPTY_SNAPSHOT };
        this._reason = 'generation-changed';
    }

    markUnavailable(reason = 'unavailable') {
        this._available = false;
        this._snapshot = { ...EMPTY_SNAPSHOT };
        this._reason =
            typeof reason === 'string' && reason.length > 0
                ? reason.slice(0, 80)
                : 'unavailable';
    }

    _emitToHandlers(token, event, payload) {
        const entry = this._subscriptions.get(subscriptionKey(token, event));
        if (!entry) return false;
        for (const handler of Array.from(entry.handlers)) {
            try {
                handler(payload);
            } catch (ignoredError) {
                // Listener failures must never break bridge dispatch.
            }
        }
        return true;
    }

    async _detachPageSubscriptions(page, subscriptions) {
        if (
            !page ||
            typeof page.evaluate !== 'function' ||
            subscriptions.length === 0
        ) {
            return;
        }
        const tokens = Array.from(
            new Set(subscriptions.map((entry) => entry.token)),
        );
        try {
            await page.evaluate((activeTokens) => {
                const bridge = window.__wwjsWppBridge;
                if (bridge && typeof bridge.unsubscribeAll === 'function') {
                    for (const token of activeTokens) {
                        bridge.unsubscribeAll(token);
                    }
                }
            }, tokens);
        } catch (ignoredError) {
            // The page may already be navigating/closed.
        }
    }

    async _readInfo() {
        if (!this.page || typeof this.page.evaluate !== 'function') {
            return null;
        }
        return await this.page.evaluate(() => {
            const bridge = window.__wwjsWppBridge;
            if (
                !bridge ||
                typeof bridge !== 'object' ||
                typeof bridge.health !== 'function'
            ) {
                return null;
            }
            const safe = (value) =>
                typeof value === 'string' &&
                value.length > 0 &&
                value.length <= 128
                    ? value
                    : null;
            const root = window.WPP;
            let health;
            try {
                health = bridge.health();
            } catch (ignoredError) {
                health = null;
            }
            return {
                bridgeVersion:
                    typeof bridge.version === 'number' ? bridge.version : null,
                health:
                    health && typeof health === 'object'
                        ? {
                              wpp: Boolean(health.wpp),
                              ready: Boolean(health.ready),
                              authenticated: Boolean(health.authenticated),
                              mainLoaded: Boolean(health.mainLoaded),
                              online: Boolean(health.online),
                              url:
                                  typeof health.url === 'string'
                                      ? health.url.slice(0, 200)
                                      : '',
                          }
                        : null,
                isReady: Boolean(root && root.isReady === true),
                version: safe(root && root.version),
                supportedWhatsappWeb: safe(root && root.supportedWhatsappWeb),
                waWebVersion: safe(window.Debug && window.Debug.VERSION),
            };
        });
    }

    /**
     * Install the page bridge on a page where the wa-js bundle is ready.
     *
     * @param {object} page - Puppeteer Page.
     * @returns {Promise<object>} Result with boolean `available` and optional `reason`.
     */
    async attachPage(page) {
        this._generation += 1;
        this._subscriptions.clear();
        this._available = false;
        this._snapshot = { ...EMPTY_SNAPSHOT };
        this.page = null;

        if (!page || typeof page.evaluate !== 'function') {
            this._reason = 'no-page';
            return { available: false, reason: 'no-page' };
        }

        try {
            await exposeFunctionIfAbsent(
                page,
                '__wwjsWppEmit',
                (token, event, payload) => {
                    if (
                        typeof token !== 'string' ||
                        typeof event !== 'string'
                    ) {
                        return false;
                    }
                    return this._emitToHandlers(token, event, payload);
                },
            );
            await page.evaluate(LoadWppBridge);
            this.page = page;
            const info = await this._readInfo();
            if (
                !info ||
                info.bridgeVersion !== 1 ||
                !info.health ||
                !info.health.wpp
            ) {
                this.page = null;
                this._reason = 'page-bridge-missing';
                return { available: false, reason: 'page-bridge-missing' };
            }
            this._snapshot = {
                isReady: info.isReady === true,
                version: safeString(info.version),
                supportedWhatsappWeb: safeString(info.supportedWhatsappWeb),
                waWebVersion: safeString(info.waWebVersion),
            };
            this._available = true;
            this._reason = null;
            return { available: true, health: info.health };
        } catch (ignoredError) {
            this.page = null;
            this._available = false;
            this._snapshot = { ...EMPTY_SNAPSHOT };
            this._reason = 'bridge-install-failed';
            return { available: false, reason: 'bridge-install-failed' };
        }
    }

    /**
     * Refresh the cached scalar snapshot from the page bridge.
     *
     * @returns {Promise<object|null>}
     */
    async refreshSnapshot() {
        if (!this.isAvailable()) return null;
        try {
            const info = await this._readInfo();
            if (!info || !info.health || !info.health.wpp) {
                this.markUnavailable('page-bridge-missing');
                return null;
            }
            this._snapshot = {
                isReady: info.isReady === true,
                version: safeString(info.version),
                supportedWhatsappWeb: safeString(info.supportedWhatsappWeb),
                waWebVersion: safeString(info.waWebVersion),
            };
            return { ...this._snapshot };
        } catch (ignoredError) {
            this.markUnavailable('bridge-probe-failed');
            return null;
        }
    }

    /**
     * Forward a WPP call through the page bridge.
     *
     * @param {string[]} path
     * @param {unknown[]} args
     * @returns {Promise<unknown>}
     */
    async call(path, args) {
        validatePath(path);
        if (!Array.isArray(args)) {
            throw new WppBridgeError('WPP bridge arguments must be an array.', {
                code: 'WPP_INVALID_ARGS',
            });
        }
        if (!this.isAvailable()) {
            throw new WppUnavailableError();
        }
        let response;
        try {
            response = await this.page.evaluate(
                (segments, callArgs) => {
                    const bridge = window.__wwjsWppBridge;
                    if (!bridge || typeof bridge.call !== 'function') {
                        return {
                            ok: false,
                            error: {
                                name: 'WppUnavailableError',
                                message:
                                    'The wa-js page bridge is not installed.',
                            },
                        };
                    }
                    return bridge.call(segments, callArgs);
                },
                path,
                args,
            );
        } catch (error) {
            throw new WppBridgeError(
                `WPP bridge call failed: ${
                    error && error.message ? error.message : String(error)
                }`,
                { cause: error },
            );
        }
        if (!response || typeof response !== 'object') {
            throw new WppBridgeError(
                'WPP bridge returned an invalid response.',
            );
        }
        if (response.ok === true) {
            return response.value;
        }
        const name =
            response.error && typeof response.error.name === 'string'
                ? response.error.name
                : 'WppBridgeError';
        const message =
            response.error && typeof response.error.message === 'string'
                ? response.error.message
                : 'The wa-js page bridge call failed.';
        if (name === 'WppUnavailableError') {
            throw new WppUnavailableError(message);
        }
        throw new WppBridgeError(message, {
            code: name === 'WppBridgeError' ? undefined : 'WPP_CALL_FAILED',
        });
    }

    /**
     * Register a native WPP event listener. Page subscription is best-effort
     * because the facade API is synchronous; failures roll back the handler.
     *
     * @param {string} token
     * @param {string} event
     * @param {Function} handler
     */
    subscribe(token, event, handler) {
        if (typeof token !== 'string' || !TOKEN_PATTERN.test(token)) {
            throw new WppBridgeError('Invalid WPP subscription token.', {
                code: 'WPP_INVALID_SUBSCRIPTION',
            });
        }
        if (typeof event !== 'string' || !EVENT_NAME_PATTERN.test(event)) {
            throw new WppBridgeError('Invalid WPP subscription event.', {
                code: 'WPP_INVALID_SUBSCRIPTION',
            });
        }
        if (typeof handler !== 'function') {
            throw new WppBridgeError('WPP event handler must be a function.', {
                code: 'WPP_INVALID_HANDLER',
            });
        }
        if (!this.isAvailable()) {
            throw new WppUnavailableError();
        }
        const key = subscriptionKey(token, event);
        let entry = this._subscriptions.get(key);
        if (entry && entry.handlers.has(handler)) return;
        if (!entry) {
            entry = { token, event, handlers: new Set() };
            this._subscriptions.set(key, entry);
            try {
                const pending = this.page.evaluate(
                    (subscriptionToken, eventName) => {
                        const bridge = window.__wwjsWppBridge;
                        if (!bridge || typeof bridge.subscribe !== 'function') {
                            throw new Error(
                                'The wa-js page bridge is not installed.',
                            );
                        }
                        bridge.subscribe(subscriptionToken, eventName);
                    },
                    token,
                    event,
                );
                if (pending && typeof pending.catch === 'function') {
                    pending.catch(() => {
                        const current = this._subscriptions.get(key);
                        if (current === entry) {
                            this._subscriptions.delete(key);
                        }
                    });
                }
            } catch (error) {
                this._subscriptions.delete(key);
                throw new WppBridgeError(
                    `WPP subscription failed: ${
                        error && error.message ? error.message : String(error)
                    }`,
                    { code: 'WPP_SUBSCRIBE_FAILED', cause: error },
                );
            }
        }
        entry.handlers.add(handler);
    }

    /**
     * Remove a native WPP event listener.
     *
     * @param {string} token
     * @param {string} event
     * @param {Function} handler
     */
    unsubscribe(token, event, handler) {
        if (
            typeof token !== 'string' ||
            typeof event !== 'string' ||
            typeof handler !== 'function'
        ) {
            return;
        }
        const key = subscriptionKey(token, event);
        const entry = this._subscriptions.get(key);
        if (!entry || !entry.handlers.has(handler)) return;
        entry.handlers.delete(handler);
        if (entry.handlers.size > 0) return;
        this._subscriptions.delete(key);
        if (!this.page || typeof this.page.evaluate !== 'function') return;
        try {
            const pending = this.page.evaluate(
                (subscriptionToken, eventName) => {
                    const bridge = window.__wwjsWppBridge;
                    if (bridge && typeof bridge.unsubscribe === 'function') {
                        bridge.unsubscribe(subscriptionToken, eventName);
                    }
                },
                token,
                event,
            );
            if (pending && typeof pending.catch === 'function') {
                pending.catch(() => {});
            }
        } catch (ignoredError) {
            // Cleanup is best-effort across page generations.
        }
    }

    /**
     * Remove every subscription and best-effort clean up the page.
     *
     * @returns {Promise<void>}
     */
    async dispose() {
        const page = this.page;
        const subscriptions = Array.from(this._subscriptions.values());
        this._subscriptions.clear();
        this._available = false;
        this._snapshot = { ...EMPTY_SNAPSHOT };
        this._reason = 'disposed';
        this.page = null;
        await this._detachPageSubscriptions(page, subscriptions);
    }
}

module.exports = {
    WppBridge,
    EMPTY_SNAPSHOT,
};
