'use strict';

/**
 * Overlay build gate.
 *
 * Verifies that a registered patch overlay targets the pinned wa-js base
 * version, applies cleanly to a throwaway copy of the touched files, and
 * records deterministic SHA-256 hashes for the patch and the staged files.
 *
 * This repository does not vendor wa-js yet, so no bundle is produced here.
 * The report states `bundleBuilt: false` explicitly; bundle regeneration is
 * deferred until the engine wiring PR adds a pinned wa-js dependency.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { validateOverlays } = require('./overlays.cjs');
const {
    OVERLAY_ID,
    PatchUtilError,
    applyPatch,
    checkPatchApplies,
    getGitHead,
    loadOverlayEntry,
    parsePatchPaths,
    sha256File,
    sha256Text,
    shaMatchesBase,
} = require('./patch-utils.cjs');

const BUNDLE_NOTE =
    'wa-js is not vendored in this package; this gate verifies the overlay against the pinned source and records SHA-256 hashes. Bundle regeneration runs once the engine wiring lands.';

function readPackageVersion(waJsRoot) {
    try {
        const pkg = JSON.parse(
            fs.readFileSync(path.join(waJsRoot, 'package.json'), 'utf8'),
        );
        return typeof pkg.version === 'string' && pkg.version.length > 0
            ? pkg.version
            : null;
    } catch (ignoredError) {
        return null;
    }
}

function copyTouchedFiles(waJsRoot, stagingDir, relativePaths) {
    for (const relativePath of relativePaths) {
        const source = path.join(waJsRoot, ...relativePath.split('/'));
        let stat;
        try {
            stat = fs.lstatSync(source);
        } catch (error) {
            if (error && error.code === 'ENOENT') continue;
            throw error;
        }
        if (!stat.isFile()) {
            throw new PatchUtilError(
                `Overlay target is not a regular file: ${relativePath}`,
                'unsafe_patch_target',
            );
        }
        const destination = path.join(stagingDir, ...relativePath.split('/'));
        fs.mkdirSync(path.dirname(destination), { recursive: true });
        fs.copyFileSync(source, destination);
    }
}

function buildOverlay(options = {}) {
    const root = path.resolve(
        options.root || path.join(__dirname, '..', '..', '..'),
    );
    const warnings = [];
    const fail = (code, extra = {}) => ({
        ok: false,
        errors: [code],
        warnings,
        ...extra,
    });

    if (typeof options.id !== 'string' || !OVERLAY_ID.test(options.id)) {
        return fail('missing_or_invalid_overlay_id');
    }
    const registry = validateOverlays({
        root,
        overlaysDir: options.overlaysDir
            ? path.resolve(options.overlaysDir)
            : undefined,
    });
    if (!registry.ok) {
        return { ok: false, errors: registry.errors, warnings };
    }
    if (!registry.overlays.some((item) => item.id === options.id)) {
        return fail(`overlay_not_found:${options.id}`);
    }
    const entry = loadOverlayEntry(registry.overlaysDir, options.id);
    if (!entry) return fail(`invalid_overlay_json:${options.id}`);
    if (entry.status === 'retired') return fail('overlay_retired');
    if (entry.kind !== 'patch-overlay') return fail('unsupported_kind');

    if (typeof options.waJsRoot !== 'string' || options.waJsRoot.length === 0) {
        return fail('missing_wa_js_root');
    }
    const waJsRoot = path.resolve(options.waJsRoot);
    let waJsStat;
    try {
        waJsStat = fs.statSync(waJsRoot);
    } catch (ignoredError) {
        return fail('wa_js_root_missing');
    }
    if (!waJsStat.isDirectory()) return fail('wa_js_root_missing');

    const patchPath = path.join(root, entry.patch);
    if (!fs.existsSync(patchPath)) return fail('missing_patch_file');

    const waJsVersion = readPackageVersion(waJsRoot);
    if (!waJsVersion) return fail('wa_js_package_invalid');
    if (waJsVersion !== entry.waJsBase) {
        return fail('base_version_mismatch', {
            details: { expected: entry.waJsBase, actual: waJsVersion },
        });
    }

    const gitHead = getGitHead(waJsRoot);
    const gitHeadMatchesBaseSha = shaMatchesBase(gitHead, entry.waJsBaseSha);
    if (gitHeadMatchesBaseSha === false) warnings.push('base_sha_mismatch');
    if (gitHeadMatchesBaseSha === null) warnings.push('base_sha_unverified');
    if (options.requireSha === true && gitHeadMatchesBaseSha !== true) {
        return fail(
            gitHeadMatchesBaseSha === false
                ? 'base_sha_mismatch'
                : 'base_sha_unverified',
            {
                details: { gitHead, expected: entry.waJsBaseSha },
            },
        );
    }

    let patchText;
    try {
        patchText = fs.readFileSync(patchPath, 'utf8');
    } catch (ignoredError) {
        return fail('patch_unreadable');
    }
    let relativePaths;
    try {
        relativePaths = parsePatchPaths(patchText).paths;
    } catch (error) {
        if (error instanceof PatchUtilError) return fail(error.code);
        throw error;
    }

    const tmpBase = options.tmpDir ? path.resolve(options.tmpDir) : os.tmpdir();
    fs.mkdirSync(tmpBase, { recursive: true });
    const staging = fs.mkdtempSync(path.join(tmpBase, 'wa-overlay-build-'));
    let stagedFiles;
    try {
        try {
            copyTouchedFiles(waJsRoot, staging, relativePaths);
        } catch (error) {
            if (error instanceof PatchUtilError) return fail(error.code);
            throw error;
        }
        const check = checkPatchApplies(staging, patchPath, false);
        if (!check.ok) {
            return fail('patch_apply_failed', {
                details: { git: check.stderr },
            });
        }
        const applied = applyPatch(staging, patchPath);
        if (!applied.ok) {
            return fail('patch_apply_failed', {
                details: { git: applied.stderr.trim() },
            });
        }
        stagedFiles = relativePaths.map((relativePath) => {
            const stagedPath = path.join(staging, ...relativePath.split('/'));
            return {
                path: relativePath,
                sha256: fs.existsSync(stagedPath)
                    ? sha256File(stagedPath)
                    : null,
            };
        });
        if (stagedFiles.some((item) => item.sha256 === null)) {
            return fail('staged_file_missing');
        }
    } finally {
        fs.rmSync(staging, { recursive: true, force: true });
    }

    const report = {
        schemaVersion: 1,
        tool: 'overlay-build',
        overlay: {
            id: entry.id,
            kind: entry.kind,
            status: entry.status,
            waJsBase: entry.waJsBase,
            waJsBaseSha: entry.waJsBaseSha,
            fingerprint: entry.fingerprint,
        },
        waJs: { version: waJsVersion, gitHead, gitHeadMatchesBaseSha },
        patch: { path: entry.patch, sha256: sha256Text(patchText) },
        stagedFiles,
        warnings,
        bundleBuilt: false,
        bundleNote: BUNDLE_NOTE,
    };
    return { ok: true, errors: [], warnings, report };
}

module.exports = { BUNDLE_NOTE, buildOverlay };
