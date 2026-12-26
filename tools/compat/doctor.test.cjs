'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const { buildDoctorReport } = require('./lib/doctor.cjs');

function writeFile(root, rel, content) {
    const file = path.join(root, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content, 'utf8');
}

function writeJson(root, rel, value) {
    writeFile(root, rel, JSON.stringify(value, null, 2) + '\n');
}

function createRepo() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'compat-doctor-'));
    writeJson(root, 'package.json', {
        name: 'fixture-pkg',
        version: '9.8.7',
        dependencies: { '@wppconnect/wa-js': '4.4.3' },
    });
    writeFile(
        root,
        'src/util/Constants.js',
        "exports.DefaultOptions = { webVersion: '2.3000.1017054665' };\n",
    );
    fs.mkdirSync(path.join(root, 'compat', 'overlays'), { recursive: true });
    return root;
}

test('builds a sanitized snapshot with no report or installed engine', () => {
    const root = createRepo();
    try {
        const report = buildDoctorReport({ root });
        assert.equal(report.schemaVersion, 1);
        assert.deepEqual(report.package, {
            name: 'fixture-pkg',
            version: '9.8.7',
        });
        assert.equal(report.node, process.version);
        assert.equal(report.whatsappWebPin, '2.3000.1017054665');
        assert.deepEqual(report.engine, {
            name: '@wppconnect/wa-js',
            declared: '4.4.3',
            installed: null,
            vendored: null,
            supportedWhatsappWeb: null,
        });
        assert.deepEqual(report.overlays, {
            registryValid: true,
            total: 0,
            active: [],
        });
        assert.equal(report.audit, null);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('reports the vendored wa-js bundle from the sanitized manifest', () => {
    const root = createRepo();
    try {
        writeJson(root, 'vendor/wppconnect-wa/MANIFEST.json', {
            defaultVersion: '4.4.3',
            versions: {
                '4.4.3': {
                    waWeb: '>=2.2326.10-beta',
                    extra: 'do-not-leak',
                },
            },
        });
        writeFile(
            root,
            'vendor/wppconnect-wa/4.4.3/wppconnect-wa.js',
            '// fixture bundle\n',
        );
        const report = buildDoctorReport({ root });
        assert.deepEqual(report.engine, {
            name: '@wppconnect/wa-js',
            declared: '4.4.3',
            installed: null,
            vendored: '4.4.3',
            supportedWhatsappWeb: '>=2.2326.10-beta',
        });
        assert.ok(!JSON.stringify(report).includes('do-not-leak'));
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('drops unsafe or incomplete vendored engine metadata', () => {
    const root = createRepo();
    try {
        writeJson(root, 'vendor/wppconnect-wa/MANIFEST.json', {
            defaultVersion: '../outside',
            versions: {
                '../outside': { waWeb: '>=2.2326.10-beta' },
            },
        });
        let report = buildDoctorReport({ root });
        assert.equal(report.engine.vendored, null);
        assert.equal(report.engine.supportedWhatsappWeb, null);

        writeJson(root, 'vendor/wppconnect-wa/MANIFEST.json', {
            defaultVersion: '4.4.3',
            versions: {
                '4.4.3': { waWeb: '>=2.0\n1234567890@c.us' },
            },
        });
        report = buildDoctorReport({ root });
        assert.equal(report.engine.vendored, null);
        assert.equal(report.engine.supportedWhatsappWeb, null);

        writeFile(
            root,
            'vendor/wppconnect-wa/4.4.3/wppconnect-wa.js',
            '// fixture bundle\n',
        );
        report = buildDoctorReport({ root });
        assert.equal(report.engine.vendored, '4.4.3');
        assert.equal(report.engine.supportedWhatsappWeb, null);
        assert.ok(!JSON.stringify(report).includes('1234567890@c.us'));
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('reads installed wa-js metadata and never leaks report extras', () => {
    const root = createRepo();
    try {
        writeJson(root, 'node_modules/@wppconnect/wa-js/package.json', {
            version: '4.4.3',
            engines: { 'whatsapp-web': '>= 2.2326.10-beta' },
        });
        writeJson(root, 'tools/compat/reports/latest-report.json', {
            fingerprint: 'abcdef123456',
            exitCode: 2,
            versions: {
                wa: '2.3000.1038792969-alpha',
                wpp: '4.4.3',
            },
            blocking: [
                {
                    binding: 'functions.secret',
                    detail: '1234567890@c.us secret-token',
                },
            ],
            phone: '1234567890@c.us',
            note: 'do-not-leak',
        });
        const report = buildDoctorReport({ root });
        assert.equal(report.engine.installed, '4.4.3');
        assert.equal(report.engine.supportedWhatsappWeb, '>= 2.2326.10-beta');
        assert.deepEqual(report.audit, {
            fingerprint: 'abcdef123456',
            exitCode: 2,
            waVersion: '2.3000.1038792969-alpha',
            wppVersion: '4.4.3',
        });
        const text = JSON.stringify(report);
        assert.ok(!text.includes('1234567890@c.us'));
        assert.ok(!text.includes('secret-token'));
        assert.ok(!text.includes('do-not-leak'));
        assert.ok(!text.includes('functions.secret'));
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('drops malformed or unsafe report fields instead of echoing them', () => {
    const root = createRepo();
    try {
        writeJson(root, 'tools/compat/reports/latest-report.json', {
            fingerprint: 'NOT-HEX',
            exitCode: 99,
            versions: {
                wa: '2.3000.1\n1234567890@c.us',
                wpp: 'x'.repeat(200),
            },
            phone: '1234567890@c.us',
        });
        const report = buildDoctorReport({ root });
        assert.equal(report.audit, null);
        assert.ok(!JSON.stringify(report).includes('1234567890@c.us'));
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('summarizes active overlays by id only', () => {
    const root = createRepo();
    try {
        const id = '2026-12-26-fixture';
        writeJson(root, `compat/overlays/${id}/overlay.json`, {
            id,
            kind: 'patch-overlay',
            status: 'active',
            waJsBase: '4.8.6',
            waJsBaseSha: 'e870296ad9',
            whatsappWebVersions: ['2.3000.1'],
            upstreamRef: 'https://github.com/wppconnect-team/wa-js/pull/3886',
            recordedIn: `compat/overlays/${id}/plan.json`,
            patch: `compat/overlays/${id}/overlay.patch`,
            fingerprint: 'abcdef123456',
            addedAt: '2026-12-26',
            retireWhen: 'upstream release contains the fix',
            tests: ['tests/overlay-fixture.test.cjs'],
        });
        writeFile(root, `compat/overlays/${id}/plan.json`, '{}\n');
        writeFile(root, `compat/overlays/${id}/overlay.patch`, 'fixture\n');
        writeFile(root, 'tests/overlay-fixture.test.cjs', '// fixture\n');
        const report = buildDoctorReport({ root });
        assert.deepEqual(report.overlays, {
            registryValid: true,
            total: 1,
            active: [id],
        });
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('CLI prints parseable JSON and rejects unknown flags', () => {
    const root = createRepo();
    try {
        const script = path.join(__dirname, 'doctor.cjs');
        const pretty = spawnSync(process.execPath, [script, '--root', root], {
            encoding: 'utf8',
        });
        assert.equal(pretty.status, 0, pretty.stderr);
        assert.equal(JSON.parse(pretty.stdout).package.version, '9.8.7');

        const compact = spawnSync(
            process.execPath,
            [script, '--root', root, '--compact'],
            { encoding: 'utf8' },
        );
        assert.equal(compact.status, 0, compact.stderr);
        assert.equal(compact.stdout.trim().split('\n').length, 1);
        assert.equal(JSON.parse(compact.stdout).schemaVersion, 1);

        const bad = spawnSync(process.execPath, [script, '--nope'], {
            encoding: 'utf8',
        });
        assert.equal(bad.status, 1);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
