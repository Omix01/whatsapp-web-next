'use strict';

/**
 * Read-only overlay retirement check.
 *
 * For every active patch overlay, tests the patch against a supplied wa-js
 * checkout without modifying it:
 *
 * - `needed`: the patch still applies forward, so the overlay is still valid.
 * - `retire`: the patch is already present upstream (reverse check passes).
 * - `refresh`: neither forward nor reverse applies; upstream drifted and a
 *   human must decide whether to refresh or retire the overlay.
 * - `manual-review`: non-patch overlay kinds cannot be judged from the source.
 */

const fs = require('node:fs');
const path = require('node:path');
const { validateOverlays } = require('./overlays.cjs');
const { checkPatchApplies, loadOverlayEntry } = require('./patch-utils.cjs');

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

function planOverlayRetirement(options = {}) {
    const root = path.resolve(
        options.root || path.join(__dirname, '..', '..', '..'),
    );
    if (typeof options.waJsRoot !== 'string' || options.waJsRoot.length === 0) {
        return {
            ok: false,
            errors: ['missing_wa_js_root'],
            report: null,
        };
    }
    const waJsRoot = path.resolve(options.waJsRoot);
    let waJsStat;
    try {
        waJsStat = fs.statSync(waJsRoot);
    } catch (ignoredError) {
        return {
            ok: false,
            errors: ['wa_js_root_missing'],
            report: null,
        };
    }
    if (!waJsStat.isDirectory()) {
        return { ok: false, errors: ['wa_js_root_missing'], report: null };
    }
    const engineVersion = readPackageVersion(waJsRoot);
    if (!engineVersion) {
        return { ok: false, errors: ['wa_js_package_invalid'], report: null };
    }

    const registry = validateOverlays({
        root,
        overlaysDir: options.overlaysDir
            ? path.resolve(options.overlaysDir)
            : undefined,
    });
    if (!registry.ok) {
        return { ok: false, errors: registry.errors, report: null };
    }

    const results = [];
    const skipped = [];
    for (const item of registry.overlays) {
        if (item.status !== 'active') {
            skipped.push({
                id: item.id,
                status: item.status,
                reason: `status_${item.status}`,
            });
            continue;
        }
        const entry = loadOverlayEntry(registry.overlaysDir, item.id);
        if (!entry) {
            return {
                ok: false,
                errors: [`invalid_overlay_json:${item.id}`],
                report: null,
            };
        }
        const base = {
            id: entry.id,
            kind: entry.kind,
            waJsBase: entry.waJsBase,
            pinChanged: engineVersion !== entry.waJsBase,
        };
        if (entry.kind !== 'patch-overlay') {
            results.push({
                ...base,
                outcome: 'manual-review',
                reason: 'non-patch-overlay',
            });
            continue;
        }
        const patchPath = path.join(root, entry.patch);
        if (!fs.existsSync(patchPath)) {
            results.push({
                ...base,
                outcome: 'manual-review',
                reason: 'missing_patch_file',
            });
            continue;
        }
        const forward = checkPatchApplies(waJsRoot, patchPath, false);
        if (forward.ok) {
            results.push({ ...base, outcome: 'needed' });
            continue;
        }
        const reverse = checkPatchApplies(waJsRoot, patchPath, true);
        if (reverse.ok) {
            results.push({
                ...base,
                outcome: 'retire',
                reason: 'patch_already_present',
            });
            continue;
        }
        results.push({
            ...base,
            outcome: 'refresh',
            reason: 'patch_no_longer_applies',
        });
    }

    const summary = {
        active: results.length,
        needed: results.filter((item) => item.outcome === 'needed').length,
        retire: results.filter((item) => item.outcome === 'retire').length,
        refresh: results.filter((item) => item.outcome === 'refresh').length,
        manualReview: results.filter((item) => item.outcome === 'manual-review')
            .length,
        skipped: skipped.length,
    };
    const retireCandidates = results
        .filter((item) => item.outcome === 'retire')
        .map((item) => item.id);
    const refreshCandidates = results
        .filter((item) => item.outcome === 'refresh')
        .map((item) => item.id);
    const actionable =
        retireCandidates.length > 0 || refreshCandidates.length > 0;

    return {
        ok: true,
        errors: [],
        report: {
            schemaVersion: 1,
            tool: 'overlay-retire',
            engine: { version: engineVersion },
            results,
            skipped,
            summary,
            retireCandidates,
            refreshCandidates,
            actionable,
        },
    };
}

module.exports = { planOverlayRetirement };
