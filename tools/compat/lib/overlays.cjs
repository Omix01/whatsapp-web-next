'use strict';

/**
 * Temporary override ("overlay") registry validation.
 *
 * An overlay is allowed only when the read-only probe shows blocking drift in
 * the pinned wa-js engine and no released wa-js version contains the fix.
 * Every entry must carry an upstream reference, a fingerprint, tests and a
 * retirement condition so an overlay can never become a silent permanent fork.
 */

const fs = require('fs');
const path = require('path');

const KINDS = new Set(['patch-overlay', 'runtime-shim', 'engine-bump']);
const STATUSES = new Set(['open', 'validated', 'active', 'retired']);
const ID_PATTERN = /^[a-z0-9][a-z0-9._-]*$/;
const FINGERPRINT_PATTERN = /^[0-9a-f]{12,64}$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const SEMVER_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const SHA_PATTERN = /^[0-9a-f]{7,64}$/;

function isNonEmptyString(value) {
    return typeof value === 'string' && value.trim().length > 0;
}

function isHttpsUrl(value) {
    if (!isNonEmptyString(value)) return false;
    try {
        const url = new URL(value);
        return url.protocol === 'https:';
    } catch (ignoredError) {
        return false;
    }
}

function isSafeRepoRelativePath(value) {
    if (!isNonEmptyString(value)) return false;
    if (path.isAbsolute(value)) return false;
    if (value.includes('\\')) return false;
    return !value.split('/').includes('..');
}

function isValidDate(value) {
    if (typeof value !== 'string' || !DATE_PATTERN.test(value)) return false;
    const date = new Date(`${value}T00:00:00Z`);
    return (
        !Number.isNaN(date.getTime()) &&
        date.toISOString().slice(0, 10) === value
    );
}

function validateOverlayEntry(entry, options) {
    const { root, dirName } = options;
    const errors = [];
    const fail = (code) => errors.push(`${dirName}: ${code}`);

    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        return ['overlay_not_object'];
    }

    if (!isNonEmptyString(entry.id) || !ID_PATTERN.test(entry.id)) {
        fail('invalid_id');
    } else if (entry.id !== dirName) {
        fail('id_directory_mismatch');
    }
    if (!KINDS.has(entry.kind)) fail('invalid_kind');
    if (!STATUSES.has(entry.status)) fail('invalid_status');
    if (
        !isNonEmptyString(entry.waJsBase) ||
        !SEMVER_PATTERN.test(entry.waJsBase)
    ) {
        fail('invalid_wa_js_base');
    }
    if (
        !isNonEmptyString(entry.waJsBaseSha) ||
        !SHA_PATTERN.test(entry.waJsBaseSha)
    ) {
        fail('invalid_wa_js_base_sha');
    }
    if (!isHttpsUrl(entry.upstreamRef)) {
        fail('invalid_upstream_ref');
    }
    if (!isNonEmptyString(entry.retireWhen)) {
        fail('missing_retire_when');
    }
    if (
        typeof entry.fingerprint !== 'string' ||
        !FINGERPRINT_PATTERN.test(entry.fingerprint)
    ) {
        fail('invalid_fingerprint');
    }
    if (!isValidDate(entry.addedAt)) {
        fail('invalid_added_at');
    }

    if (
        !Array.isArray(entry.whatsappWebVersions) ||
        entry.whatsappWebVersions.length === 0 ||
        !entry.whatsappWebVersions.every(isNonEmptyString)
    ) {
        fail('invalid_whatsapp_web_versions');
    } else if (
        new Set(entry.whatsappWebVersions).size !==
        entry.whatsappWebVersions.length
    ) {
        fail('duplicate_whatsapp_web_versions');
    }

    if (!isSafeRepoRelativePath(entry.recordedIn)) {
        fail('invalid_recorded_in');
    }

    if (
        !Array.isArray(entry.tests) ||
        entry.tests.length === 0 ||
        !entry.tests.every(isSafeRepoRelativePath)
    ) {
        fail('invalid_tests');
    }

    const lifecycleAllowsFiles = entry.status !== 'open';

    if (entry.kind === 'patch-overlay') {
        if (!isSafeRepoRelativePath(entry.patch)) {
            fail('missing_patch_path');
        } else if (!entry.patch.startsWith(`compat/overlays/${dirName}/`)) {
            fail('patch_outside_overlay_dir');
        } else if (
            lifecycleAllowsFiles &&
            !fs.existsSync(path.join(root, entry.patch))
        ) {
            fail(`missing_patch_file:${entry.patch}`);
        }
    }

    if (lifecycleAllowsFiles) {
        if (
            isSafeRepoRelativePath(entry.recordedIn) &&
            !fs.existsSync(path.join(root, entry.recordedIn))
        ) {
            fail(`missing_recorded_in_file:${entry.recordedIn}`);
        }
        if (
            Array.isArray(entry.tests) &&
            entry.tests.every(isSafeRepoRelativePath)
        ) {
            for (const testPath of entry.tests) {
                if (!fs.existsSync(path.join(root, testPath))) {
                    fail(`missing_test_file:${testPath}`);
                }
            }
        }
    }

    return errors;
}

function listOverlayDirs(overlaysDir) {
    if (!fs.existsSync(overlaysDir)) return [];
    return fs
        .readdirSync(overlaysDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort();
}

function validateOverlays(options = {}) {
    const root = path.resolve(
        options.root || path.join(__dirname, '..', '..', '..'),
    );
    const overlaysDir = path.resolve(
        options.overlaysDir || path.join(root, 'compat', 'overlays'),
    );
    const errors = [];
    const overlays = [];

    if (!fs.existsSync(overlaysDir)) {
        return {
            ok: false,
            root,
            overlaysDir,
            overlays,
            errors: [`overlay registry directory not found: ${overlaysDir}`],
        };
    }

    const seenFingerprints = new Map();
    for (const dirName of listOverlayDirs(overlaysDir)) {
        const overlayDir = path.join(overlaysDir, dirName);
        const entryPath = path.join(overlayDir, 'overlay.json');
        if (!fs.existsSync(entryPath)) {
            errors.push(`${dirName}: missing_overlay_json`);
            continue;
        }
        let entry;
        try {
            entry = JSON.parse(fs.readFileSync(entryPath, 'utf8'));
        } catch (error) {
            errors.push(`${dirName}: invalid_json: ${error.message}`);
            continue;
        }
        const entryErrors = validateOverlayEntry(entry, {
            root,
            overlayDir,
            dirName,
        });
        errors.push(...entryErrors);
        overlays.push({
            dir: dirName,
            id: entry && entry.id,
            kind: entry && entry.kind,
            status: entry && entry.status,
            fingerprint: entry && entry.fingerprint,
            upstreamRef: entry && entry.upstreamRef,
        });
        if (
            entry &&
            typeof entry.fingerprint === 'string' &&
            entry.status !== 'retired'
        ) {
            if (seenFingerprints.has(entry.fingerprint)) {
                errors.push(
                    `${dirName}: duplicate_active_fingerprint:${entry.fingerprint} (also ${seenFingerprints.get(entry.fingerprint)})`,
                );
            } else {
                seenFingerprints.set(entry.fingerprint, dirName);
            }
        }
    }

    return { ok: errors.length === 0, root, overlaysDir, overlays, errors };
}

module.exports = {
    KINDS,
    STATUSES,
    validateOverlayEntry,
    validateOverlays,
};
