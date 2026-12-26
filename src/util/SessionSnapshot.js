'use strict';

/**
 * Rotating, offline-testable snapshots of a Chromium user-data directory.
 *
 * Snapshots copy session-bearing files (Default, IndexedDB, Local Storage,
 * Local State, ...) while excluding caches, crash dumps and Chromium lock
 * files. Restore is only attempted when `Local State` is missing or corrupt:
 * the corrupt directory is quarantined via rename (never deleted) and the
 * newest valid snapshot is copied in its place. The module is independent of
 * `Client`; wiring is a separate reviewable step.
 */

const fsPromises = require('node:fs/promises');
const path = require('node:path');

const LOCAL_STATE_FILE = 'Local State';
const SNAPSHOT_PREFIX = 'snap-';
const DEFAULT_KEEP = 3;
const SNAPSHOT_DIR_MODE = 0o700;

const REQUIRED_DIRS = Object.freeze(['Default', 'IndexedDB', 'Local Storage']);

const EXCLUDED_NAMES = Object.freeze(
    new Set([
        'SingletonLock',
        'SingletonCookie',
        'SingletonSocket',
        'DevToolsActivePort',
        'Cache',
        'Code Cache',
        'GPUCache',
        'DawnCache',
        'DawnGraphiteCache',
        'DawnWebGPUCache',
        'GrShaderCache',
        'GraphiteDawnCache',
        'ShaderCache',
        'CacheStorage',
        'ScriptCache',
        'Crashpad',
        'BrowserMetrics',
        'component_crx_cache',
        'extensions_crx_cache',
        'optimization_guide_model_store',
    ]),
);

class SessionSnapshotError extends Error {
    /**
     * @param {string} message
     * @param {Object} [options]
     * @param {string} [options.code]
     * @param {*} [options.cause]
     * @param {Object} [options.details]
     */
    constructor(message, options = {}) {
        super(
            message,
            options && options.cause !== undefined
                ? { cause: options.cause }
                : undefined,
        );
        this.name = new.target.name;
        this.code = options.code || 'SESSION_SNAPSHOT_ERROR';
        if (options.details !== undefined) this.details = options.details;
    }
}

/**
 * @param {string} name
 * @returns {boolean}
 */
function isExcludedName(name) {
    return EXCLUDED_NAMES.has(name) || name.startsWith('.tmp-');
}

/**
 * Detect `RemoteAuth` instances or strategy names.
 *
 * @param {*} authStrategy
 * @returns {boolean}
 */
function isRemoteAuthStrategy(authStrategy) {
    if (!authStrategy) return false;
    if (typeof authStrategy === 'string') {
        return (
            /^remote$/i.test(authStrategy) || /^remoteauth$/i.test(authStrategy)
        );
    }
    if (typeof authStrategy === 'object') {
        const ctorName =
            authStrategy.constructor && authStrategy.constructor.name;
        return ctorName === 'RemoteAuth' || authStrategy.name === 'RemoteAuth';
    }
    return false;
}

function positiveInteger(value, fallback) {
    return Number.isInteger(value) && value > 0 ? value : fallback;
}

class SessionSnapshot {
    /**
     * @param {Object} options
     * @param {string} options.userDataDir - Chromium user-data directory to back up.
     * @param {string} [options.snapshotDir] - Snapshot store (defaults beside userDataDir).
     * @param {*} [options.authStrategy] - Auth strategy instance (RemoteAuth disables snapshots by default).
     * @param {boolean} [options.allowWithRemoteAuth] - Opt in while RemoteAuth is active.
     * @param {boolean} [options.enabled] - Explicit enable/disable switch.
     * @param {number} [options.keep] - Number of snapshots to retain (default 3).
     * @param {number} [options.intervalMs] - Periodic snapshot interval (0 disables timers).
     * @param {Object} [options.queue] - Optional ActionQueue-like busy source.
     * @param {Function} [options.isBusy] - Explicit busy predicate.
     * @param {Function} [options.now] - Clock injection.
     * @param {string} [options.platform] - Platform override (`process.platform`).
     * @param {Object} [options.fs] - `fs/promises`-shaped injection.
     * @param {Function} [options.setTimeout] - Timer injection.
     * @param {Function} [options.clearTimeout] - Timer clearing injection.
     */
    constructor(options = {}) {
        const source = options && typeof options === 'object' ? options : {};
        if (typeof source.userDataDir !== 'string' || !source.userDataDir) {
            throw new TypeError(
                'SessionSnapshot requires a non-empty userDataDir.',
            );
        }
        this._userDataDir = path.resolve(source.userDataDir);
        this._snapshotDir = path.resolve(
            source.snapshotDir ||
                path.join(
                    path.dirname(this._userDataDir),
                    `${path.basename(this._userDataDir)}-snapshots`,
                ),
        );
        const relativeSnapshotDir = path.relative(
            this._userDataDir,
            this._snapshotDir,
        );
        if (
            relativeSnapshotDir === '' ||
            (!relativeSnapshotDir.startsWith('..') &&
                !path.isAbsolute(relativeSnapshotDir))
        ) {
            throw new TypeError(
                'SessionSnapshot snapshotDir must not be inside userDataDir.',
            );
        }
        this._keep = positiveInteger(source.keep, DEFAULT_KEEP);
        this._queue = source.queue || null;
        this._isBusyFn =
            typeof source.isBusy === 'function' ? source.isBusy : null;
        this._now = typeof source.now === 'function' ? source.now : Date.now;
        this._fs = source.fs || fsPromises;
        this._platform = source.platform || process.platform;
        this._isPosix = this._platform !== 'win32';
        this._setTimeoutFn =
            typeof source.setTimeout === 'function'
                ? source.setTimeout
                : setTimeout;
        this._clearTimeoutFn =
            typeof source.clearTimeout === 'function'
                ? source.clearTimeout
                : clearTimeout;
        this._intervalMs =
            Number.isFinite(source.intervalMs) && source.intervalMs > 0
                ? source.intervalMs
                : 0;

        const remote = isRemoteAuthStrategy(source.authStrategy);
        let enabled = source.enabled !== false;
        let disabledReason = null;
        if (remote && source.allowWithRemoteAuth !== true) {
            enabled = false;
            disabledReason = 'remote-auth';
        } else if (!enabled) {
            disabledReason = 'disabled';
        }
        this._enabled = enabled;
        this._disabledReason = disabledReason;

        this._inFlight = null;
        this._timer = null;
        this._running = false;
        this._destroyed = false;
        this._lastNow = -Infinity;
        this._seq = 0;
    }

    get userDataDir() {
        return this._userDataDir;
    }

    get snapshotDir() {
        return this._snapshotDir;
    }

    get keep() {
        return this._keep;
    }

    get isEnabled() {
        return this._enabled;
    }

    get disabledReason() {
        return this._disabledReason;
    }

    get isRunning() {
        return this._running;
    }

    /**
     * Create one snapshot and rotate old ones. Concurrent calls share the
     * in-flight promise. Returns a skip result when disabled, destroyed or
     * while the action queue is busy.
     *
     * @returns {Promise<Object>}
     */
    snapshot() {
        if (this._destroyed) {
            return Promise.resolve({ skipped: true, reason: 'destroyed' });
        }
        if (!this._enabled) {
            return Promise.resolve({
                skipped: true,
                reason: this._disabledReason || 'disabled',
            });
        }
        if (this._inFlight) return this._inFlight;
        if (this._isBusy()) {
            return Promise.resolve({ skipped: true, reason: 'queue-busy' });
        }
        const task = this._createSnapshot();
        const tracked = task.finally(() => {
            if (this._inFlight === tracked) this._inFlight = null;
        });
        this._inFlight = tracked;
        return tracked;
    }

    /**
     * List snapshot directory names, newest first.
     *
     * @returns {Promise<string[]>}
     */
    async listSnapshots() {
        return this._listSnapshotNames();
    }

    /**
     * Restore from the newest valid snapshot when `Local State` is corrupt or
     * missing. Never deletes the corrupt directory: it is moved aside to a
     * quarantine sibling path. Throws `SNAPSHOT_NO_VALID_BACKUP` when no
     * snapshot validates, leaving the active directory untouched.
     *
     * @returns {Promise<Object>}
     */
    async restoreIfCorrupt() {
        if (this._destroyed) {
            return { skipped: true, reason: 'destroyed' };
        }
        if (!this._enabled) {
            return {
                skipped: true,
                reason: this._disabledReason || 'disabled',
            };
        }
        if (this._inFlight) {
            await this._inFlight.catch(() => {});
        }
        const state = await this._readLocalState(this._userDataDir);
        if (state.valid) {
            return { restored: false, reason: 'healthy' };
        }
        const hasData = await this._hasSessionData(this._userDataDir);
        if (!hasData && state.reason === 'missing') {
            return { restored: false, reason: 'empty' };
        }
        const names = await this._listSnapshotNames();
        let chosen = null;
        for (const name of names) {
            const validation = await this._validateSnapshotDir(
                path.join(this._snapshotDir, name),
            );
            if (validation.valid) {
                chosen = name;
                break;
            }
        }
        if (!chosen) {
            throw new SessionSnapshotError(
                'No valid session snapshot available to restore.',
                {
                    code: 'SNAPSHOT_NO_VALID_BACKUP',
                    details: { corruptReason: state.reason },
                },
            );
        }
        return this._restoreFrom(chosen);
    }

    /**
     * Start periodic snapshots. Timers are unref'd.
     *
     * @param {number} [intervalMs]
     * @returns {boolean}
     */
    start(intervalMs = this._intervalMs) {
        if (
            !this._enabled ||
            this._running ||
            this._destroyed ||
            !Number.isFinite(intervalMs) ||
            intervalMs <= 0
        ) {
            return false;
        }
        this._intervalMs = intervalMs;
        this._running = true;
        this._scheduleNext();
        return true;
    }

    /**
     * Stop periodic snapshots.
     *
     * @returns {boolean}
     */
    stop() {
        const wasRunning = this._running;
        this._running = false;
        this._clearTimer();
        return wasRunning;
    }

    /**
     * Stop timers and reject further snapshot/restore work.
     *
     * @returns {void}
     */
    destroy() {
        this.stop();
        this._destroyed = true;
    }

    _isBusy() {
        if (this._isBusyFn) return Boolean(this._isBusyFn());
        const queue = this._queue;
        if (!queue || typeof queue !== 'object') return false;
        if (typeof queue.activeCount === 'number' && queue.activeCount > 0) {
            return true;
        }
        if (queue.busy === true) return true;
        if (typeof queue.isBusy === 'function') {
            try {
                return queue.isBusy() === true;
            } catch (ignoredError) {
                return false;
            }
        }
        return false;
    }

    _nextStamp() {
        const now = this._now();
        if (now <= this._lastNow) {
            this._seq += 1;
        } else {
            this._lastNow = now;
            this._seq = 0;
        }
        const iso = new Date(now).toISOString().replace(/[-:.]/g, '');
        return `${iso}-${String(this._seq).padStart(3, '0')}`;
    }

    _scheduleNext() {
        this._clearTimer();
        const timer = this._setTimeoutFn(() => {
            this._timer = null;
            if (!this._running || this._destroyed) return;
            this.snapshot()
                .catch(() => {})
                .finally(() => {
                    if (this._running && !this._destroyed) this._scheduleNext();
                });
        }, this._intervalMs);
        if (timer && typeof timer.unref === 'function') timer.unref();
        this._timer = timer;
    }

    _clearTimer() {
        if (this._timer !== null) {
            this._clearTimeoutFn(this._timer);
            this._timer = null;
        }
    }

    async _ensureSnapshotDir() {
        await this._fs.mkdir(this._snapshotDir, {
            recursive: true,
            mode: SNAPSHOT_DIR_MODE,
        });
        if (this._isPosix) {
            await this._fs.chmod(this._snapshotDir, SNAPSHOT_DIR_MODE);
        }
    }

    async _listSnapshotNames() {
        let entries;
        try {
            entries = await this._fs.readdir(this._snapshotDir, {
                withFileTypes: true,
            });
        } catch (error) {
            if (error && error.code === 'ENOENT') return [];
            throw error;
        }
        const names = [];
        for (const entry of entries) {
            const name = typeof entry === 'string' ? entry : entry.name;
            if (typeof name !== 'string' || !name.startsWith(SNAPSHOT_PREFIX)) {
                continue;
            }
            const isDir =
                typeof entry === 'string'
                    ? await this._isDirectory(
                          path.join(this._snapshotDir, name),
                      )
                    : typeof entry.isDirectory !== 'function' ||
                      entry.isDirectory();
            if (isDir) names.push(name);
        }
        return names.sort().reverse();
    }

    async _isDirectory(target) {
        try {
            const stat = await this._fs.stat(target);
            return Boolean(stat && stat.isDirectory());
        } catch (ignoredError) {
            return false;
        }
    }

    async _readLocalState(dir) {
        let raw;
        try {
            raw = await this._fs.readFile(
                path.join(dir, LOCAL_STATE_FILE),
                'utf8',
            );
        } catch (error) {
            if (error && error.code === 'ENOENT') {
                return { valid: false, reason: 'missing' };
            }
            return { valid: false, reason: 'unreadable' };
        }
        try {
            const parsed = JSON.parse(raw);
            if (
                parsed === null ||
                typeof parsed !== 'object' ||
                Array.isArray(parsed)
            ) {
                return { valid: false, reason: 'invalid' };
            }
            return { valid: true, value: parsed };
        } catch (ignoredError) {
            return { valid: false, reason: 'invalid' };
        }
    }

    async _hasSessionData(dir) {
        for (const name of REQUIRED_DIRS) {
            if (await this._isDirectory(path.join(dir, name))) return true;
        }
        return false;
    }

    async _validateSnapshotDir(dir) {
        const state = await this._readLocalState(dir);
        if (!state.valid) {
            return { valid: false, reason: `local-state-${state.reason}` };
        }
        if (!(await this._isDirectory(path.join(dir, 'Default')))) {
            return { valid: false, reason: 'missing-default' };
        }
        return { valid: true };
    }

    _snapshotFilter(rootDir) {
        const root = path.resolve(rootDir);
        const snapshotRoot = this._snapshotDir;
        return (src) => {
            const resolved = path.resolve(src);
            if (resolved === root) return true;
            if (
                resolved === snapshotRoot ||
                resolved.startsWith(`${snapshotRoot}${path.sep}`)
            ) {
                return false;
            }
            return !isExcludedName(path.basename(src));
        };
    }

    async _createSnapshot() {
        try {
            const sourceStat = await this._fs.stat(this._userDataDir);
            if (!sourceStat || !sourceStat.isDirectory()) {
                throw new SessionSnapshotError(
                    'Session snapshot source is not a directory.',
                    { code: 'SNAPSHOT_SOURCE_MISSING' },
                );
            }
        } catch (error) {
            if (error instanceof SessionSnapshotError) throw error;
            throw new SessionSnapshotError(
                'Session snapshot source directory is missing.',
                { code: 'SNAPSHOT_SOURCE_MISSING', cause: error },
            );
        }

        await this._ensureSnapshotDir();
        const stamp = this._nextStamp();
        const staging = path.join(this._snapshotDir, `.tmp-${stamp}`);
        const finalPath = path.join(
            this._snapshotDir,
            `${SNAPSHOT_PREFIX}${stamp}`,
        );
        let renamed = false;
        try {
            await this._fs.cp(this._userDataDir, staging, {
                recursive: true,
                filter: this._snapshotFilter(this._userDataDir),
            });
            const validation = await this._validateSnapshotDir(staging);
            if (!validation.valid) {
                throw new SessionSnapshotError(
                    `Source session is not snapshot-ready (${validation.reason}).`,
                    {
                        code: 'SNAPSHOT_INVALID_SOURCE',
                        details: { reason: validation.reason },
                    },
                );
            }
            if (this._isPosix) {
                await this._fs.chmod(staging, SNAPSHOT_DIR_MODE);
            }
            await this._fs.rename(staging, finalPath);
            renamed = true;
            const removed = await this._rotate();
            return {
                created: true,
                name: path.basename(finalPath),
                path: finalPath,
                removed,
            };
        } catch (error) {
            if (!renamed) {
                await this._fs
                    .rm(staging, { recursive: true, force: true })
                    .catch(() => {});
            }
            if (error instanceof SessionSnapshotError) throw error;
            throw new SessionSnapshotError(
                'Failed to create session snapshot.',
                { code: 'SNAPSHOT_CREATE_FAILED', cause: error },
            );
        }
    }

    async _rotate() {
        const names = await this._listSnapshotNames();
        const removed = [];
        for (const name of names.slice(this._keep)) {
            await this._fs.rm(path.join(this._snapshotDir, name), {
                recursive: true,
                force: true,
            });
            removed.push(name);
        }
        return removed;
    }

    async _restoreFrom(name) {
        const snapshotPath = path.join(this._snapshotDir, name);
        const stamp = this._nextStamp();
        const staging = path.join(
            path.dirname(this._userDataDir),
            `.${path.basename(this._userDataDir)}.restore-${stamp}`,
        );
        const quarantinePath = `${this._userDataDir}.corrupt-${stamp}`;
        let quarantined = false;
        let restored = false;
        try {
            await this._fs.cp(snapshotPath, staging, {
                recursive: true,
                filter: (src) => {
                    if (path.resolve(src) === path.resolve(snapshotPath)) {
                        return true;
                    }
                    return !isExcludedName(path.basename(src));
                },
            });
            const validation = await this._validateSnapshotDir(staging);
            if (!validation.valid) {
                throw new SessionSnapshotError(
                    `Selected snapshot failed validation (${validation.reason}).`,
                    { code: 'SNAPSHOT_RESTORE_INVALID' },
                );
            }
            await this._fs.rename(this._userDataDir, quarantinePath);
            quarantined = true;
            try {
                await this._fs.rename(staging, this._userDataDir);
                restored = true;
            } catch (moveError) {
                try {
                    await this._fs.rename(quarantinePath, this._userDataDir);
                    quarantined = false;
                } catch (ignoredError) {
                    // Keep the corrupt directory in quarantine; never delete it.
                }
                throw moveError;
            }
            return { restored: true, from: name, quarantinePath };
        } catch (error) {
            if (!restored) {
                await this._fs
                    .rm(staging, { recursive: true, force: true })
                    .catch(() => {});
            }
            if (error instanceof SessionSnapshotError) throw error;
            throw new SessionSnapshotError(
                'Failed to restore session snapshot.',
                {
                    code: 'SNAPSHOT_RESTORE_FAILED',
                    cause: error,
                    details: quarantined ? { quarantinePath } : undefined,
                },
            );
        }
    }
}

module.exports = {
    SessionSnapshot,
    SessionSnapshotError,
    EXCLUDED_NAMES,
    REQUIRED_DIRS,
    LOCAL_STATE_FILE,
    SNAPSHOT_PREFIX,
    SNAPSHOT_DIR_MODE,
    DEFAULT_KEEP,
    isExcludedName,
    isRemoteAuthStrategy,
};
