'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const { validateOverlays } = require('./lib/overlays.cjs');

const VALID_FINGERPRINT = 'abcdef123456';

function writeJson(file, value) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', 'utf8');
}

function createFixtureRepo() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'overlay-registry-'));
    fs.mkdirSync(path.join(root, 'compat', 'overlays'), { recursive: true });
    fs.mkdirSync(path.join(root, 'tests', 'compat'), { recursive: true });
    fs.writeFileSync(
        path.join(root, 'tests', 'compat', 'overlay-fixture.test.cjs'),
        '// fixture test\n',
        'utf8',
    );
    return root;
}

function validOverlay(overrides = {}) {
    return {
        id: '2026-12-26-fixture-fix',
        kind: 'patch-overlay',
        status: 'validated',
        waJsBase: '4.8.6',
        waJsBaseSha: 'e870296ad9',
        whatsappWebVersions: ['2.3000.1038792969-alpha'],
        upstreamRef: 'https://github.com/wppconnect-team/wa-js/pull/3886',
        recordedIn: 'compat/overlays/2026-12-26-fixture-fix/plan.json',
        patch: 'compat/overlays/2026-12-26-fixture-fix/overlay.patch',
        fingerprint: VALID_FINGERPRINT,
        addedAt: '2026-12-26',
        retireWhen: 'wa-js release includes the referenced upstream fix',
        tests: ['tests/compat/overlay-fixture.test.cjs'],
        ...overrides,
    };
}

function addOverlay(root, entry, { createFiles = true } = {}) {
    const dir = path.join(root, 'compat', 'overlays', entry.id);
    writeJson(path.join(dir, 'overlay.json'), entry);
    if (createFiles) {
        fs.writeFileSync(
            path.join(dir, 'plan.json'),
            '{"fixture": true}\n',
            'utf8',
        );
        fs.writeFileSync(
            path.join(dir, 'overlay.patch'),
            '--- a/fixture\n+++ b/fixture\n',
            'utf8',
        );
    }
}

test('an empty overlay registry is valid', () => {
    const root = createFixtureRepo();
    try {
        const result = validateOverlays({ root });
        assert.equal(result.ok, true);
        assert.deepEqual(result.overlays, []);
        assert.deepEqual(result.errors, []);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('accepts a complete registered overlay', () => {
    const root = createFixtureRepo();
    try {
        addOverlay(root, validOverlay());
        const result = validateOverlays({ root });
        assert.deepEqual(result.errors, []);
        assert.equal(result.ok, true);
        assert.equal(result.overlays.length, 1);
        assert.equal(result.overlays[0].status, 'validated');
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('requires upstream reference, fingerprint, retirement condition and tests', () => {
    const root = createFixtureRepo();
    try {
        const entry = validOverlay({
            upstreamRef: null,
            fingerprint: 'not-a-fingerprint',
            retireWhen: '',
            tests: [],
            whatsappWebVersions: [],
        });
        addOverlay(root, entry);
        const result = validateOverlays({ root });
        assert.equal(result.ok, false);
        for (const expected of [
            'invalid_upstream_ref',
            'invalid_fingerprint',
            'missing_retire_when',
            'invalid_tests',
            'invalid_whatsapp_web_versions',
        ]) {
            assert.ok(
                result.errors.some((error) => error.endsWith(`: ${expected}`)),
                `expected ${expected} in ${result.errors.join(', ')}`,
            );
        }
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('validated and active overlays require existing evidence files', () => {
    const root = createFixtureRepo();
    try {
        const entry = validOverlay({ status: 'active' });
        addOverlay(root, entry, { createFiles: false });
        const result = validateOverlays({ root });
        assert.equal(result.ok, false);
        assert.ok(
            result.errors.some((error) =>
                error.includes('missing_recorded_in_file'),
            ),
        );
        assert.ok(
            result.errors.some((error) => error.includes('missing_patch_file')),
        );
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('rejects id mismatch, unsafe paths and duplicate active fingerprints', () => {
    const root = createFixtureRepo();
    try {
        addOverlay(root, validOverlay({ id: '2026-12-26-first' }), {
            createFiles: true,
        });
        // Fix recordedIn/patch paths for the renamed id.
        const firstDir = path.join(
            root,
            'compat',
            'overlays',
            '2026-12-26-first',
        );
        writeJson(
            path.join(firstDir, 'overlay.json'),
            validOverlay({
                id: '2026-12-26-first',
                recordedIn: 'compat/overlays/2026-12-26-first/plan.json',
                patch: 'compat/overlays/2026-12-26-first/overlay.patch',
            }),
        );
        const secondDir = path.join(
            root,
            'compat',
            'overlays',
            '2026-12-26-second',
        );
        writeJson(
            path.join(secondDir, 'overlay.json'),
            validOverlay({
                id: 'mismatched-id',
                recordedIn: '../outside.json',
                tests: ['../escape.test.cjs'],
            }),
        );
        const result = validateOverlays({ root });
        assert.equal(result.ok, false);
        assert.ok(
            result.errors.includes('2026-12-26-second: id_directory_mismatch'),
        );
        assert.ok(
            result.errors.includes('2026-12-26-second: invalid_recorded_in'),
        );
        assert.ok(result.errors.includes('2026-12-26-second: invalid_tests'));
        assert.ok(
            result.errors.some((error) =>
                error.includes('duplicate_active_fingerprint'),
            ),
        );
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('CLI exits 0 for a valid registry and 1 for an invalid one', () => {
    const root = createFixtureRepo();
    try {
        const script = path.join(__dirname, 'validate-overlays.cjs');
        const ok = spawnSync(process.execPath, [script, '--root', root], {
            encoding: 'utf8',
        });
        assert.equal(ok.status, 0, ok.stderr);
        assert.match(ok.stdout, /overlay registry valid: 0 registered/);

        const bad = validOverlay({ status: 'bogus', id: 'bad' });
        addOverlay(root, bad, { createFiles: false });
        const fail = spawnSync(process.execPath, [script, '--root', root], {
            encoding: 'utf8',
        });
        assert.equal(fail.status, 1);
        assert.match(fail.stderr, /overlay registry invalid/);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
