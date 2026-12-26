'use strict';

/**
 * Shared helpers for overlay build and retirement checks.
 *
 * Everything here is read-only against the wa-js checkout: patches are only
 * applied to a throwaway staging directory created by the caller.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SAFE_PATCH_PATH = /^[A-Za-z0-9._@+/-]+$/;
const OVERLAY_ID = /^[a-z0-9][a-z0-9._-]*$/;

class PatchUtilError extends Error {
    constructor(message, code) {
        super(message);
        this.name = 'PatchUtilError';
        this.code = code;
    }
}

function sha256Text(input) {
    const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input);
    const normalized = bytes.includes(0)
        ? bytes
        : Buffer.from(bytes.toString('utf8').replace(/\r\n/g, '\n'), 'utf8');
    return crypto.createHash('sha256').update(normalized).digest('hex');
}

function sha256File(file) {
    return sha256Text(fs.readFileSync(file));
}

function isSafePatchPath(candidate) {
    if (typeof candidate !== 'string' || candidate.length === 0) return false;
    if (candidate.includes('\\') || candidate.includes(':')) return false;
    if (!SAFE_PATCH_PATH.test(candidate)) return false;
    if (candidate.startsWith('/')) return false;
    return candidate
        .split('/')
        .every(
            (segment) =>
                segment.length > 0 && segment !== '.' && segment !== '..',
        );
}

function parsePatchHeaderPath(line, prefix) {
    const raw = line.split('\t')[0].trim();
    if (raw === '/dev/null') return null;
    if (!raw.startsWith(prefix)) {
        throw new PatchUtilError(
            'Patch paths must use git a/ and b/ prefixes.',
            'unsupported_patch_path',
        );
    }
    const candidate = raw.slice(prefix.length);
    if (!isSafePatchPath(candidate)) {
        throw new PatchUtilError(
            `Unsafe patch path: ${candidate}`,
            'unsafe_patch_path',
        );
    }
    return candidate;
}

/**
 * Extract the repo-relative target paths touched by a unified git patch.
 * Rejects binary patches, renames/copies, deletions and unsafe paths.
 *
 * @param {string} patchText
 * @returns {{ paths: string[] }}
 */
function parsePatchPaths(patchText) {
    if (typeof patchText !== 'string' || patchText.length === 0) {
        throw new PatchUtilError('Patch is empty.', 'empty_patch');
    }
    const lines = patchText.split(/\r?\n/);
    const touched = new Set();
    let sawHunk = false;
    let oldRemaining = 0;
    let newRemaining = 0;

    for (const line of lines) {
        if (oldRemaining > 0 || newRemaining > 0) {
            if (line.startsWith('\\')) continue;
            if (line.startsWith('-')) {
                oldRemaining -= 1;
                continue;
            }
            if (line.startsWith('+')) {
                newRemaining -= 1;
                continue;
            }
            if (line.startsWith(' ') || line === '') {
                oldRemaining -= 1;
                newRemaining -= 1;
                continue;
            }
            throw new PatchUtilError(
                'Malformed patch hunk.',
                'malformed_patch',
            );
        }

        if (
            line.startsWith('GIT binary patch') ||
            line.startsWith('Binary files ')
        ) {
            throw new PatchUtilError(
                'Binary patches are not supported.',
                'binary_patch_unsupported',
            );
        }
        if (
            line.startsWith('rename from ') ||
            line.startsWith('rename to ') ||
            line.startsWith('copy from ') ||
            line.startsWith('copy to ')
        ) {
            throw new PatchUtilError(
                'Rename or copy patches are not supported.',
                'rename_patch_unsupported',
            );
        }
        if (line.startsWith('--- ')) {
            parsePatchHeaderPath(line.slice(4), 'a/');
            continue;
        }
        if (line.startsWith('+++ ')) {
            const target = parsePatchHeaderPath(line.slice(4), 'b/');
            if (target === null) {
                throw new PatchUtilError(
                    'Patch deletes a file, which overlays must not do.',
                    'patch_deletes_file',
                );
            }
            touched.add(target);
            continue;
        }
        const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
        if (hunk) {
            sawHunk = true;
            oldRemaining = hunk[2] === undefined ? 1 : Number(hunk[2]);
            newRemaining = hunk[4] === undefined ? 1 : Number(hunk[4]);
        }
    }

    if (oldRemaining !== 0 || newRemaining !== 0) {
        throw new PatchUtilError('Malformed patch hunk.', 'malformed_patch');
    }
    if (!sawHunk || touched.size === 0) {
        throw new PatchUtilError(
            'Patch does not touch any files.',
            'empty_patch',
        );
    }
    return { paths: [...touched].sort() };
}

function runGit(cwd, args) {
    const result = spawnSync('git', ['-c', 'core.autocrlf=false', ...args], {
        cwd,
        encoding: 'utf8',
        windowsHide: true,
    });
    return {
        ok: !result.error && result.status === 0,
        status: result.status,
        stdout: result.stdout || '',
        stderr:
            result.stderr ||
            (result.error && result.error.message ? result.error.message : ''),
    };
}

/**
 * Run `git apply --check` (or its reverse) without writing anything.
 *
 * @param {string} cwd
 * @param {string} patchPath
 * @param {boolean} [reverse]
 * @returns {{ ok: boolean, stderr: string }}
 */
function checkPatchApplies(cwd, patchPath, reverse = false) {
    const args = ['apply', '--check'];
    if (reverse) args.push('--reverse');
    args.push(patchPath);
    const result = runGit(cwd, args);
    return { ok: result.ok, stderr: result.stderr.trim() };
}

function applyPatch(cwd, patchPath) {
    return runGit(cwd, ['apply', '--whitespace=nowarn', patchPath]);
}

function samePath(left, right) {
    const resolve = (value) => {
        try {
            return fs.realpathSync(value);
        } catch (ignoredError) {
            return path.resolve(value);
        }
    };
    const a = resolve(left);
    const b = resolve(right);
    return process.platform === 'win32'
        ? a.toLowerCase() === b.toLowerCase()
        : a === b;
}

/**
 * Return the commit SHA only when the checkout itself is the repository root,
 * so a loose directory nested inside another repository is not mistaken for a
 * pinned git checkout.
 *
 * @param {string} cwd
 * @returns {string | null}
 */
function getGitHead(cwd) {
    const top = runGit(cwd, ['rev-parse', '--show-toplevel']);
    if (!top.ok) return null;
    if (!samePath(top.stdout.trim(), cwd)) return null;
    const head = runGit(cwd, ['rev-parse', '--verify', 'HEAD']);
    if (!head.ok) return null;
    const value = head.stdout.trim().toLowerCase();
    return /^[0-9a-f]{7,64}$/.test(value) ? value : null;
}

function shaMatchesBase(head, baseSha) {
    if (typeof head !== 'string' || typeof baseSha !== 'string') return null;
    const a = head.toLowerCase();
    const b = baseSha.toLowerCase();
    if (!/^[0-9a-f]{7,64}$/.test(a) || !/^[0-9a-f]{7,64}$/.test(b)) {
        return null;
    }
    const shorter = a.length <= b.length ? a : b;
    const longer = a.length <= b.length ? b : a;
    return longer.startsWith(shorter);
}

function loadOverlayEntry(overlaysDir, id) {
    if (typeof id !== 'string' || !OVERLAY_ID.test(id)) return null;
    const entryPath = path.join(overlaysDir, id, 'overlay.json');
    if (!fs.existsSync(entryPath)) return null;
    try {
        return JSON.parse(fs.readFileSync(entryPath, 'utf8'));
    } catch (ignoredError) {
        return null;
    }
}

module.exports = {
    OVERLAY_ID,
    PatchUtilError,
    applyPatch,
    checkPatchApplies,
    getGitHead,
    isSafePatchPath,
    loadOverlayEntry,
    parsePatchPaths,
    sha256File,
    sha256Text,
    shaMatchesBase,
};
