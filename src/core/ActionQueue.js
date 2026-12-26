'use strict';

/**
 * Single serialized action queue with a normal FIFO lane and a high-priority
 * lane. A high-priority task waits for the currently running task, then runs
 * before queued normal tasks. Every run is bounded by a timeout and a
 * generation/epoch so a reset can invalidate pending work.
 */

class ActionQueueError extends Error {
    /**
     * @param {string} message
     * @param {string} code
     */
    constructor(message, code) {
        super(message);
        this.name = new.target.name;
        this.code = code;
    }
}

class ActionQueueTimeoutError extends ActionQueueError {
    /**
     * @param {number} timeoutMs
     */
    constructor(timeoutMs) {
        super(
            `Action queue task timed out after ${timeoutMs} ms.`,
            'ACTION_QUEUE_TIMEOUT',
        );
        this.timeoutMs = timeoutMs;
    }
}

class ActionQueueResetError extends ActionQueueError {
    constructor() {
        super(
            'Action queue was reset before the task completed.',
            'ACTION_QUEUE_RESET',
        );
    }
}

class ActionQueue {
    /**
     * @param {Object} [options] - Queue options.
     * @param {number} [options.defaultTimeoutMs] - Default timeout per task in ms.
     */
    constructor(options = {}) {
        this.defaultTimeoutMs = options.defaultTimeoutMs ?? 30000;
        /** @type {Array<object>} */
        this._normal = [];
        /** @type {Array<object>} */
        this._high = [];
        /** @type {object | null} */
        this._active = null;
        /** @type {Array.<function()>} */
        this._idleWaiters = [];
        this._epoch = 0;
    }

    /** @returns {number} number of currently running tasks (0 or 1) */
    get activeCount() {
        return this._active ? 1 : 0;
    }

    /** @returns {number} current reset epoch */
    get epoch() {
        return this._epoch;
    }

    /** @returns {number} number of queued tasks (excluding active) */
    get pendingCount() {
        return this._normal.length + this._high.length;
    }

    /**
     * Queue a task for serialized execution.
     *
     * @param {Function} task - Function returning a value or a Promise.
     * @param {Object} [options] - Run options.
     * @param {string} [options.priority] - Lane: 'normal' (default) or 'high'.
     * @param {number} [options.timeoutMs] - Timeout override in ms.
     * @returns {Promise.<*>} Task result.
     */
    run(task, options = {}) {
        if (typeof task !== 'function') {
            return Promise.reject(
                new TypeError('ActionQueue.run expects a function task.'),
            );
        }
        const lane = options.priority === 'high' ? this._high : this._normal;
        const timeoutMs = options.timeoutMs ?? this.defaultTimeoutMs;
        return new Promise((resolve, reject) => {
            const job = {
                task,
                timeoutMs,
                epoch: this._epoch,
                settled: false,
                done: false,
                timer: null,
                resolve,
                reject,
            };
            lane.push(job);
            this._pump();
        });
    }

    /**
     * Resolve when no task is active and both lanes are empty.
     *
     * @returns {Promise<void>}
     */
    idle() {
        if (this._isIdle()) return Promise.resolve();
        return new Promise((resolve) => {
            this._idleWaiters.push(resolve);
        });
    }

    /**
     * Wait for all queued and active work to settle.
     *
     * @returns {Promise<void>}
     */
    drain() {
        return this.idle();
    }

    /**
     * Invalidate queued work and the caller-facing promise of the active task,
     * bump the epoch, and release the lane. A late settlement from an
     * abandoned task is ignored and cannot clear a newer active task.
     */
    reset() {
        this._epoch += 1;
        const error = new ActionQueueResetError();
        const queued = [...this._high, ...this._normal];
        this._high = [];
        this._normal = [];
        for (const job of queued) {
            if (job.settled) continue;
            job.settled = true;
            job.done = true;
            job.reject(error);
        }
        const active = this._active;
        if (active) {
            if (active.timer) {
                clearTimeout(active.timer);
                active.timer = null;
            }
            if (!active.settled) {
                active.settled = true;
                active.reject(error);
            }
            active.done = true;
            this._active = null;
        }
        this._notifyIdleIfIdle();
    }

    _isIdle() {
        return (
            !this._active &&
            this._normal.length === 0 &&
            this._high.length === 0
        );
    }

    _notifyIdle() {
        const waiters = this._idleWaiters;
        this._idleWaiters = [];
        for (const resolve of waiters) resolve();
    }

    _notifyIdleIfIdle() {
        if (this._isIdle()) this._notifyIdle();
    }

    _release(job) {
        if (job.timer) {
            clearTimeout(job.timer);
            job.timer = null;
        }
        if (this._active === job) this._active = null;
        this._pump();
    }

    _pump() {
        if (this._active) return;
        const job = this._high.shift() || this._normal.shift();
        if (!job) {
            this._notifyIdle();
            return;
        }
        if (job.done || job.settled) {
            this._pump();
            return;
        }
        this._active = job;
        let taskPromise;
        try {
            taskPromise = Promise.resolve(job.task());
        } catch (error) {
            taskPromise = Promise.reject(error);
        }

        if (job.timeoutMs > 0 && Number.isFinite(job.timeoutMs)) {
            job.timer = setTimeout(() => {
                if (job.done) return;
                job.timer = null;
                job.done = true;
                if (!job.settled) {
                    job.settled = true;
                    job.reject(new ActionQueueTimeoutError(job.timeoutMs));
                }
                this._release(job);
            }, job.timeoutMs);
            if (typeof job.timer.unref === 'function') job.timer.unref();
        }

        taskPromise.then(
            (value) => {
                if (job.done) return;
                job.done = true;
                if (!job.settled) {
                    job.settled = true;
                    job.resolve(value);
                }
                this._release(job);
            },
            (error) => {
                if (job.done) return;
                job.done = true;
                if (!job.settled) {
                    job.settled = true;
                    job.reject(error);
                }
                this._release(job);
            },
        );
    }
}

module.exports = {
    ActionQueue,
    ActionQueueError,
    ActionQueueTimeoutError,
    ActionQueueResetError,
};
