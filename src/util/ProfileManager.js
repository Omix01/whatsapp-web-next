'use strict';

const fs = require('node:fs');
const path = require('node:path');

const LocalAuth = require('../authStrategies/LocalAuth');
const { BrowserLifecycle, LOCK_FILES } = require('./BrowserLifecycle');
const {
    DEFAULT_PROFILE_ROOT,
    ProfileError,
    claimProfile,
    isProfileInUse,
    releaseProfileClaim,
    resolveProfileDir,
    validateProfileName,
} = require('./ProfileLocks');

const SESSION_DIR_PREFIX = 'session-';
const DEFAULT_RM_MAX_RETRIES = 4;

function normalizeRoot(root) {
    if (root === undefined || root === null || root === '') {
        return DEFAULT_PROFILE_ROOT;
    }
    if (typeof root !== 'string' || root.trim().length === 0) {
        throw new ProfileError(
            'ProfileManager root must be a non-empty directory path.',
            { code: 'PROFILE_ROOT_INVALID' },
        );
    }
    return root;
}

function isDirectory(dir) {
    try {
        return fs.statSync(dir).isDirectory();
    } catch (ignoredError) {
        return false;
    }
}

/**
 * Manage named, isolated Chromium profiles for multiple WhatsApp accounts.
 *
 * Every named profile lives in `<root>/session-<name>`, matching
 * `LocalAuth({ dataPath: root, clientId: name })`, so existing session
 * directories keep working. The manager can list profiles, create or remove
 * them, clear stale Chromium lock files and build a ready-to-use `LocalAuth`
 * or `Client` for a profile.
 */
class ProfileManager {
    /**
     * @param {Object} [options]
     * @param {string} [options.root] - Root directory, defaults to `./.wwebjs_auth`.
     * @param {string} [options.dataPath] - Alias for `root`.
     * @param {number} [options.rmMaxRetries] - Retries when removing a profile.
     */
    constructor(options = {}) {
        if (options !== null && typeof options !== 'object') {
            throw new TypeError('ProfileManager options must be an object.');
        }
        const source = options || {};
        this.root = path.resolve(normalizeRoot(source.root ?? source.dataPath));

        const retries = source.rmMaxRetries;
        if (retries === undefined) {
            this.rmMaxRetries = DEFAULT_RM_MAX_RETRIES;
        } else if (Number.isInteger(retries) && retries >= 0) {
            this.rmMaxRetries = retries;
        } else {
            throw new ProfileError(
                'ProfileManager rmMaxRetries must be a non-negative integer.',
                { code: 'PROFILE_OPTION_INVALID' },
            );
        }
    }

    /**
     * @param {string} name
     * @returns {string} absolute directory for the named profile
     */
    dirFor(name) {
        return resolveProfileDir(this.root, name);
    }

    /**
     * @param {string} name
     * @returns {boolean}
     */
    exists(name) {
        return isDirectory(this.dirFor(name));
    }

    /**
     * @param {string} name
     * @returns {Object | null} profile metadata, or null when absent
     */
    get(name) {
        const dir = this.dirFor(name);
        if (!isDirectory(dir)) return null;
        return this._describe(name, dir);
    }

    /**
     * List existing named profiles under the root directory.
     *
     * @returns {Array<Object>}
     */
    list() {
        let entries;
        try {
            entries = fs.readdirSync(this.root, { withFileTypes: true });
        } catch (error) {
            if (error && error.code === 'ENOENT') return [];
            throw new ProfileError(
                `Could not read profile root ${this.root}.`,
                {
                    code: 'PROFILE_ROOT_READ_FAILED',
                    cause: error,
                    dir: this.root,
                },
            );
        }

        const profiles = [];
        for (const entry of entries) {
            if (!entry.name.startsWith(SESSION_DIR_PREFIX)) continue;
            const name = entry.name.slice(SESSION_DIR_PREFIX.length);
            try {
                validateProfileName(name);
            } catch (ignoredError) {
                continue;
            }
            const dir = path.join(this.root, entry.name);
            const info = this._describe(name, dir);
            if (info) profiles.push(info);
        }
        return profiles.sort((left, right) =>
            left.name.localeCompare(right.name),
        );
    }

    /**
     * Create the profile directory if it does not exist yet.
     *
     * @param {string} name
     * @returns {Object} profile metadata
     */
    create(name) {
        const dir = this.dirFor(name);
        try {
            fs.mkdirSync(dir, { recursive: true });
        } catch (error) {
            throw new ProfileError(
                `Could not create profile ${name} at ${dir}.`,
                {
                    code: 'PROFILE_CREATE_FAILED',
                    cause: error,
                    dir,
                },
            );
        }
        const info = this.get(name);
        if (!info) {
            throw new ProfileError(
                `Profile ${name} was created but is not a directory at ${dir}.`,
                { code: 'PROFILE_CREATE_FAILED', dir },
            );
        }
        return info;
    }

    /**
     * Remove a profile directory. Refuses while a client in this process owns
     * the profile.
     *
     * @param {string} name
     * @returns {Promise<boolean>} true when a directory was removed
     */
    async remove(name) {
        const dir = this.dirFor(name);
        const token = claimProfile(dir, 'ProfileManager');
        try {
            if (!isDirectory(dir)) return false;
            try {
                await fs.promises.rm(dir, {
                    recursive: true,
                    force: true,
                    maxRetries: this.rmMaxRetries,
                });
            } catch (error) {
                throw new ProfileError(
                    `Could not remove profile ${name} at ${dir}.`,
                    {
                        code: 'PROFILE_REMOVE_FAILED',
                        cause: error,
                        dir,
                    },
                );
            }
            return true;
        } finally {
            releaseProfileClaim(dir, token);
        }
    }

    /**
     * Clear stale Chromium lock files in a profile. A lock held by a live
     * process on this host is reported as `PROFILE_LOCKED` instead of being
     * removed; the profile must not be owned by a client in this process.
     *
     * @param {string} name
     * @returns {Promise<string[]>} removed lock file names
     */
    async cleanupLocks(name) {
        const dir = this.dirFor(name);
        const token = claimProfile(dir, 'ProfileManager');
        try {
            if (!isDirectory(dir)) return [];
            const lifecycle = new BrowserLifecycle({ userDataDir: dir });
            return await lifecycle.cleanupProfileLocks(dir);
        } finally {
            releaseProfileClaim(dir, token);
        }
    }

    /**
     * Build a `LocalAuth` strategy bound to this profile.
     *
     * @param {string} name
     * @param {Object} [options]
     * @param {number} [options.rmMaxRetries]
     * @returns {import('../authStrategies/LocalAuth')}
     */
    auth(name, options = {}) {
        validateProfileName(name);
        const source =
            options !== null && typeof options === 'object' ? options : {};
        return new LocalAuth({
            ...source,
            clientId: name,
            dataPath: this.root,
            rmMaxRetries:
                source.rmMaxRetries === undefined
                    ? this.rmMaxRetries
                    : source.rmMaxRetries,
        });
    }

    /**
     * Build a `Client` configured for this profile.
     *
     * @param {string} name
     * @param {Object} [options] - Client options (without `authStrategy`)
     * @returns {import('../Client')}
     */
    client(name, options = {}) {
        if (options !== null && typeof options !== 'object') {
            throw new TypeError(
                'ProfileManager client options must be an object.',
            );
        }
        const source = options || {};
        if (source.authStrategy !== undefined) {
            throw new ProfileError(
                'ProfileManager.client() configures authStrategy itself; use profiles.auth() with the Client constructor when you need a custom strategy.',
                { code: 'PROFILE_AUTH_CONFLICT' },
            );
        }
        const Client = require('../Client');
        return new Client({
            ...source,
            authStrategy: this.auth(name),
        });
    }

    /**
     * @param {string} name
     * @param {string} dir
     * @returns {Object | null}
     */
    _describe(name, dir) {
        let stats;
        try {
            stats = fs.statSync(dir);
            if (!stats.isDirectory()) return null;
        } catch (ignoredError) {
            return null;
        }

        let hasSession = false;
        try {
            hasSession =
                fs.existsSync(path.join(dir, 'Local State')) ||
                fs.existsSync(path.join(dir, 'Default'));
        } catch (ignoredError) {
            // Unreadable session data is reported as no session.
        }

        const lockFiles = [];
        for (const lockFile of [...LOCK_FILES, 'lockfile']) {
            try {
                if (fs.existsSync(path.join(dir, lockFile))) {
                    lockFiles.push(lockFile);
                }
            } catch (ignoredError) {
                // Ignore unreadable lock entries; the launch path will report them.
            }
        }

        return {
            name,
            dir,
            exists: true,
            inUse: isProfileInUse(dir),
            hasSession,
            lockFiles,
            updatedAt: stats.mtime instanceof Date ? stats.mtime : null,
        };
    }
}

module.exports = ProfileManager;
module.exports.ProfileManager = ProfileManager;
module.exports.ProfileError = ProfileError;
