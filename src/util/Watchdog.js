'use strict';

/**
 * Offline-testable health watchdog for the Client.
 *
 * The watchdog runs one read-only health probe per interval, applies the
 * failure ladder from `DUAL_LOGIC_INVESTIGATION.md` §6.3 and delegates every
 * recovery action to injected callbacks. It never calls `conn.logout()` and
 * never talks to WhatsApp Web internals directly. `Client` integration is a
 * separate step.
 */

const STAGE = Object.freeze({
    NONE: 0,
    SOFT: 1,
    RELOAD: 2,
    SERVICE_WORKER: 3,
    RECYCLE: 4,
    EXHAUSTED: 5,
});

const DEFAULT_OPTIONS = Object.freeze({
    enabled: true,
    intervalMs: 30000,
    healthTimeoutMs: 5000,
    failureThreshold: 3,
    maxFailures: 9,
    backoffMs: 1000,
    maxBackoffMs: 300000,
    jitter: 0.2,
    idleRecycleMs: 0,
    serviceWorkerCleanup: true,
});

const MAIN_LOADED_FALSE_LIMIT = 3;

function positiveNumber(value, fallback) {
    return Number.isFinite(value) && value > 0 ? value : fallback;
}

function nonNegativeNumber(value, fallback) {
    return Number.isFinite(value) && value >= 0 ? value : fallback;
}

function positiveInteger(value, fallback) {
    return Number.isInteger(value) && value > 0 ? value : fallback;
}

/**
 * Merge user watchdog options over the documented defaults.
 *
 * @param {Object} [options]
 * @returns {Object}
 */
function resolveOptions(options = {}) {
    const source = options && typeof options === 'object' ? options : {};
    return {
        enabled: source.enabled !== false,
        intervalMs: positiveNumber(
            source.intervalMs,
            DEFAULT_OPTIONS.intervalMs,
        ),
        healthTimeoutMs: nonNegativeNumber(
            source.healthTimeoutMs,
            DEFAULT_OPTIONS.healthTimeoutMs,
        ),
        failureThreshold: positiveInteger(
            source.failureThreshold,
            DEFAULT_OPTIONS.failureThreshold,
        ),
        maxFailures: positiveInteger(
            source.maxFailures,
            DEFAULT_OPTIONS.maxFailures,
        ),
        backoffMs: nonNegativeNumber(
            source.backoffMs,
            DEFAULT_OPTIONS.backoffMs,
        ),
        maxBackoffMs: nonNegativeNumber(
            source.maxBackoffMs,
            DEFAULT_OPTIONS.maxBackoffMs,
        ),
        jitter: Math.min(
            1,
            nonNegativeNumber(source.jitter, DEFAULT_OPTIONS.jitter),
        ),
        idleRecycleMs: nonNegativeNumber(
            source.idleRecycleMs,
            DEFAULT_OPTIONS.idleRecycleMs,
        ),
        serviceWorkerCleanup: source.serviceWorkerCleanup !== false,
    };
}

/**
 * Compute the capped exponential backoff for a failure attempt.
 *
 * `min(backoffMs * 2^(attempt - 1), maxBackoffMs)` with +/- `jitter` (default
 * 20%). The final value never exceeds `maxBackoffMs` and never goes below 0.
 *
 * @param {number} attempt - 1-based attempt number.
 * @param {Object} [options] - `{ backoffMs, maxBackoffMs, jitter }`.
 * @param {Function} [random] - Random source returning [0, 1).
 * @returns {number}
 */
function computeBackoff(attempt, options = {}, random = Math.random) {
    const normalized = Math.max(1, Math.floor(Number(attempt)) || 1);
    const backoffMs = nonNegativeNumber(
        options.backoffMs,
        DEFAULT_OPTIONS.backoffMs,
    );
    const maxBackoffMs = nonNegativeNumber(
        options.maxBackoffMs,
        DEFAULT_OPTIONS.maxBackoffMs,
    );
    const jitter = Math.min(
        1,
        nonNegativeNumber(options.jitter, DEFAULT_OPTIONS.jitter),
    );
    const raw = Math.min(backoffMs * Math.pow(2, normalized - 1), maxBackoffMs);
    const sample = typeof random === 'function' ? Number(random()) : 0.5;
    const safeSample = Number.isFinite(sample)
        ? Math.min(1, Math.max(0, sample))
        : 0.5;
    const factor = 1 + (safeSample * 2 - 1) * jitter;
    const value = Math.min(maxBackoffMs, raw * factor);
    return Math.max(0, Math.round(value));
}

/**
 * Build a page probe that returns booleans/shapes only (no query/hash, no
 * message content, no identifiers). Works in both wpp and wwebjs-only modes.
 *
 * @param {Object} page - Puppeteer page with `evaluate(fn)`.
 * @returns {Function} Async probe function.
 */
function createPageProbe(page) {
    if (!page || typeof page.evaluate !== 'function') {
        throw new TypeError('createPageProbe requires a page with evaluate().');
    }
    return async function pageProbe() {
        return page.evaluate(() => {
            const hasWpp =
                typeof window.WPP === 'object' && window.WPP !== null;
            const conn = hasWpp ? window.WPP.conn : null;
            const hasWWebJS =
                typeof window.WWebJS === 'object' && window.WWebJS !== null;
            const call = (name) => {
                if (!conn || typeof conn[name] !== 'function') return null;
                try {
                    return conn[name]() === true;
                } catch (ignoredError) {
                    return false;
                }
            };
            return {
                page: true,
                wpp: hasWpp,
                wwebjs: hasWWebJS,
                ready: hasWpp ? window.WPP.isReady === true : hasWWebJS,
                authenticated: call('isAuthenticated'),
                mainLoaded: call('isMainLoaded'),
                online: call('isOnline'),
                version:
                    typeof window.Debug === 'object' &&
                    typeof window.Debug.VERSION === 'string'
                        ? window.Debug.VERSION
                        : null,
                url:
                    typeof location === 'object'
                        ? location.origin + location.pathname
                        : null,
            };
        });
    };
}

/**
 * Default service-worker cleanup script from the design (§6.4). Unregisters
 * service workers and deletes workbox/whatsapp caches only; never touches
 * localStorage, sessionStorage, IndexedDB or cookies.
 *
 * @param {Object} page
 * @returns {Promise<*>}
 */
function defaultCleanupServiceWorker(page) {
    if (!page || typeof page.evaluate !== 'function') {
        return Promise.resolve(false);
    }
    return page.evaluate(async () => {
        if (!navigator.serviceWorker || typeof caches !== 'object') {
            return false;
        }
        const registrations = await navigator.serviceWorker.getRegistrations();
        await Promise.all(
            registrations.map((registration) => registration.unregister()),
        );
        const keys = await caches.keys();
        await Promise.all(
            keys
                .filter((key) => /workbox|whatsapp/i.test(key))
                .map((key) => caches.delete(key)),
        );
        return true;
    });
}

/**
 * Classify a probe snapshot as healthy or failed. `mainLoaded === false` is a
 * stall signal handled separately from the failure ladder.
 *
 * @param {*} snapshot
 * @returns {boolean}
 */
function isHealthy(snapshot) {
    if (!snapshot || typeof snapshot !== 'object') return false;
    if (snapshot.page === false) return false;
    if (snapshot.wpp === true) {
        if (snapshot.ready === false) return false;
        if (snapshot.authenticated === false) return false;
        return true;
    }
    if (snapshot.wwebjs === true) {
        return snapshot.ready !== false;
    }
    if (snapshot.wpp === false && snapshot.wwebjs === false) return false;
    return true;
}

class Watchdog {
    /**
     * @param {Object} [options]
     * @param {Function} [options.probe] - Async health probe (snapshot object).
     * @param {Object} [options.page] - Puppeteer page (`isClosed()`, `reload()`, `evaluate()`).
     * @param {Object} [options.client] - Optional client (`resetState()` fallback).
     * @param {Object} [options.lifecycle] - Optional BrowserLifecycle (`recycle(reason)` fallback).
     * @param {Object} [options.queue] - Action queue (`activeCount`/`busy`).
     * @param {Function} [options.isBusy] - Explicit busy override.
     * @param {Function} [options.resetState] - Soft recovery callback.
     * @param {Function} [options.reloadPage] - Reload + re-inject callback.
     * @param {Function} [options.cleanupServiceWorker] - SW cleanup callback.
     * @param {Function} [options.recycle] - Browser recycle callback `(reason)`.
     * @param {Function} [options.bumpGeneration] - Generation bump callback.
     * @param {Function} [options.canIdleRecycle] - Extra idle-recycle guard.
     * @param {Function} [options.emit] - Event emitter `(type, ...args)`.
     * @param {Function} [options.now] - Clock injection.
     * @param {Function} [options.random] - Random injection for jitter.
     * @param {Function} [options.setTimeout] - Timer injection.
     * @param {Function} [options.clearTimeout] - Timer clearing injection.
     * @param {number} [options.lastActivity] - Initial activity timestamp.
     * @param {boolean} [options.enabled]
     * @param {number} [options.intervalMs]
     * @param {number} [options.healthTimeoutMs]
     * @param {number} [options.failureThreshold]
     * @param {number} [options.maxFailures]
     * @param {number} [options.backoffMs]
     * @param {number} [options.maxBackoffMs]
     * @param {number} [options.jitter]
     * @param {number} [options.idleRecycleMs]
     * @param {boolean} [options.serviceWorkerCleanup]
     */
    constructor(options = {}) {
        const source = options && typeof options === 'object' ? options : {};
        this._options = resolveOptions(source);
        this._now = typeof source.now === 'function' ? source.now : Date.now;
        this._random =
            typeof source.random === 'function' ? source.random : Math.random;
        this._setTimeoutFn =
            typeof source.setTimeout === 'function'
                ? source.setTimeout
                : setTimeout;
        this._clearTimeoutFn =
            typeof source.clearTimeout === 'function'
                ? source.clearTimeout
                : clearTimeout;

        this._page = source.page || null;
        this._client = source.client || null;
        this._lifecycle = source.lifecycle || null;
        this._queue = source.queue || null;
        this._isBusy =
            typeof source.isBusy === 'function' ? source.isBusy : null;
        this._probe =
            typeof source.probe === 'function'
                ? source.probe
                : this._page && typeof this._page.evaluate === 'function'
                  ? createPageProbe(this._page)
                  : null;
        this._resetState =
            typeof source.resetState === 'function'
                ? source.resetState
                : this._client && typeof this._client.resetState === 'function'
                  ? () => this._client.resetState()
                  : null;
        this._reloadPage =
            typeof source.reloadPage === 'function'
                ? source.reloadPage
                : this._page && typeof this._page.reload === 'function'
                  ? () => this._page.reload({ waitUntil: 'load' })
                  : null;
        this._cleanupServiceWorker =
            typeof source.cleanupServiceWorker === 'function'
                ? source.cleanupServiceWorker
                : this._page
                  ? () => defaultCleanupServiceWorker(this._page)
                  : null;
        this._recycle =
            typeof source.recycle === 'function'
                ? source.recycle
                : this._lifecycle &&
                    typeof this._lifecycle.recycle === 'function'
                  ? (reason) => this._lifecycle.recycle(reason)
                  : null;
        this._bumpGenerationCallback =
            typeof source.bumpGeneration === 'function'
                ? source.bumpGeneration
                : null;
        this._canIdleRecycle =
            typeof source.canIdleRecycle === 'function'
                ? source.canIdleRecycle
                : null;
        this._emit = typeof source.emit === 'function' ? source.emit : null;

        this._generation = 0;
        this._running = false;
        this._stopped = false;
        this._destroyed = false;
        this._exhausted = false;
        this._timer = null;

        this._consecutiveFailures = 0;
        this._consecutiveHealthy = 0;
        this._lastStage = STAGE.NONE;
        this._mainLoadedFalseCount = 0;
        this._stallHandled = false;
        this._idleRecycleInFlight = false;
        this._lastHealthy = null;
        this._lastSnapshot = null;
        this._lastError = null;

        this._lastActivity = Number.isFinite(source.lastActivity)
            ? source.lastActivity
            : this._now();
    }

    get options() {
        return { ...this._options };
    }

    get generation() {
        return this._generation;
    }

    get isRunning() {
        return this._running;
    }

    get isDestroyed() {
        return this._destroyed;
    }

    get isExhausted() {
        return this._exhausted;
    }

    get consecutiveFailures() {
        return this._consecutiveFailures;
    }

    get lastStage() {
        return this._lastStage;
    }

    get lastActivity() {
        return this._lastActivity;
    }

    get lastError() {
        return this._lastError;
    }

    /**
     * Update the idle-activity clock. Intended to be called from action
     * queue runs and canonical events once wired.
     *
     * @returns {number}
     */
    touch() {
        this._lastActivity = this._now();
        return this._lastActivity;
    }

    /**
     * Compute backoff for an attempt using the configured options.
     *
     * @param {number} attempt
     * @returns {number}
     */
    backoff(attempt) {
        return computeBackoff(attempt, this._options, this._random);
    }

    /**
     * Start periodic health checks. Timers are unref'd so Node can exit.
     *
     * @returns {boolean} `true` when the watchdog started.
     */
    start() {
        if (
            !this._options.enabled ||
            this._running ||
            this._destroyed ||
            this._exhausted
        ) {
            return false;
        }
        this._running = true;
        this._stopped = false;
        this._schedule(this._options.intervalMs);
        return true;
    }

    /**
     * Stop scheduling checks and invalidate any in-flight check.
     *
     * @returns {boolean} `true` when a running watchdog was stopped.
     */
    stop() {
        const wasRunning = this._running;
        this._running = false;
        this._stopped = true;
        this._clearTimer();
        return wasRunning;
    }

    /**
     * Stop, mark destroyed and invalidate stale generation callbacks.
     *
     * @returns {void}
     */
    destroy() {
        this.stop();
        if (this._destroyed) return;
        this._destroyed = true;
        this._generation += 1;
    }

    /**
     * Run a single health check with timeout handling.
     *
     * @returns {Promise<Object>} Check outcome summary.
     */
    async checkNow() {
        if (this._destroyed || this._exhausted) {
            return { skipped: true, reason: 'inactive' };
        }
        const token = this._generation;
        if (this._isPageClosed()) {
            const result = await this._handleClosedPage();
            return this._finalizeCheck(result);
        }
        if (!this._probe) {
            return { skipped: true, reason: 'no-probe' };
        }

        let snapshot = null;
        let failed = false;
        try {
            snapshot = await this._runProbe();
            if (snapshot === null || snapshot === undefined) {
                failed = true;
            } else if (typeof snapshot !== 'object') {
                failed = true;
            }
        } catch (error) {
            failed = true;
            this._lastError = error;
        }

        if (this._isStale(token)) {
            return { skipped: true, reason: 'stale-generation' };
        }
        if (failed) {
            const result = await this._registerFailure('probe-failed');
            return this._finalizeCheck(result);
        }

        this._lastSnapshot = snapshot;
        const healthy = isHealthy(snapshot);
        if (!healthy) {
            const result = await this._registerFailure('unhealthy');
            return this._finalizeCheck(result);
        }

        this._consecutiveHealthy += 1;
        if (this._consecutiveHealthy >= 2) {
            this._consecutiveFailures = 0;
            this._consecutiveHealthy = 2;
            this._lastStage = STAGE.NONE;
        }

        const stallTriggered = await this._trackMainLoaded(snapshot);
        if (this._destroyed || this._stopped) {
            return { skipped: true, reason: 'stale-generation' };
        }
        let idleRecycled = false;
        if (!stallTriggered) {
            idleRecycled = await this._maybeIdleRecycle();
        }
        return this._finalizeCheck({
            healthy: true,
            stallTriggered,
            idleRecycled,
        });
    }

    _finalizeCheck(result) {
        if (this._destroyed || this._stopped) {
            return { skipped: true, reason: 'stale-generation' };
        }
        this._lastHealthy = Boolean(result.healthy);
        return {
            generation: this._generation,
            consecutiveFailures: this._consecutiveFailures,
            lastStage: this._lastStage,
            ...result,
        };
    }

    _isStale(token) {
        return this._destroyed || this._stopped || token !== this._generation;
    }

    _isPageClosed() {
        if (!this._page || typeof this._page.isClosed !== 'function') {
            return false;
        }
        try {
            return this._page.isClosed() === true;
        } catch (ignoredError) {
            return false;
        }
    }

    _isQueueBusy() {
        if (this._isBusy) return Boolean(this._isBusy());
        const queue = this._queue;
        if (!queue || typeof queue !== 'object') return false;
        if (typeof queue.activeCount === 'number') {
            return queue.activeCount > 0;
        }
        return false;
    }

    async _runProbe() {
        const timeoutMs = this._options.healthTimeoutMs;
        if (timeoutMs <= 0) return this._probe();
        let timer = null;
        try {
            const timeout = new Promise((resolve, reject) => {
                timer = this._setTimeoutFn(() => {
                    const error = new Error('Watchdog health probe timed out.');
                    error.code = 'WATCHDOG_HEALTH_TIMEOUT';
                    reject(error);
                }, timeoutMs);
                if (timer && typeof timer.unref === 'function') {
                    timer.unref();
                }
            });
            return await Promise.race([
                Promise.resolve(this._probe()),
                timeout,
            ]);
        } finally {
            if (timer !== null) this._clearTimeoutFn(timer);
        }
    }

    _bumpGeneration() {
        this._generation += 1;
        if (this._bumpGenerationCallback) {
            this._bumpGenerationCallback(this._generation);
        }
    }

    async _handleClosedPage() {
        this._consecutiveFailures += 1;
        this._consecutiveHealthy = 0;
        const threshold = this._options.failureThreshold;
        if (
            this._consecutiveFailures >= threshold &&
            this._lastStage < STAGE.RECYCLE
        ) {
            await this._runStage(STAGE.RECYCLE, 'page-closed');
        } else if (
            this._consecutiveFailures > this._options.maxFailures &&
            this._lastStage < STAGE.EXHAUSTED
        ) {
            this._exhaust();
        }
        return {
            healthy: false,
            pageClosed: true,
        };
    }

    async _registerFailure(reason) {
        this._consecutiveFailures += 1;
        this._consecutiveHealthy = 0;
        const failures = this._consecutiveFailures;
        const threshold = this._options.failureThreshold;
        const reloadAt = threshold + 2;
        const serviceWorkerAt = threshold + 4;
        const recycleAt = Math.max(this._options.maxFailures, threshold + 1);

        if (failures > recycleAt) {
            if (this._lastStage < STAGE.EXHAUSTED) {
                this._exhaust();
            }
            return { healthy: false, reason, action: 'exhausted' };
        }
        if (failures >= recycleAt) {
            if (this._lastStage < STAGE.RECYCLE) {
                await this._runStage(STAGE.RECYCLE, 'max-failures');
                return { healthy: false, reason, action: 'recycle' };
            }
            return { healthy: false, reason, action: 'none' };
        }
        if (failures >= serviceWorkerAt) {
            if (this._lastStage < STAGE.SERVICE_WORKER) {
                const mainLoadedFalse =
                    this._lastSnapshot &&
                    this._lastSnapshot.mainLoaded === false;
                if (mainLoadedFalse && this._options.serviceWorkerCleanup) {
                    await this._runStage(
                        STAGE.SERVICE_WORKER,
                        'main-not-loaded',
                    );
                    return {
                        healthy: false,
                        reason,
                        action: 'service-worker',
                    };
                }
                this._lastStage = STAGE.SERVICE_WORKER;
            }
            return { healthy: false, reason, action: 'none' };
        }
        if (failures >= reloadAt) {
            if (this._lastStage < STAGE.RELOAD) {
                await this._runStage(STAGE.RELOAD, 'reload-threshold');
                return { healthy: false, reason, action: 'reload' };
            }
            return { healthy: false, reason, action: 'none' };
        }
        if (failures >= threshold && this._lastStage < STAGE.SOFT) {
            if (this._isQueueBusy()) {
                return { healthy: false, reason, action: 'deferred-busy' };
            }
            await this._runStage(STAGE.SOFT, 'soft-threshold');
            return { healthy: false, reason, action: 'reset-state' };
        }
        return { healthy: false, reason, action: 'none' };
    }

    async _trackMainLoaded(snapshot) {
        if (!snapshot || typeof snapshot !== 'object') return false;
        if (snapshot.mainLoaded === true) {
            this._mainLoadedFalseCount = 0;
            this._stallHandled = false;
            return false;
        }
        if (snapshot.mainLoaded !== false) return false;
        this._mainLoadedFalseCount += 1;
        if (
            this._mainLoadedFalseCount < MAIN_LOADED_FALSE_LIMIT ||
            this._stallHandled
        ) {
            return false;
        }
        this._stallHandled = true;
        this._mainLoadedFalseCount = 0;
        if (this._options.serviceWorkerCleanup) {
            await this._invoke('cleanupServiceWorker');
        }
        await this._invoke('reloadPage');
        this._bumpGeneration();
        return true;
    }

    async _maybeIdleRecycle() {
        const idleRecycleMs = this._options.idleRecycleMs;
        if (idleRecycleMs <= 0 || this._idleRecycleInFlight) return false;
        if (this._consecutiveFailures > 0) return false;
        if (this._isQueueBusy()) return false;
        if (this._canIdleRecycle && !this._canIdleRecycle()) return false;
        const now = this._now();
        if (now - this._lastActivity < idleRecycleMs) return false;
        this._idleRecycleInFlight = true;
        this._lastActivity = now;
        try {
            await this._invoke('recycle', 'idle');
        } finally {
            this._idleRecycleInFlight = false;
        }
        return true;
    }

    async _runStage(stage, reason) {
        this._lastStage = stage;
        if (stage === STAGE.SOFT) {
            await this._invoke('resetState', reason);
            return;
        }
        if (stage === STAGE.RELOAD) {
            this._bumpGeneration();
            await this._invoke('reloadPage', reason);
            return;
        }
        if (stage === STAGE.SERVICE_WORKER) {
            if (this._options.serviceWorkerCleanup) {
                await this._invoke('cleanupServiceWorker', reason);
            }
            this._bumpGeneration();
            await this._invoke('reloadPage', reason);
            return;
        }
        if (stage === STAGE.RECYCLE) {
            this._bumpGeneration();
            await this._invoke('recycle', reason);
        }
    }

    async _invoke(name, ...args) {
        const callback = this[`_${name}`];
        if (typeof callback !== 'function') return undefined;
        try {
            return await callback(...args);
        } catch (error) {
            this._lastError = error;
            return undefined;
        }
    }

    _exhaust() {
        this._lastStage = STAGE.EXHAUSTED;
        this._exhausted = true;
        this._running = false;
        this._clearTimer();
        if (this._emit) {
            this._emit('disconnected', 'WATCHDOG_EXHAUSTED');
        }
    }

    _schedule(delay) {
        this._clearTimer();
        const ms =
            Number.isFinite(delay) && delay >= 0
                ? delay
                : this._options.intervalMs;
        const timer = this._setTimeoutFn(() => {
            this._timer = null;
            this._tick().catch(() => {});
        }, ms);
        if (timer && typeof timer.unref === 'function') timer.unref();
        this._timer = timer;
    }

    _clearTimer() {
        if (this._timer !== null) {
            this._clearTimeoutFn(this._timer);
            this._timer = null;
        }
    }

    async _tick() {
        if (!this._running || this._destroyed || this._exhausted) return;
        await this.checkNow();
        if (!this._running || this._destroyed || this._exhausted) return;
        const delay =
            this._consecutiveFailures > 0
                ? this.backoff(this._consecutiveFailures)
                : this._options.intervalMs;
        this._schedule(delay);
    }
}

module.exports = {
    Watchdog,
    STAGE,
    DEFAULT_OPTIONS,
    MAIN_LOADED_FALSE_LIMIT,
    computeBackoff,
    createPageProbe,
    defaultCleanupServiceWorker,
    isHealthy,
    resolveOptions,
};
