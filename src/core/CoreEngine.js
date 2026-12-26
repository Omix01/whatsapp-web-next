'use strict';

/**
 * Engine skeleton that owns session state, generation, the canonical event
 * bus, the action queue and the identity normalizer.
 *
 * This module intentionally contains no WhatsApp logic and is not wired into
 * `Client` yet. Page/browser ownership, loader/bridge wiring and watchdog
 * callbacks remain separate rollout steps; this skeleton gives them a single
 * state and service container to attach to.
 */

const { ActionQueue } = require('./ActionQueue');
const { EventBus } = require('./EventBus');
const { IdentityNormalizer } = require('./IdentityNormalizer');

const INITIAL_STATUS = 'initializing';

class CoreEngine {
    /**
     * @param {Object} [client] - Client instance (may be `null` in unit tests).
     * @param {Object} [options]
     * @param {Function} [options.now] - Clock injection.
     * @param {string} [options.status] - Initial lifecycle status.
     * @param {Object} [options.eventBus] - Pre-built EventBus override.
     * @param {Object} [options.actionQueue] - Pre-built ActionQueue override.
     * @param {Object} [options.identityNormalizer] - Pre-built normalizer override.
     * @param {Object} [options.eventBusOptions] - EventBus constructor options.
     * @param {Object} [options.actionQueueOptions] - ActionQueue options.
     * @param {Object} [options.identityOptions] - IdentityNormalizer options.
     */
    constructor(client = null, options = {}) {
        this.client = client;
        this._now = typeof options.now === 'function' ? options.now : Date.now;

        this.events =
            options.eventBus ||
            new EventBus({
                client,
                now: this._now,
                ...(options.eventBusOptions || {}),
            });
        this.actions =
            options.actionQueue ||
            new ActionQueue(options.actionQueueOptions || {});
        this.identity =
            options.identityNormalizer ||
            new IdentityNormalizer({
                client,
                now: this._now,
                ...(options.identityOptions || {}),
            });

        this._state = {
            status:
                typeof options.status === 'string' && options.status.length > 0
                    ? options.status
                    : INITIAL_STATUS,
            generation: 0,
            injected: false,
            wppVersion: null,
            waVersion: null,
            lastActivity: null,
        };
    }

    get generation() {
        return this._state.generation;
    }

    get status() {
        return this._state.status;
    }

    get lastActivity() {
        return this._state.lastActivity;
    }

    /**
     * Plain snapshot of the session state; mutating it cannot affect the engine.
     *
     * @returns {Object}
     */
    snapshot() {
        return { ...this._state };
    }

    /**
     * Update the lifecycle status and touch activity.
     *
     * @param {string} status
     * @returns {Object} Updated snapshot.
     */
    setStatus(status) {
        if (typeof status !== 'string' || status.length === 0) {
            throw new TypeError(
                'CoreEngine status must be a non-empty string.',
            );
        }
        this._state.status = status;
        this.touch();
        return this.snapshot();
    }

    /**
     * Mark whether the optional engine was injected in this generation.
     *
     * @param {boolean} injected
     * @returns {Object} Updated snapshot.
     */
    setInjected(injected) {
        this._state.injected = Boolean(injected);
        this.touch();
        return this.snapshot();
    }

    /**
     * Record engine and WhatsApp Web version strings.
     *
     * @param {Object} [versions] - Optional `wppVersion` / `waVersion` strings (or `null`).
     * @returns {Object} Updated snapshot.
     */
    setVersions(versions = {}) {
        if (Object.prototype.hasOwnProperty.call(versions, 'wppVersion')) {
            this._state.wppVersion = versions.wppVersion ?? null;
        }
        if (Object.prototype.hasOwnProperty.call(versions, 'waVersion')) {
            this._state.waVersion = versions.waVersion ?? null;
        }
        this.touch();
        return this.snapshot();
    }

    touch() {
        this._state.lastActivity = this._now();
        return this._state.lastActivity;
    }

    /**
     * Advance the page/engine generation and clear the event dedupe ledger.
     * Stale callbacks compare against this value and are ignored.
     *
     * @returns {number}
     */
    bumpGeneration() {
        const next = this._state.generation + 1;
        this._state.generation = next;
        if (typeof this.events.setGeneration === 'function') {
            this.events.setGeneration(next);
        }
        return next;
    }

    /**
     * Mark the engine destroyed, invalidate queued work and bump generation.
     *
     * @returns {Object} Final snapshot.
     */
    destroy() {
        this._state.status = 'destroyed';
        this.touch();
        this.actions.reset();
        this.bumpGeneration();
        return this.snapshot();
    }
}

module.exports = {
    CoreEngine,
    INITIAL_STATUS,
};
