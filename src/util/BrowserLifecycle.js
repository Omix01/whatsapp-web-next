'use strict';

/**
 * Cross-platform browser lifecycle helpers.
 *
 * Keeps launch-argument hardening, profile lock inspection/cleanup and recycle
 * single-flight behavior independent of `Client` so each rule can be unit
 * tested offline. The module does not launch or close a browser by itself; the
 * future Client integration supplies the recycle handler and generation hook.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const LOCK_FILES = [
    'SingletonLock',
    'SingletonCookie',
    'SingletonSocket',
    'DevToolsActivePort',
];
const DEFAULT_RETRY_DELAYS_MS = [100, 200, 400, 800, 1600, 3200];
const RETRYABLE_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
const CONTAINER_CGROUP_PATTERN = /docker|kubepods|containerd/i;
const LAUNCH_ARG_BLINK = '--disable-blink-features=AutomationControlled';
const LAUNCH_ARGS_CONTAINER = [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage',
];

class BrowserLifecycleError extends Error {
    /**
     * @param {string} message
     * @param {Object} [options]
     * @param {string} [options.code]
     * @param {*} [options.cause]
     */
    constructor(message, options = {}) {
        super(
            message,
            options && options.cause !== undefined
                ? { cause: options.cause }
                : undefined,
        );
        this.name = new.target.name;
        this.code = options.code || 'BROWSER_LIFECYCLE_ERROR';
    }
}

function defaultSleep(ms) {
    return new Promise((resolve) => {
        const timer = setTimeout(resolve, ms);
        if (typeof timer.unref === 'function') timer.unref();
    });
}

/**
 * @param {Object} [options]
 * @param {Function} [options.getuid]
 * @returns {boolean}
 */
function detectRoot(options = {}) {
    const getuid =
        typeof options.getuid === 'function'
            ? options.getuid
            : typeof process.getuid === 'function'
              ? process.getuid.bind(process)
              : null;
    if (!getuid) return false;
    try {
        return getuid() === 0;
    } catch (ignoredError) {
        return false;
    }
}

/**
 * Detect Docker/kubepods/containerd environments without trusting NODE_ENV.
 *
 * @param {Object} [options]
 * @param {Object} [options.fsImpl]
 * @param {string} [options.dockerenvPath]
 * @param {string} [options.cgroupPath]
 * @returns {boolean}
 */
function detectContainer(options = {}) {
    const fsImpl = options.fsImpl || fs;
    const dockerenvPath = options.dockerenvPath || '/.dockerenv';
    const cgroupPath = options.cgroupPath || '/proc/1/cgroup';
    try {
        if (
            typeof fsImpl.existsSync === 'function' &&
            fsImpl.existsSync(dockerenvPath)
        ) {
            return true;
        }
    } catch (ignoredError) {
        // Fall through to the cgroup probe.
    }
    try {
        if (typeof fsImpl.readFileSync === 'function') {
            const cgroup = fsImpl.readFileSync(cgroupPath, 'utf8');
            return CONTAINER_CGROUP_PATTERN.test(String(cgroup));
        }
    } catch (ignoredError) {
        // Not Linux or no permission to read cgroups.
    }
    return false;
}

/**
 * @param {number} pid
 * @param {Function} [kill]
 * @returns {boolean}
 */
function isProcessAlive(pid, kill) {
    if (!Number.isInteger(pid) || pid <= 0) return false;
    const killImpl =
        typeof kill === 'function' ? kill : process.kill.bind(process);
    try {
        killImpl(pid, 0);
        return true;
    } catch (error) {
        return Boolean(error && error.code === 'EPERM');
    }
}

/**
 * Parse a Chromium SingletonLock symlink target of the form `hostname-pid`.
 *
 * @param {string} target
 * @returns {{ hostname: string, pid: number } | null}
 */
function parseLockTarget(target) {
    if (typeof target !== 'string') return null;
    const match = /^(.+)-(\d+)$/.exec(target.trim());
    if (!match) return null;
    const pid = Number(match[2]);
    if (!Number.isInteger(pid) || pid <= 0) return null;
    return { hostname: match[1], pid };
}

class BrowserLifecycle {
    /**
     * @param {Object} [options]
     * @param {string} [options.userDataDir]
     * @param {Object} [options.fsImpl] - Filesystem implementation for tests.
     * @param {Function} [options.sleep] - Retry delay injection.
     * @param {number[]} [options.retryDelaysMs] - Lock-removal retry delays.
     * @param {Function} [options.kill] - Process liveness probe.
     * @param {string} [options.hostname] - Hostname override for lock checks.
     * @param {Object} [options.fsImpl] - Filesystem implementation.
     * @param {Function} [options.getuid] - Root detection injection.
     * @param {boolean} [options.root] - Explicit root flag override.
     * @param {boolean} [options.container] - Explicit container flag override.
     * @param {string} [options.dockerenvPath]
     * @param {string} [options.cgroupPath]
     * @param {Function} [options.recycleHandler] - Default recycle action.
     * @param {Function} [options.bumpGeneration] - Called once on destroy().
     */
    constructor(options = {}) {
        this.userDataDir = options.userDataDir || null;
        this._fs = options.fsImpl || fs;
        this._sleep =
            typeof options.sleep === 'function' ? options.sleep : defaultSleep;
        this._retryDelaysMs = Array.isArray(options.retryDelaysMs)
            ? options.retryDelaysMs.slice()
            : DEFAULT_RETRY_DELAYS_MS;
        this._kill =
            typeof options.kill === 'function'
                ? options.kill
                : process.kill.bind(process);
        this._hostname =
            typeof options.hostname === 'string' && options.hostname.length > 0
                ? options.hostname
                : os.hostname();
        this._getuid = options.getuid;
        this._rootOverride =
            typeof options.root === 'boolean' ? options.root : null;
        this._containerOverride =
            typeof options.container === 'boolean' ? options.container : null;
        this._dockerenvPath = options.dockerenvPath;
        this._cgroupPath = options.cgroupPath;
        this._recycleHandler =
            typeof options.recycleHandler === 'function'
                ? options.recycleHandler
                : null;
        this._bumpGeneration =
            typeof options.bumpGeneration === 'function'
                ? options.bumpGeneration
                : null;
        this._destroyed = false;
        this._recyclePromise = null;
        this._abortController = new AbortController();
    }

    get isDestroyed() {
        return this._destroyed;
    }

    /**
     * @returns {{ isRoot: boolean, isContainer: boolean }}
     */
    detectEnvironment() {
        const isRoot =
            this._rootOverride !== null
                ? this._rootOverride
                : detectRoot({ getuid: this._getuid });
        const isContainer =
            this._containerOverride !== null
                ? this._containerOverride
                : detectContainer({
                      fsImpl: this._fs,
                      dockerenvPath: this._dockerenvPath,
                      cgroupPath: this._cgroupPath,
                  });
        return { isRoot, isContainer };
    }

    /**
     * Preserve caller args and add only the safe hardening flags for the
     * detected environment.
     *
     * @param {string[]} [existingArgs]
     * @returns {string[]}
     */
    buildLaunchArgs(existingArgs = []) {
        if (!Array.isArray(existingArgs)) {
            throw new TypeError('Browser launch args must be an array.');
        }
        const args = existingArgs.slice();
        const addFlag = (flag) => {
            if (!args.includes(flag)) args.push(flag);
        };
        addFlag(LAUNCH_ARG_BLINK);
        const environment = this.detectEnvironment();
        if (environment.isRoot || environment.isContainer) {
            for (const flag of LAUNCH_ARGS_CONTAINER) addFlag(flag);
        }
        return args;
    }

    /**
     * Remove stale Chromium lock files while refusing to touch a live profile.
     *
     * @param {string} [userDataDir]
     * @returns {Promise<string[]>} Removed lock basenames.
     */
    async cleanupProfileLocks(userDataDir = this.userDataDir) {
        if (typeof userDataDir !== 'string' || userDataDir.length === 0) {
            throw new TypeError(
                'userDataDir is required to clean profile locks.',
            );
        }
        const removed = [];
        for (const name of LOCK_FILES) {
            const lockPath = path.join(userDataDir, name);
            let stats;
            try {
                stats = this._fs.lstatSync(lockPath);
            } catch (error) {
                if (
                    error &&
                    (error.code === 'ENOENT' || error.code === 'ENOTDIR')
                ) {
                    continue;
                }
                throw new BrowserLifecycleError(
                    `Could not inspect browser lock file ${name}.`,
                    {
                        code: 'PROFILE_LOCK_INSPECT_FAILED',
                        cause: error,
                    },
                );
            }

            if (
                stats &&
                typeof stats.isSymbolicLink === 'function' &&
                stats.isSymbolicLink()
            ) {
                let target;
                try {
                    target = this._fs.readlinkSync(lockPath);
                } catch (ignoredError) {
                    target = null;
                }
                const parsed = target ? parseLockTarget(target) : null;
                if (
                    parsed &&
                    parsed.hostname === this._hostname &&
                    isProcessAlive(parsed.pid, this._kill)
                ) {
                    throw new BrowserLifecycleError(
                        `Browser profile is locked by a live process (${name}).`,
                        { code: 'PROFILE_LOCKED' },
                    );
                }
            }

            await this._removeWithRetry(lockPath, name);
            removed.push(name);
        }
        return removed;
    }

    async _removeWithRetry(lockPath, name) {
        const delays = this._retryDelaysMs;
        let attempt = 0;
        for (;;) {
            try {
                this._fs.unlinkSync(lockPath);
                return;
            } catch (error) {
                if (
                    error &&
                    (error.code === 'ENOENT' || error.code === 'ENOTDIR')
                ) {
                    return;
                }
                const retryable = Boolean(
                    error && RETRYABLE_CODES.has(error.code),
                );
                if (!retryable || attempt >= delays.length) {
                    throw new BrowserLifecycleError(
                        `Could not remove stale browser lock file ${name}.`,
                        {
                            code: 'PROFILE_LOCK_REMOVE_FAILED',
                            cause: error,
                        },
                    );
                }
                const delay = delays[attempt++];
                if (delay > 0) await this._sleep(delay);
            }
        }
    }

    /**
     * Run at most one browser recycle at a time. Concurrent callers share the
     * same promise. The handler receives `{ reason, signal }`.
     *
     * @param {string} [reason]
     * @param {Function} [action]
     * @returns {Promise<*>}
     */
    recycle(reason = 'manual', action = this._recycleHandler) {
        if (this._destroyed) {
            return Promise.reject(
                new BrowserLifecycleError(
                    'BrowserLifecycle has been destroyed.',
                    { code: 'LIFECYCLE_DESTROYED' },
                ),
            );
        }
        if (this._recyclePromise) return this._recyclePromise;
        if (typeof action !== 'function') {
            return Promise.reject(
                new BrowserLifecycleError(
                    'No recycle handler was configured for BrowserLifecycle.',
                    { code: 'RECYCLE_HANDLER_MISSING' },
                ),
            );
        }

        const signal = this._abortController.signal;
        const promise = (async () => {
            try {
                const result = await action({ reason, signal });
                if (signal.aborted) {
                    throw signal.reason instanceof Error
                        ? signal.reason
                        : new BrowserLifecycleError(
                              'Browser recycle was aborted.',
                              { code: 'RECYCLE_ABORTED' },
                          );
                }
                return result;
            } catch (error) {
                if (signal.aborted) {
                    throw signal.reason instanceof Error
                        ? signal.reason
                        : new BrowserLifecycleError(
                              'Browser recycle was aborted.',
                              { code: 'RECYCLE_ABORTED' },
                          );
                }
                throw error;
            }
        })();
        const tracked = promise.finally(() => {
            if (this._recyclePromise === tracked) this._recyclePromise = null;
        });
        this._recyclePromise = tracked;
        return tracked;
    }

    /**
     * Wait for an in-flight recycle, if any. Future Client.initialize()
     * integration can await this before launching a new page.
     *
     * @returns {Promise<*>}
     */
    waitForRecycle() {
        return this._recyclePromise || Promise.resolve();
    }

    /**
     * Abort an in-flight recycle, disable future recycles and bump generation.
     *
     * @returns {void}
     */
    destroy() {
        if (this._destroyed) return;
        this._destroyed = true;
        if (!this._abortController.signal.aborted) {
            this._abortController.abort(
                new BrowserLifecycleError('Browser recycle was aborted.', {
                    code: 'RECYCLE_ABORTED',
                }),
            );
        }
        if (this._bumpGeneration) this._bumpGeneration();
    }
}

module.exports = {
    BrowserLifecycle,
    BrowserLifecycleError,
    LOCK_FILES,
    buildLaunchArgs: (existingArgs, options = {}) =>
        new BrowserLifecycle(options).buildLaunchArgs(existingArgs),
    detectContainer,
    detectRoot,
    isProcessAlive,
    parseLockTarget,
};
