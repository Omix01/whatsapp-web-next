'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const {
    PatchUtilError,
    getGitHead,
    isSafePatchPath,
    parsePatchPaths,
    sha256Text,
    shaMatchesBase,
} = require('./lib/patch-utils.cjs');
const { buildOverlay } = require('./lib/overlay-build.cjs');
const { planOverlayRetirement } = require('./lib/overlay-retire.cjs');

const VALID_FINGERPRINT = 'abcdef123456';
const BASE_SOURCE = 'one\ntwo\nthree\n';
const PATCH_TEXT = [
    'diff --git a/src/target.ts b/src/target.ts',
    '--- a/src/target.ts',
    '+++ b/src/target.ts',
    '@@ -1,3 +1,3 @@',
    ' one',
    '-two',
    '+TWO',
    ' three',
    '',
].join('\n');

function runGit(cwd, args) {
    const result = spawnSync(
        'git',
        [
            '-c',
            'core.autocrlf=false',
            '-c',
            'user.name=Test',
            '-c',
            'user.email=test@example.com',
            ...args,
        ],
        { cwd, encoding: 'utf8', windowsHide: true },
    );
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
}

function writeFile(file, content) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content, 'utf8');
}

function writeJson(file, value) {
    writeFile(file, JSON.stringify(value, null, 2) + '\n');
}

function createFixture({ patch = PATCH_TEXT, waJsContent = BASE_SOURCE } = {}) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'overlay-build-'));
    const waJsRoot = path.join(root, 'wa-js');
    writeJson(path.join(waJsRoot, 'package.json'), { version: '4.8.6' });
    writeFile(path.join(waJsRoot, 'src', 'target.ts'), waJsContent);
    runGit(waJsRoot, ['init', '-q']);
    runGit(waJsRoot, ['add', '.']);
    runGit(waJsRoot, ['commit', '-q', '-m', 'fixture']);
    const waJsHead = runGit(waJsRoot, ['rev-parse', 'HEAD']);

    const id = '2026-12-26-fixture-fix';
    const overlayDir = path.join(root, 'compat', 'overlays', id);
    writeFile(
        path.join(root, 'tests', 'compat', 'overlay-fixture.test.cjs'),
        '// fixture test\n',
    );
    writeJson(path.join(overlayDir, 'plan.json'), { fixture: true });
    writeFile(path.join(overlayDir, 'overlay.patch'), patch);
    writeJson(path.join(overlayDir, 'overlay.json'), {
        id,
        kind: 'patch-overlay',
        status: 'active',
        waJsBase: '4.8.6',
        waJsBaseSha: waJsHead,
        whatsappWebVersions: ['2.3000.1038792969-alpha'],
        upstreamRef: 'https://github.com/wppconnect-team/wa-js/pull/3886',
        recordedIn: `compat/overlays/${id}/plan.json`,
        patch: `compat/overlays/${id}/overlay.patch`,
        fingerprint: VALID_FINGERPRINT,
        addedAt: '2026-12-26',
        retireWhen: 'wa-js release includes the referenced upstream fix',
        tests: ['tests/compat/overlay-fixture.test.cjs'],
    });
    return { root, waJsRoot, waJsHead, id, overlayDir };
}

function setOverlayStatus(fixture, status) {
    const file = path.join(fixture.overlayDir, 'overlay.json');
    const entry = JSON.parse(fs.readFileSync(file, 'utf8'));
    entry.status = status;
    writeJson(file, entry);
}

function withFixture(options, callback) {
    const fixture = createFixture(options);
    try {
        callback(fixture);
    } finally {
        fs.rmSync(fixture.root, { recursive: true, force: true });
    }
}

test('parsePatchPaths accepts a normal patch and lists touched files', () => {
    assert.deepEqual(parsePatchPaths(PATCH_TEXT), { paths: ['src/target.ts'] });
});

test('parsePatchPaths rejects empty, binary, rename, delete and unsafe patches', () => {
    const cases = [
        ['', 'empty_patch'],
        ['just text\n', 'empty_patch'],
        [
            'diff --git a/x b/x\nGIT binary patch\nliteral 0\n',
            'binary_patch_unsupported',
        ],
        [
            'diff --git a/x b/y\nrename from x\nrename to y\n--- a/x\n+++ b/y\n@@ -1 +1 @@\n-a\n+b\n',
            'rename_patch_unsupported',
        ],
        [
            'diff --git a/x b/x\n--- a/x\n+++ /dev/null\n@@ -1 +0,0 @@\n-a\n',
            'patch_deletes_file',
        ],
        [
            'diff --git a/../x b/../x\n--- a/../x\n+++ b/../x\n@@ -1 +1 @@\n-a\n+b\n',
            'unsafe_patch_path',
        ],
        [
            'diff --git a/x b/x\n--- a/x\n+++ b/C:/x\n@@ -1 +1 @@\n-a\n+b\n',
            'unsafe_patch_path',
        ],
        [
            'diff --git a/x b/x\n--- a/x\n+++ b/../x\n@@ -1 +1 @@\n-a\n+b\n',
            'unsafe_patch_path',
        ],
        [
            'diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1,3 +1,3 @@\n one\n',
            'malformed_patch',
        ],
    ];
    for (const [patch, code] of cases) {
        assert.throws(
            () => parsePatchPaths(patch),
            (error) => error instanceof PatchUtilError && error.code === code,
            `${code} for ${JSON.stringify(patch.slice(0, 40))}`,
        );
    }
});

test('isSafePatchPath rejects traversal, absolute, drive and backslash paths', () => {
    assert.equal(isSafePatchPath('src/loader/file.ts'), true);
    for (const candidate of [
        '',
        '/etc/passwd',
        'C:/x',
        'a\\b',
        'a/../b',
        './a',
        'a//b',
        'a b',
    ]) {
        assert.equal(isSafePatchPath(candidate), false, candidate);
    }
});

test('sha256Text normalizes CRLF and shaMatchesBase handles short SHAs', () => {
    assert.equal(sha256Text('a\r\nb\n'), sha256Text('a\nb\n'));
    assert.notEqual(sha256Text('a\nb\n'), sha256Text('a\nc\n'));
    assert.equal(shaMatchesBase('e870296ad9abcdef', 'e870296ad9'), true);
    assert.equal(shaMatchesBase('e870296ad9', 'e870296ad9abcdef'), true);
    assert.equal(shaMatchesBase('aaaaaaaaaa', 'bbbbbbbbbb'), false);
    assert.equal(shaMatchesBase('not-a-sha', 'e870296ad9'), null);
});

test('getGitHead returns the SHA only for the repository root', () => {
    withFixture({}, (fixture) => {
        assert.equal(
            getGitHead(fixture.waJsRoot),
            fixture.waJsHead.toLowerCase(),
        );
        assert.equal(getGitHead(path.join(fixture.waJsRoot, 'src')), null);
    });
    const plain = fs.mkdtempSync(path.join(os.tmpdir(), 'overlay-nogit-'));
    try {
        assert.equal(getGitHead(plain), null);
    } finally {
        fs.rmSync(plain, { recursive: true, force: true });
    }
});

test('buildOverlay stages a copy, verifies the patch and leaves wa-js untouched', () => {
    withFixture({}, (fixture) => {
        const result = buildOverlay({
            root: fixture.root,
            id: fixture.id,
            waJsRoot: fixture.waJsRoot,
            requireSha: true,
        });
        assert.equal(result.ok, true, result.errors.join(', '));
        assert.equal(result.report.bundleBuilt, false);
        const staged = result.report.stagedFiles.find(
            (item) => item.path === 'src/target.ts',
        );
        assert.equal(staged.sha256, sha256Text('one\nTWO\nthree\n'));
        assert.equal(result.report.patch.sha256, sha256Text(PATCH_TEXT));
        assert.equal(result.report.waJs.gitHeadMatchesBaseSha, true);
        assert.equal(
            fs.readFileSync(
                path.join(fixture.waJsRoot, 'src', 'target.ts'),
                'utf8',
            ),
            BASE_SOURCE,
        );
    });
});

test('buildOverlay fails on version mismatch, missing root and patch mismatch', () => {
    withFixture({}, (fixture) => {
        const versionFile = path.join(fixture.waJsRoot, 'package.json');
        writeJson(versionFile, { version: '4.9.0' });
        const mismatch = buildOverlay({
            root: fixture.root,
            id: fixture.id,
            waJsRoot: fixture.waJsRoot,
        });
        assert.equal(mismatch.ok, false);
        assert.deepEqual(mismatch.errors, ['base_version_mismatch']);
        writeJson(versionFile, { version: '4.8.6' });

        assert.deepEqual(
            buildOverlay({
                root: fixture.root,
                id: fixture.id,
                waJsRoot: path.join(fixture.root, 'missing'),
            }).errors,
            ['wa_js_root_missing'],
        );
        assert.deepEqual(
            buildOverlay({
                root: fixture.root,
                id: '../escape',
                waJsRoot: fixture.waJsRoot,
            }).errors,
            ['missing_or_invalid_overlay_id'],
        );
    });

    withFixture({ waJsContent: 'already changed\n' }, (fixture) => {
        const result = buildOverlay({
            root: fixture.root,
            id: fixture.id,
            waJsRoot: fixture.waJsRoot,
            requireSha: true,
        });
        assert.equal(result.ok, false);
        assert.deepEqual(result.errors, ['patch_apply_failed']);
    });

    withFixture({}, (fixture) => {
        const file = path.join(fixture.overlayDir, 'overlay.json');
        const entry = JSON.parse(fs.readFileSync(file, 'utf8'));
        entry.waJsBaseSha = '0000000000';
        writeJson(file, entry);
        const forced = buildOverlay({
            root: fixture.root,
            id: fixture.id,
            waJsRoot: fixture.waJsRoot,
            requireSha: true,
        });
        assert.equal(forced.ok, false);
        assert.deepEqual(forced.errors, ['base_sha_mismatch']);

        const loose = buildOverlay({
            root: fixture.root,
            id: fixture.id,
            waJsRoot: fixture.waJsRoot,
        });
        assert.equal(loose.ok, true);
        assert.deepEqual(loose.warnings, ['base_sha_mismatch']);

        entry.waJsBaseSha = fixture.waJsHead;
        entry.status = 'retired';
        writeJson(file, entry);
        assert.deepEqual(
            buildOverlay({
                root: fixture.root,
                id: fixture.id,
                waJsRoot: fixture.waJsRoot,
            }).errors,
            ['overlay_retired'],
        );
    });
});

test('overlay-build CLI prints JSON and uses documented exit codes', () => {
    withFixture({}, (fixture) => {
        const script = path.join(__dirname, 'overlay-build.cjs');
        const ok = spawnSync(
            process.execPath,
            [
                script,
                '--root',
                fixture.root,
                '--id',
                fixture.id,
                '--wa-js',
                fixture.waJsRoot,
                '--require-sha',
            ],
            { encoding: 'utf8' },
        );
        assert.equal(ok.status, 0, ok.stderr);
        const report = JSON.parse(ok.stdout);
        assert.equal(report.tool, 'overlay-build');
        assert.equal(report.bundleBuilt, false);

        const bad = spawnSync(
            process.execPath,
            [script, '--root', fixture.root, '--id', 'missing'],
            { encoding: 'utf8' },
        );
        assert.equal(bad.status, 1);
        assert.match(bad.stderr, /overlay build failed/);
    });
});

test('planOverlayRetirement marks a needed overlay and a pin change', () => {
    withFixture({}, (fixture) => {
        const result = planOverlayRetirement({
            root: fixture.root,
            waJsRoot: fixture.waJsRoot,
        });
        assert.equal(result.ok, true, result.errors.join(', '));
        assert.equal(result.report.summary.needed, 1);
        assert.equal(result.report.actionable, false);
        assert.equal(result.report.results[0].outcome, 'needed');
        assert.equal(result.report.results[0].pinChanged, false);

        writeJson(path.join(fixture.waJsRoot, 'package.json'), {
            version: '4.9.0',
        });
        const bumped = planOverlayRetirement({
            root: fixture.root,
            waJsRoot: fixture.waJsRoot,
        });
        assert.equal(bumped.report.results[0].pinChanged, true);
        assert.equal(bumped.report.results[0].outcome, 'needed');
    });
});

test('planOverlayRetirement reports retire, refresh, manual-review and skipped', () => {
    withFixture({ waJsContent: 'one\nTWO\nthree\n' }, (fixture) => {
        const retire = planOverlayRetirement({
            root: fixture.root,
            waJsRoot: fixture.waJsRoot,
        });
        assert.equal(retire.ok, true);
        assert.deepEqual(retire.report.retireCandidates, [fixture.id]);
        assert.equal(retire.report.actionable, true);
        assert.equal(retire.report.results[0].outcome, 'retire');
    });

    withFixture({ waJsContent: 'upstream rewrote this\n' }, (fixture) => {
        const refresh = planOverlayRetirement({
            root: fixture.root,
            waJsRoot: fixture.waJsRoot,
        });
        assert.equal(refresh.report.results[0].outcome, 'refresh');
        assert.deepEqual(refresh.report.refreshCandidates, [fixture.id]);
        assert.equal(refresh.report.actionable, true);
    });

    withFixture({}, (fixture) => {
        setOverlayStatus(fixture, 'validated');
        const skipped = planOverlayRetirement({
            root: fixture.root,
            waJsRoot: fixture.waJsRoot,
        });
        assert.equal(skipped.ok, true);
        assert.equal(skipped.report.summary.active, 0);
        assert.equal(skipped.report.summary.skipped, 1);
        assert.equal(skipped.report.skipped[0].reason, 'status_validated');

        const file = path.join(fixture.overlayDir, 'overlay.json');
        const entry = JSON.parse(fs.readFileSync(file, 'utf8'));
        entry.status = 'active';
        entry.kind = 'engine-bump';
        delete entry.patch;
        writeJson(file, entry);
        const manual = planOverlayRetirement({
            root: fixture.root,
            waJsRoot: fixture.waJsRoot,
        });
        assert.equal(manual.report.results[0].outcome, 'manual-review');
        assert.equal(manual.report.results[0].reason, 'non-patch-overlay');

        assert.deepEqual(
            planOverlayRetirement({
                root: fixture.root,
                waJsRoot: path.join(fixture.root, 'missing'),
            }).errors,
            ['wa_js_root_missing'],
        );
    });
});

test('overlay-retire CLI exits 2 when action is needed and 0 otherwise', () => {
    withFixture({ waJsContent: 'one\nTWO\nthree\n' }, (fixture) => {
        const script = path.join(__dirname, 'overlay-retire.cjs');
        const actionable = spawnSync(
            process.execPath,
            [script, '--root', fixture.root, '--wa-js', fixture.waJsRoot],
            { encoding: 'utf8' },
        );
        assert.equal(actionable.status, 2, actionable.stderr);
        const report = JSON.parse(actionable.stdout);
        assert.equal(report.tool, 'overlay-retire');
        assert.equal(report.actionable, true);
    });

    withFixture({}, (fixture) => {
        const script = path.join(__dirname, 'overlay-retire.cjs');
        const clear = spawnSync(
            process.execPath,
            [
                script,
                '--root',
                fixture.root,
                '--wa-js',
                fixture.waJsRoot,
                '--compact',
            ],
            { encoding: 'utf8' },
        );
        assert.equal(clear.status, 0, clear.stderr);
        assert.equal(JSON.parse(clear.stdout).actionable, false);

        const invalid = spawnSync(
            process.execPath,
            [script, '--root', fixture.root],
            { encoding: 'utf8' },
        );
        assert.equal(invalid.status, 1);
        assert.match(invalid.stderr, /overlay retirement check failed/);
    });
});
