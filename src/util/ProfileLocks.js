'use strict';

const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_PROFILE_ROOT = './.wwebjs_auth';
const PROFILE_NAME_PATTERN = /^[-_\w]+$/i;

const activeProfiles = new Map();

class ProfileError extends Error {
    /**
     * @param {string} message
     * @param {Object} [options]
     * @param {string} [options.code]
     * @param {*} [options.cause]
     * @param {string} [options.dir]
     * @param {string} [options.owner]
     */
    constructor(message, options = {}) {
        super(
            message,
            options && options.cause !== undefined
                ? { cause: options.cause }
                : undefined,
        );
        this.name = new.target.name;
        this.code = options.code || 'PROFILE_ERROR';
        if (options.dir !== undefined) this.dir = options.dir;
        if (options.owner !== undefined) this.owner = options.owner;
    }
}

/**
 * Validate a profile name so it can be used in a `session-<name>` directory
 * without allowing path traversal.
 *
 * @param {string} name
 * @returns {string}
 */
function validateProfileName(name) {
    if (typeof name !== 'string' || !PROFILE_NAME_PATTERN.test(name)) {
        throw new ProfileError(
            'Invalid profile name. Only alphanumeric characters, underscores and hyphens are allowed.',
            { code: 'PROFILE_NAME_INVALID' },
        );
    }
    return name;
}

/**
 * @param {string} root
 * @param {string} name
 * @returns {string} absolute profile directory
 */
function resolveProfileDir(root, name) {
    const base =
        typeof root === 'string' && root.trim().length > 0
            ? root
            : DEFAULT_PROFILE_ROOT;
    return path.resolve(base, `session-${validateProfileName(name)}`);
}

/**
 * Resolve symlinks in the existing ancestors while preserving a missing tail.
 * This keeps the same key before and after the browser creates the directory.
 *
 * @param {string} target
 * @returns {string}
 */
function canonicalizePath(target) {
    const resolved = path.resolve(target);
    const missing = [];
    let current = resolved;
    for (;;) {
        try {
            const real = fs.realpathSync.native(current);
            return missing.length
                ? path.join(real, ...missing.reverse())
                : real;
        } catch (ignoredError) {
            const parent = path.dirname(current);
            if (parent === current) return resolved;
            missing.push(path.basename(current));
            current = parent;
        }
    }
}

/**
 * @param {string} dir
 * @returns {string} normalized key used by the in-process registry
 */
function profileKey(dir) {
    if (typeof dir !== 'string' || dir.length === 0) {
        throw new ProfileError('A profile directory is required.', {
            code: 'PROFILE_DIR_INVALID',
        });
    }
    const canonical = canonicalizePath(dir);
    return process.platform === 'win32' ? canonical.toLowerCase() : canonical;
}

/**
 * Claim a profile directory for one live browser in this process. Chromium
 * cannot safely share a user-data directory between two running browsers.
 *
 * @param {string} dir
 * @param {string} [owner]
 * @returns {symbol} release token
 */
function claimProfile(dir, owner = 'Client') {
    const key = profileKey(dir);
    const active = activeProfiles.get(key);
    if (active) {
        throw new ProfileError(
            `Profile ${active.dir} is already in use in this process by ${active.owner}. Call destroy() on that client or use a different profile.`,
            {
                code: 'PROFILE_IN_USE',
                dir: active.dir,
                owner: active.owner,
            },
        );
    }
    const token = Symbol('profile-claim');
    activeProfiles.set(key, {
        dir: path.resolve(dir),
        owner,
        token,
    });
    return token;
}

/**
 * Release a claim previously returned by `claimProfile`.
 *
 * @param {string} dir
 * @param {symbol} token
 * @returns {boolean} true when the claim was released
 */
function releaseProfileClaim(dir, token) {
    const key = profileKey(dir);
    const active = activeProfiles.get(key);
    if (!active || active.token !== token) return false;
    activeProfiles.delete(key);
    return true;
}

/**
 * @param {string} dir
 * @returns {{ dir: string, owner: string } | null}
 */
function getProfileInUse(dir) {
    try {
        const active = activeProfiles.get(profileKey(dir));
        return active ? { dir: active.dir, owner: active.owner } : null;
    } catch (ignoredError) {
        return null;
    }
}

/**
 * @param {string} dir
 * @returns {boolean}
 */
function isProfileInUse(dir) {
    return Boolean(getProfileInUse(dir));
}

/**
 * Test helper: clear the in-process registry between unit tests.
 *
 * @returns {void}
 */
function resetProfileClaims() {
    activeProfiles.clear();
}

module.exports = {
    DEFAULT_PROFILE_ROOT,
    PROFILE_NAME_PATTERN,
    ProfileError,
    claimProfile,
    getProfileInUse,
    isProfileInUse,
    profileKey,
    releaseProfileClaim,
    resetProfileClaims,
    resolveProfileDir,
    validateProfileName,
};
