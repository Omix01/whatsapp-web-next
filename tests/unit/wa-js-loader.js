const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { expect } = require('chai');

const {
    WaJsLoader,
    ensure,
    satisfiesRange,
    compareVersions,
    parseVersion,
    extractBundleFromTarball,
    installBundle,
    verifyBundleFile,
    readManifest,
    acquireLock,
    DEFAULT_VENDOR_ROOT,
    MAX_BUNDLE_BYTES,
} = require('../../src/util/WaJsLoader');
const { WppBridgeError } = require('../../src/core/WppErrors');

const WA_VERSION = '2.3000.1017054665';
const WPP_VERSION = '4.4.3';

function sha256(buffer) {
    return crypto.createHash('sha256').update(buffer).digest('hex');
}

function sha512Integrity(buffer) {
    return `sha512-${crypto
        .createHash('sha512')
        .update(buffer)
        .digest('base64')}`;
}

function writeTar(entries) {
    const blocks = [];
    for (const [name, content] of entries) {
        const header = Buffer.alloc(512);
        header.write(name, 0, 100, 'utf8');
        header.write('0000644\0', 100, 8, 'ascii');
        header.write('0000000\0', 108, 8, 'ascii');
        header.write('0000000\0', 116, 8, 'ascii');
        header.write(
            `${content.length.toString(8).padStart(11, '0')}\0`,
            124,
            12,
            'ascii',
        );
        header.write('0', 156, 1, 'ascii');
        blocks.push(header);
        const padded = Buffer.alloc(Math.ceil(content.length / 512) * 512);
        content.copy(padded);
        blocks.push(padded);
    }
    blocks.push(Buffer.alloc(1024));
    return Buffer.concat(blocks);
}

function createLoaderPage(options = {}) {
    let waVersion = 'waVersion' in options ? options.waVersion : WA_VERSION;
    const wppVersion = options.wppVersion ?? WPP_VERSION;
    const ready = options.ready ?? true;
    const hasSend = options.hasSend ?? true;
    const state = { injected: [], probes: 0, reloads: 0 };

    const page = {
        async evaluate(fn, ...args) {
            const source = Function.prototype.toString.call(fn);
            if (source.includes('window.Debug?.VERSION')) {
                return waVersion;
            }
            if (source.includes('const root = window.WPP')) {
                state.probes += 1;
                return {
                    present: ready,
                    ready,
                    version: wppVersion,
                    hasSend,
                    expected: args[0],
                };
            }
            if (source.includes('bundleSource')) {
                state.injected.push(args[0]);
                return null;
            }
            return null;
        },
        async reload() {
            state.reloads += 1;
        },
    };

    return {
        page,
        state,
        setWaVersion(value) {
            waVersion = value;
        },
    };
}

function createCore() {
    const state = {
        injected: false,
        wppVersion: null,
        waVersion: null,
    };
    return {
        state,
        setInjected(value) {
            state.injected = Boolean(value);
        },
        setVersions(versions = {}) {
            if (Object.prototype.hasOwnProperty.call(versions, 'wppVersion')) {
                state.wppVersion = versions.wppVersion ?? null;
            }
            if (Object.prototype.hasOwnProperty.call(versions, 'waVersion')) {
                state.waVersion = versions.waVersion ?? null;
            }
        },
        snapshot() {
            return { ...state };
        },
    };
}

function createClient(page, wpp = { enabled: true }) {
    return {
        options: { wpp },
        pupPage: page,
        _core: createCore(),
    };
}

describe('WaJsLoader', function () {
    let tmpDirs = [];

    function makeTmpDir(prefix = 'wwnext-wa-loader-') {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
        tmpDirs.push(dir);
        return dir;
    }

    afterEach(function () {
        for (const dir of tmpDirs) {
            try {
                fs.rmSync(dir, { recursive: true, force: true });
            } catch (ignoredError) {
                // Best-effort test cleanup.
            }
        }
        tmpDirs = [];
    });

    describe('version helpers', function () {
        it('parses and compares WhatsApp Web style versions', function () {
            expect(parseVersion('v2.3000.1017054665')).to.deep.equal({
                numbers: [2, 3000, 1017054665],
                prerelease: [],
            });
            expect(parseVersion('2.2326.10-beta')).to.deep.equal({
                numbers: [2, 2326, 10],
                prerelease: ['beta'],
            });
            expect(parseVersion('not-a-version')).to.equal(null);

            expect(compareVersions('4.4.3', '4.8.6')).to.equal(-1);
            expect(compareVersions('4.8.6', '4.4.3')).to.equal(1);
            expect(compareVersions('4.4.3', '4.4.3')).to.equal(0);
            expect(compareVersions('2.3000.1', '2.2326.10-beta')).to.equal(1);
        });

        it('evaluates the pinned engine range against the WA Web pin', function () {
            expect(satisfiesRange(WA_VERSION, '>=2.2326.10-beta')).to.equal(
                true,
            );
            expect(
                satisfiesRange('2.2326.10-beta', '>=2.2326.10-beta'),
            ).to.equal(true);
            expect(satisfiesRange('2.2000.0', '>=2.2326.10-beta')).to.equal(
                false,
            );
            expect(satisfiesRange(WA_VERSION, '')).to.equal(false);
            expect(satisfiesRange('garbage', '>=2.0.0')).to.equal(false);
        });
    });

    describe('ensure() gating', function () {
        it('returns disabled when options.wpp.enabled is not true', async function () {
            const result = await WaJsLoader.ensure({ options: {} });
            expect(result).to.deep.equal({
                available: false,
                version: null,
                waVersion: null,
                reason: 'disabled',
            });

            const explicitlyDisabled = await ensure(
                {
                    options: { wpp: { enabled: false } },
                    pupPage: {},
                },
                { enabled: false },
            );
            expect(explicitlyDisabled.reason).to.equal('disabled');
        });

        it('returns no-page when enabled without a Puppeteer page', async function () {
            const result = await ensure({
                options: { wpp: { enabled: true } },
            });
            expect(result).to.deep.equal({
                available: false,
                version: null,
                waVersion: null,
                reason: 'no-page',
            });
        });

        it('returns wa-version-unavailable when window.Debug.VERSION is missing', async function () {
            const { page } = createLoaderPage({ waVersion: null });
            const client = createClient(page);
            const result = await ensure(client, {
                cacheDir: makeTmpDir(),
                offline: true,
            });

            expect(result.reason).to.equal('wa-version-unavailable');
            expect(result.available).to.equal(false);
        });

        it('returns version-mismatch for a WA Web build outside the engine range', async function () {
            const { page, state } = createLoaderPage({
                waVersion: '2.2000.1',
            });
            const client = createClient(page);
            const result = await ensure(client, {
                cacheDir: makeTmpDir(),
                offline: true,
            });

            expect(result.available).to.equal(false);
            expect(result.reason).to.equal('version-mismatch');
            expect(result.waVersion).to.equal('2.2000.1');
            expect(state.injected).to.have.length(0);
            expect(client._core.state.injected).to.equal(false);
            expect(client._core.state.wppVersion).to.equal(null);
            expect(client._core.state.waVersion).to.equal('2.2000.1');
        });

        it('returns manifest-invalid when the vendor manifest cannot be read', async function () {
            const { page } = createLoaderPage();
            const client = createClient(page);
            const emptyVendor = makeTmpDir('wwnext-vendor-');
            const result = await ensure(client, {
                cacheDir: makeTmpDir(),
                vendorRoot: emptyVendor,
                offline: true,
            });

            expect(result.available).to.equal(false);
            expect(result.reason).to.equal('manifest-invalid');
        });
    });

    describe('ensure() bundle selection', function () {
        it('injects the verified vendored bundle and records active state', async function () {
            const { page, state } = createLoaderPage();
            const client = createClient(page);
            const cacheDir = makeTmpDir();
            const vendorManifest = JSON.parse(
                fs.readFileSync(
                    path.join(DEFAULT_VENDOR_ROOT, 'MANIFEST.json'),
                    'utf8',
                ),
            );
            const meta = vendorManifest.versions[WPP_VERSION];

            const result = await ensure(client, {
                cacheDir,
                offline: true,
                timeoutMs: 200,
            });

            expect(result).to.deep.equal({
                available: true,
                version: WPP_VERSION,
                waVersion: WA_VERSION,
                source: 'vendor',
            });
            expect(state.injected).to.have.length(1);
            expect(state.injected[0]).to.include(
                '//# sourceURL=wppconnect-wa-4.4.3.js',
            );
            expect(state.probes).to.be.at.least(1);
            expect(client._core.state).to.deep.equal({
                injected: true,
                wppVersion: WPP_VERSION,
                waVersion: WA_VERSION,
            });

            const active = JSON.parse(
                fs.readFileSync(path.join(cacheDir, 'active.json'), 'utf8'),
            );
            expect(active.version).to.equal(WPP_VERSION);
            expect(active.lastGood).to.equal(WPP_VERSION);
            expect(active.sha256).to.equal(meta.sha256);
            expect(active.waWeb).to.equal(WA_VERSION);
        });

        it('prefers a verified cached bundle over the vendor copy', async function () {
            const { page } = createLoaderPage();
            const client = createClient(page);
            const cacheDir = makeTmpDir();
            const targetDir = path.join(cacheDir, WPP_VERSION);
            fs.mkdirSync(targetDir, { recursive: true });
            fs.copyFileSync(
                path.join(DEFAULT_VENDOR_ROOT, WPP_VERSION, 'wppconnect-wa.js'),
                path.join(targetDir, 'wppconnect-wa.js'),
            );

            const result = await ensure(client, {
                cacheDir,
                offline: true,
                timeoutMs: 200,
            });

            expect(result.available).to.equal(true);
            expect(result.source).to.equal('cache');
        });

        it('falls back to vendor when the cached bundle checksum fails', async function () {
            const { page } = createLoaderPage();
            const client = createClient(page);
            const cacheDir = makeTmpDir();
            const targetDir = path.join(cacheDir, WPP_VERSION);
            fs.mkdirSync(targetDir, { recursive: true });
            fs.writeFileSync(
                path.join(targetDir, 'wppconnect-wa.js'),
                'corrupted cache entry',
            );

            const result = await ensure(client, {
                cacheDir,
                offline: true,
                timeoutMs: 200,
            });

            expect(result.available).to.equal(true);
            expect(result.source).to.equal('vendor');
        });

        it('reports wpp_not_ready and clears injected state when the engine never becomes ready', async function () {
            const { page } = createLoaderPage({ ready: false });
            const client = createClient(page);
            const cacheDir = makeTmpDir();

            const result = await ensure(client, {
                cacheDir,
                offline: true,
                timeoutMs: 5,
                allowReload: false,
            });

            expect(result.available).to.equal(false);
            expect(result.reason).to.equal('wpp_not_ready');
            expect(result.waVersion).to.equal(WA_VERSION);
            expect(client._core.state.injected).to.equal(false);
            expect(client._core.state.wppVersion).to.equal(null);
            expect(fs.existsSync(path.join(cacheDir, WPP_VERSION))).to.equal(
                false,
            );
        });
    });

    describe('manifest validation', function () {
        it('filters out versions whose tarball is not an https registry URL', function () {
            const vendorRoot = makeTmpDir('wwnext-vendor-');
            fs.writeFileSync(
                path.join(vendorRoot, 'MANIFEST.json'),
                JSON.stringify({
                    defaultVersion: WPP_VERSION,
                    versions: {
                        [WPP_VERSION]: {
                            waWeb: '>=2.0.0',
                            sha256: 'a'.repeat(64),
                            integrity: `sha512-${'a'.repeat(88)}==`,
                            tarball: 'http://registry.npmjs.org/evil.tgz',
                        },
                    },
                }),
            );

            const manifest = readManifest(vendorRoot);
            expect(manifest.defaultVersion).to.equal(null);
            expect(manifest.versions).to.deep.equal({});
        });
    });

    describe('tarball extraction and installation', function () {
        it('extracts only the bundle after verifying SHA-512 and SHA-256', function () {
            const bundle = Buffer.from('window.WPP = { version: "4.4.3" };');
            const extra = Buffer.from('ignored');
            const tar = writeTar([
                ['package/package.json', Buffer.from('{}')],
                ['package/dist/wppconnect-wa.js', bundle],
                ['package/dist/other.js', extra],
            ]);
            const tgz = zlib.gzipSync(tar);
            const meta = {
                integrity: sha512Integrity(tgz),
                sha256: sha256(bundle),
                size: bundle.length,
            };

            const extracted = extractBundleFromTarball(tgz, meta);
            expect(extracted.equals(bundle)).to.equal(true);
        });

        it('rejects a tarball with a bad integrity hash', function () {
            const tgz = zlib.gzipSync(Buffer.from('not a tar'));
            const meta = {
                integrity: `sha512-${Buffer.alloc(64).toString('base64')}`,
                sha256: 'a'.repeat(64),
                size: 1,
            };

            expect(() => extractBundleFromTarball(tgz, meta)).to.throw(
                WppBridgeError,
                /integrity mismatch/,
            );
        });

        it('rejects a tarball containing unsafe traversal entries', function () {
            const bundle = Buffer.from('x');
            const tar = writeTar([
                ['../evil.js', Buffer.from('evil')],
                ['package/dist/wppconnect-wa.js', bundle],
            ]);
            const tgz = zlib.gzipSync(tar);
            const meta = {
                integrity: sha512Integrity(tgz),
                sha256: sha256(bundle),
                size: bundle.length,
            };

            expect(() => extractBundleFromTarball(tgz, meta)).to.throw(
                /unsafe tar path/,
            );
        });

        it('writes a verified bundle atomically and cleans up on a checksum mismatch', function () {
            const cacheDir = makeTmpDir();
            const bundle = Buffer.from('verified bundle');
            const meta = { sha256: sha256(bundle), size: bundle.length };

            const dest = installBundle(cacheDir, WPP_VERSION, bundle, meta);
            expect(dest).to.equal(
                path.join(cacheDir, WPP_VERSION, 'wppconnect-wa.js'),
            );
            expect(fs.readFileSync(dest).equals(bundle)).to.equal(true);
            expect(verifyBundleFile(dest, meta).equals(bundle)).to.equal(true);
            expect(
                verifyBundleFile(dest, { ...meta, sha256: '0'.repeat(64) }),
            ).to.equal(null);

            const badBundle = Buffer.from('tampered');
            expect(() =>
                installBundle(cacheDir, '4.8.6', badBundle, meta),
            ).to.throw(WppBridgeError, /failed verification/);
            expect(fs.existsSync(path.join(cacheDir, '4.8.6'))).to.equal(false);
            expect(verifyBundleFile(dest + '-missing', meta)).to.equal(null);
            expect(MAX_BUNDLE_BYTES).to.equal(8 * 1024 * 1024);
        });
    });

    describe('cache lock', function () {
        it('refuses a lock held by a live process and can be reacquired after release', function () {
            const cacheDir = makeTmpDir();
            const release = acquireLock(cacheDir);
            expect(typeof release).to.equal('function');
            expect(fs.existsSync(path.join(cacheDir, '.lock'))).to.equal(true);

            expect(() => acquireLock(cacheDir)).to.throw(
                WppBridgeError,
                /locked by another process/,
            );

            release();
            expect(fs.existsSync(path.join(cacheDir, '.lock'))).to.equal(false);

            const releaseAgain = acquireLock(cacheDir);
            releaseAgain();
            expect(fs.existsSync(path.join(cacheDir, '.lock'))).to.equal(false);
        });
    });
});
