'use strict';

/**
 * Optional wa-js engine loader.
 *
 * The loader verifies a pinned @wppconnect/wa-js bundle (vendored fallback,
 * verified cache, or verified npm tarball install), injects it into the
 * WhatsApp Web page, waits for `WPP.isReady`, and records the active version.
 * Every failure is contained: callers continue with wwebjs only.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const {
    WppVersionMismatchError,
    WppBridgeError,
} = require('../core/WppErrors');

const MAX_BUNDLE_BYTES = 8 * 1024 * 1024;
const MAX_TARBALL_BYTES = 16 * 1024 * 1024;
const LOCK_STALE_MS = 10 * 60 * 1000;
const LOCK_RETRIES = 3;
const ALLOWED_TARBALL_HOST = 'registry.npmjs.org';
const DEFAULT_TIMEOUT_MS = 15000;
const DEFAULT_VENDOR_ROOT = path.resolve(
    __dirname,
    '..',
    '..',
    'vendor',
    'wppconnect-wa',
);

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseVersion(raw) {
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim().replace(/^v/i, '');
    const match = /^(\d+(?:\.\d+)*)(?:-([0-9A-Za-z.-]+))?$/.exec(trimmed);
    if (!match) return null;
    const numbers = match[1].split('.').map((part) => Number(part));
    if (numbers.some((part) => !Number.isSafeInteger(part))) return null;
    return {
        numbers,
        prerelease: match[2] ? match[2].split('.') : [],
    };
}

function compareVersions(left, right) {
    const a = parseVersion(left);
    const b = parseVersion(right);
    if (!a || !b) {
        throw new WppVersionMismatchError('Invalid WhatsApp Web version.', {
            detectedVersion:
                typeof left === 'string' ? left.slice(0, 64) : null,
            supportedRange:
                typeof right === 'string' ? right.slice(0, 64) : null,
        });
    }
    const length = Math.max(a.numbers.length, b.numbers.length);
    for (let i = 0; i < length; i++) {
        const av = a.numbers[i] ?? 0;
        const bv = b.numbers[i] ?? 0;
        if (av !== bv) return av < bv ? -1 : 1;
    }
    if (a.prerelease.length === 0 && b.prerelease.length === 0) return 0;
    if (a.prerelease.length === 0) return 1;
    if (b.prerelease.length === 0) return -1;
    const preLength = Math.max(a.prerelease.length, b.prerelease.length);
    for (let i = 0; i < preLength; i++) {
        const av = a.prerelease[i];
        const bv = b.prerelease[i];
        if (av === undefined) return -1;
        if (bv === undefined) return 1;
        const aNum = /^\d+$/.test(av);
        const bNum = /^\d+$/.test(bv);
        if (aNum && bNum) {
            const diff = Number(av) - Number(bv);
            if (diff !== 0) return diff < 0 ? -1 : 1;
        } else if (aNum) {
            return -1;
        } else if (bNum) {
            return 1;
        } else if (av !== bv) {
            return av < bv ? -1 : 1;
        }
    }
    return 0;
}

/**
 * Evaluate a simple semver range (`>=`, `>`, `<=`, `<`, `=`, or bare version,
 * space-separated comparators = AND). Supports the pinned engine ranges only.
 *
 * @param {string} version
 * @param {string} range
 * @returns {boolean}
 */
function satisfiesRange(version, range) {
    if (
        typeof version !== 'string' ||
        typeof range !== 'string' ||
        range.trim() === '' ||
        !parseVersion(version)
    ) {
        return false;
    }
    const comparators = range.trim().split(/\s+/);
    for (const comparator of comparators) {
        const match = /^(>=|<=|>|<|=)?(.+)$/.exec(comparator);
        if (!match) return false;
        const operator = match[1] || '=';
        const target = match[2];
        if (!parseVersion(target)) return false;
        const relation = compareVersions(version, target);
        if (operator === '>=' && relation < 0) return false;
        if (operator === '>' && relation <= 0) return false;
        if (operator === '<=' && relation > 0) return false;
        if (operator === '<' && relation >= 0) return false;
        if (operator === '=' && relation !== 0) return false;
    }
    return true;
}

function sha256(buffer) {
    return crypto.createHash('sha256').update(buffer).digest('hex');
}

function integrityFor(buffer, algorithm = 'sha512') {
    return `${algorithm}-${crypto.createHash(algorithm).update(buffer).digest('base64')}`;
}

function readManifest(vendorRoot) {
    const file = path.join(vendorRoot, 'MANIFEST.json');
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!raw || typeof raw !== 'object' || !raw.versions) {
        throw new WppBridgeError('Invalid wa-js vendor manifest.', {
            code: 'WPP_MANIFEST_INVALID',
        });
    }
    const versions = {};
    for (const [version, meta] of Object.entries(raw.versions)) {
        if (
            !meta ||
            typeof meta.sha256 !== 'string' ||
            !/^[0-9a-f]{64}$/.test(meta.sha256) ||
            typeof meta.waWeb !== 'string' ||
            typeof meta.integrity !== 'string' ||
            !meta.integrity.startsWith('sha512-') ||
            typeof meta.tarball !== 'string'
        ) {
            continue;
        }
        let url;
        try {
            url = new URL(meta.tarball);
        } catch (ignoredError) {
            continue;
        }
        if (
            url.protocol !== 'https:' ||
            url.hostname !== ALLOWED_TARBALL_HOST
        ) {
            continue;
        }
        versions[version] = {
            version,
            waWeb: meta.waWeb,
            sha256: meta.sha256,
            integrity: meta.integrity,
            size: Number.isSafeInteger(meta.size) ? meta.size : null,
            tarball: url.toString(),
        };
    }
    return {
        defaultVersion:
            typeof raw.defaultVersion === 'string' &&
            versions[raw.defaultVersion]
                ? raw.defaultVersion
                : null,
        versions,
    };
}

function readActive(cacheDir) {
    try {
        const raw = JSON.parse(
            fs.readFileSync(path.join(cacheDir, 'active.json'), 'utf8'),
        );
        if (!raw || typeof raw !== 'object') return null;
        return raw;
    } catch (ignoredError) {
        return null;
    }
}

function atomicWriteFileSync(dest, data) {
    const dir = path.dirname(dest);
    fs.mkdirSync(dir, { recursive: true });
    const tmp = path.join(
        dir,
        `.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`,
    );
    try {
        fs.writeFileSync(tmp, data, { mode: 0o600 });
        try {
            const fd = fs.openSync(tmp, 'r+');
            try {
                fs.fsyncSync(fd);
            } finally {
                fs.closeSync(fd);
            }
        } catch (ignoredError) {
            // fsync is best-effort (some filesystems reject it).
        }
        let lastError = null;
        for (let attempt = 0; attempt < 8; attempt++) {
            try {
                fs.renameSync(tmp, dest);
                lastError = null;
                break;
            } catch (error) {
                lastError = error;
                if (
                    attempt === 7 ||
                    !['EPERM', 'EBUSY', 'EACCES'].includes(error.code)
                ) {
                    break;
                }
                Atomics.wait(
                    new Int32Array(new SharedArrayBuffer(4)),
                    0,
                    0,
                    10,
                );
            }
        }
        if (lastError) throw lastError;
    } finally {
        try {
            if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
        } catch (ignoredError) {
            // Best-effort temp cleanup.
        }
    }
}

function processAlive(pid) {
    if (!Number.isInteger(pid) || pid <= 0) return false;
    try {
        process.kill(pid, 0);
        return true;
    } catch (error) {
        return error.code === 'EPERM';
    }
}

function acquireLock(cacheDir) {
    fs.mkdirSync(cacheDir, { recursive: true });
    const lockPath = path.join(cacheDir, '.lock');
    for (let attempt = 0; attempt <= LOCK_RETRIES; attempt++) {
        try {
            const fd = fs.openSync(lockPath, 'wx', 0o600);
            fs.writeFileSync(
                fd,
                JSON.stringify({ pid: process.pid, startedAt: Date.now() }),
            );
            return () => {
                try {
                    fs.closeSync(fd);
                } catch (ignoredError) {
                    // Already closed.
                }
                try {
                    fs.unlinkSync(lockPath);
                } catch (ignoredError) {
                    // Already removed.
                }
            };
        } catch (error) {
            if (error.code !== 'EEXIST') throw error;
            let lockInfo;
            try {
                lockInfo = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
            } catch (ignoredError) {
                lockInfo = null;
            }
            const age =
                lockInfo && Number.isFinite(lockInfo.startedAt)
                    ? Date.now() - lockInfo.startedAt
                    : Infinity;
            const alive = lockInfo ? processAlive(lockInfo.pid) : false;
            if (lockInfo && alive && age >= 0 && age < LOCK_STALE_MS) {
                throw new WppBridgeError(
                    'wa-js cache is locked by another process.',
                    { code: 'WPP_CACHE_LOCKED' },
                );
            }
            try {
                fs.unlinkSync(lockPath);
            } catch (ignoredError) {
                // Another process may have removed it first.
            }
            if (attempt === LOCK_RETRIES) {
                throw new WppBridgeError(
                    'Could not acquire wa-js cache lock.',
                    {
                        code: 'WPP_CACHE_LOCKED',
                    },
                );
            }
        }
    }
    throw new WppBridgeError('Could not acquire wa-js cache lock.', {
        code: 'WPP_CACHE_LOCKED',
    });
}

function parseTarFiles(tar, wanted) {
    const files = new Map();
    let offset = 0;
    let paxPath = null;
    const readString = (buffer, start, length) => {
        const slice = buffer.subarray(start, start + length);
        const end = slice.indexOf(0);
        return slice
            .subarray(0, end === -1 ? slice.length : end)
            .toString('utf8');
    };
    const parseSize = (buffer, start, length) => {
        const raw = readString(buffer, start, length).trim();
        if (raw === '') return 0;
        if (!/^[0-7]+$/.test(raw)) throw new Error('invalid tar size');
        return parseInt(raw, 8);
    };
    while (offset + 512 <= tar.length) {
        const header = tar.subarray(offset, offset + 512);
        if (header.every((byte) => byte === 0)) break;
        const name = readString(header, 0, 100);
        const prefix = readString(header, 345, 155);
        const type = String.fromCharCode(header[156] || 48);
        const size = parseSize(header, 124, 12);
        const contentStart = offset + 512;
        const contentEnd = contentStart + size;
        if (contentEnd > tar.length) throw new Error('truncated tar entry');
        if (type === 'x' || type === 'g') {
            if (type === 'x') {
                const pax = tar
                    .subarray(contentStart, contentEnd)
                    .toString('utf8');
                const match = /(?:^|\n)\d+ path=([^\n]+)/.exec(pax);
                paxPath = match ? match[1] : null;
            }
            offset = contentStart + Math.ceil(size / 512) * 512;
            continue;
        }
        const fullName = paxPath || (prefix ? `${prefix}/${name}` : name);
        paxPath = null;
        if (
            fullName.startsWith('/') ||
            fullName.includes('\\') ||
            fullName.split('/').some((part) => part === '..')
        ) {
            throw new Error('unsafe tar path');
        }
        if (type === '1' || type === '2' || type === 'L') {
            throw new Error('special tar entries are not allowed');
        }
        if (wanted.has(fullName) && (type === '0' || type === '\0')) {
            if (size > MAX_BUNDLE_BYTES) throw new Error('tar entry too large');
            files.set(fullName, tar.subarray(contentStart, contentEnd));
        }
        offset = contentStart + Math.ceil(size / 512) * 512;
    }
    return files;
}

/**
 * Verify and extract the pinned browser bundle from a downloaded tarball.
 *
 * @param {Buffer} tgz
 * @param {object} meta - Manifest entry.
 * @returns {Buffer}
 */
function extractBundleFromTarball(tgz, meta) {
    if (!Buffer.isBuffer(tgz) || tgz.length > MAX_TARBALL_BYTES) {
        throw new WppBridgeError('wa-js tarball exceeds the size limit.', {
            code: 'WPP_TARBALL_INVALID',
        });
    }
    if (integrityFor(tgz, 'sha512') !== meta.integrity) {
        throw new WppBridgeError('wa-js tarball integrity mismatch.', {
            code: 'WPP_TARBALL_INTEGRITY',
        });
    }
    const files = parseTarFiles(
        zlib.gunzipSync(tgz, { maxOutputLength: 32 * 1024 * 1024 }),
        new Set(['package/dist/wppconnect-wa.js']),
    );
    const bundle = files.get('package/dist/wppconnect-wa.js');
    if (!bundle) {
        throw new WppBridgeError('wa-js bundle missing from tarball.', {
            code: 'WPP_TARBALL_INVALID',
        });
    }
    if (bundle.length > MAX_BUNDLE_BYTES || sha256(bundle) !== meta.sha256) {
        throw new WppBridgeError('wa-js bundle checksum mismatch.', {
            code: 'WPP_BUNDLE_CHECKSUM',
        });
    }
    return bundle;
}

async function fetchTarball(meta, timeoutMs) {
    const timeout =
        Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 20000;
    const response = await fetch(meta.tarball, {
        redirect: 'error',
        signal: AbortSignal.timeout(timeout),
    });
    if (!response.ok) {
        throw new WppBridgeError(
            `wa-js download failed (HTTP ${response.status}).`,
            { code: 'WPP_DOWNLOAD_FAILED' },
        );
    }
    const declared = Number(response.headers.get('content-length') || 0);
    if (declared > MAX_TARBALL_BYTES) {
        throw new WppBridgeError('wa-js tarball exceeds the size limit.', {
            code: 'WPP_TARBALL_INVALID',
        });
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > MAX_TARBALL_BYTES) {
        throw new WppBridgeError('wa-js tarball exceeds the size limit.', {
            code: 'WPP_TARBALL_INVALID',
        });
    }
    return buffer;
}

function writeActive(cacheDir, active) {
    atomicWriteFileSync(
        path.join(cacheDir, 'active.json'),
        `${JSON.stringify(active, null, 2)}\n`,
    );
}

function verifyBundleFile(file, meta) {
    try {
        const stat = fs.statSync(file);
        if (!stat.isFile() || stat.size > MAX_BUNDLE_BYTES) return null;
        const data = fs.readFileSync(file);
        if (meta.size && data.length !== meta.size) return null;
        if (sha256(data) !== meta.sha256) return null;
        return data;
    } catch (ignoredError) {
        return null;
    }
}

function installBundle(cacheDir, version, bundle, meta) {
    const releaseLock = acquireLock(cacheDir);
    try {
        const versionDir = path.join(cacheDir, version);
        const dest = path.join(versionDir, 'wppconnect-wa.js');
        fs.mkdirSync(versionDir, { recursive: true });
        atomicWriteFileSync(dest, bundle);
        const written = fs.readFileSync(dest);
        if (
            written.length > MAX_BUNDLE_BYTES ||
            sha256(written) !== meta.sha256
        ) {
            try {
                fs.rmSync(versionDir, { recursive: true, force: true });
            } catch (ignoredError) {
                // Best-effort cleanup.
            }
            throw new WppBridgeError(
                'Installed wa-js bundle failed verification.',
                { code: 'WPP_BUNDLE_CHECKSUM' },
            );
        }
        return dest;
    } finally {
        releaseLock();
    }
}

function safeReason(error) {
    if (
        error &&
        typeof error.code === 'string' &&
        /^WPP_[A-Z0-9_]+$/.test(error.code)
    ) {
        return error.code.toLowerCase();
    }
    return 'loader-error';
}

function updateCore(client, patch) {
    const core = client && client._core;
    if (!core || typeof core !== 'object') return;
    if (
        typeof patch.injected === 'boolean' &&
        typeof core.setInjected === 'function'
    ) {
        core.setInjected(patch.injected);
    }
    if (patch.versions && typeof core.setVersions === 'function') {
        core.setVersions(patch.versions);
    }
}

async function waitForReady(page, version, timeoutMs, intervalMs = 25) {
    const deadline = Date.now() + Math.max(0, timeoutMs);
    for (;;) {
        let state;
        try {
            state = await page.evaluate((expectedVersion) => {
                const root = window.WPP;
                return {
                    present: Boolean(root),
                    ready: Boolean(root && root.isReady === true),
                    version:
                        root && typeof root.version === 'string'
                            ? root.version
                            : null,
                    hasSend:
                        Boolean(root) &&
                        root.chat &&
                        typeof root.chat.sendTextMessage === 'function',
                    expected: expectedVersion,
                };
            }, version);
        } catch (ignoredError) {
            state = null;
        }
        if (
            state &&
            state.ready &&
            state.hasSend &&
            state.version === version
        ) {
            return true;
        }
        if (Date.now() >= deadline) return false;
        await sleep(Math.min(intervalMs, Math.max(1, deadline - Date.now())));
    }
}

/**
 * Ensure the optional wa-js engine is loaded for this Client page.
 *
 * @param {object} client - Client instance with `pupPage`, `options.wpp`, `_core`.
 * @param {object} [overrides] - Test/advanced overrides.
 * @returns {Promise<object>} Result with `available`, `version`, `waVersion` and optional `reason`/`source`.
 */
async function ensure(client, overrides = {}) {
    const clientOptions =
        client && client.options && typeof client.options === 'object'
            ? client.options
            : {};
    const merged = {
        enabled: false,
        version: null,
        cacheDir: path.resolve(process.cwd(), '.wwebjs_cache', 'wa-js'),
        vendorRoot: DEFAULT_VENDOR_ROOT,
        timeoutMs: DEFAULT_TIMEOUT_MS,
        offline: false,
        allowReload: true,
        ...(clientOptions.wpp && typeof clientOptions.wpp === 'object'
            ? clientOptions.wpp
            : {}),
        ...overrides,
    };

    if (merged.enabled === false) {
        return {
            available: false,
            version: null,
            waVersion: null,
            reason: 'disabled',
        };
    }
    const page = client && client.pupPage;
    if (!page || typeof page.evaluate !== 'function') {
        return {
            available: false,
            version: null,
            waVersion: null,
            reason: 'no-page',
        };
    }

    let waVersion = null;
    try {
        const evaluated = await page.evaluate(() =>
            typeof window.Debug?.VERSION === 'string'
                ? window.Debug.VERSION
                : null,
        );
        waVersion = typeof evaluated === 'string' ? evaluated : null;
    } catch (ignoredError) {
        waVersion = null;
    }
    if (!waVersion) {
        const snapshot =
            client._core && typeof client._core.snapshot === 'function'
                ? client._core.snapshot()
                : null;
        if (snapshot && typeof snapshot.waVersion === 'string') {
            waVersion = snapshot.waVersion;
        }
    }
    if (!waVersion) {
        updateCore(client, { injected: false, versions: { wppVersion: null } });
        return {
            available: false,
            version: null,
            waVersion: null,
            reason: 'wa-version-unavailable',
        };
    }

    let manifest;
    try {
        manifest = readManifest(merged.vendorRoot);
    } catch (ignoredError) {
        updateCore(client, {
            injected: false,
            versions: { wppVersion: null, waVersion },
        });
        return {
            available: false,
            version: null,
            waVersion,
            reason: 'manifest-invalid',
        };
    }

    const compatible = Object.values(manifest.versions)
        .filter((meta) => satisfiesRange(waVersion, meta.waWeb))
        .sort((a, b) => compareVersions(b.version, a.version));
    if (merged.version) {
        const requested = manifest.versions[merged.version];
        if (!requested || !satisfiesRange(waVersion, requested.waWeb)) {
            updateCore(client, {
                injected: false,
                versions: { wppVersion: null, waVersion },
            });
            return {
                available: false,
                version: null,
                waVersion,
                reason: 'version-mismatch',
            };
        }
    }
    if (compatible.length === 0) {
        updateCore(client, {
            injected: false,
            versions: { wppVersion: null, waVersion },
        });
        return {
            available: false,
            version: null,
            waVersion,
            reason: 'version-mismatch',
        };
    }

    const active = readActive(merged.cacheDir);
    const previousGood =
        active &&
        typeof active.lastGood === 'string' &&
        manifest.versions[active.lastGood]
            ? active.lastGood
            : null;

    const order = [];
    const pushUnique = (version) => {
        if (
            version &&
            manifest.versions[version] &&
            compatible.some((meta) => meta.version === version) &&
            !order.includes(version)
        ) {
            order.push(version);
        }
    };
    if (merged.version) pushUnique(merged.version);
    pushUnique(active && active.version);
    pushUnique(previousGood);
    pushUnique(manifest.defaultVersion);
    for (const meta of compatible) pushUnique(meta.version);

    async function loadCandidate(version, allowNetwork) {
        const meta = manifest.versions[version];
        const cachedFile = path.join(
            merged.cacheDir,
            version,
            'wppconnect-wa.js',
        );
        const cached = verifyBundleFile(cachedFile, meta);
        if (cached) return { bundle: cached, source: 'cache' };
        const vendorFile = path.join(
            merged.vendorRoot,
            version,
            'wppconnect-wa.js',
        );
        const vendored = verifyBundleFile(vendorFile, meta);
        if (vendored) return { bundle: vendored, source: 'vendor' };
        if (allowNetwork && merged.offline !== true) {
            const tgz = await fetchTarball(meta, merged.timeoutMs);
            const bundle = extractBundleFromTarball(tgz, meta);
            const dest = installBundle(merged.cacheDir, version, bundle, meta);
            return { bundle: fs.readFileSync(dest), source: 'download' };
        }
        return null;
    }

    async function tryVersion(version, allowNetwork) {
        let loaded;
        try {
            loaded = await loadCandidate(version, allowNetwork);
        } catch (error) {
            return { ok: false, reason: safeReason(error) };
        }
        if (!loaded) return { ok: false, reason: 'bundle-unavailable' };
        if (loaded.bundle.length > MAX_BUNDLE_BYTES) {
            return { ok: false, reason: 'bundle-too-large' };
        }
        try {
            const source = loaded.bundle.toString('utf8');
            const code = `${source}\n//# sourceURL=wppconnect-wa-${version}.js`;
            await page.evaluate((bundleSource) => {
                (0, eval)(bundleSource);
            }, code);
            const timeout =
                Number.isFinite(merged.timeoutMs) && merged.timeoutMs >= 0
                    ? merged.timeoutMs
                    : DEFAULT_TIMEOUT_MS;
            const ready = await waitForReady(page, version, timeout);
            if (!ready) {
                throw new WppBridgeError('wa-js engine did not become ready.', {
                    code: 'WPP_NOT_READY',
                });
            }
            return { ok: true, version, source: loaded.source };
        } catch (error) {
            try {
                writeActive(merged.cacheDir, {
                    ...(active && typeof active === 'object' ? active : {}),
                    lastGood: previousGood || null,
                    failed: {
                        version,
                        failedAt: new Date().toISOString(),
                        reason: safeReason(error),
                    },
                });
            } catch (ignoredError) {
                // A failed marker must never break fallback.
            }
            try {
                fs.rmSync(path.join(merged.cacheDir, version), {
                    recursive: true,
                    force: true,
                });
            } catch (ignoredError) {
                // Best-effort removal of the failed version.
            }
            return { ok: false, reason: safeReason(error) };
        }
    }

    let lastReason = 'bundle-unavailable';
    for (let i = 0; i < order.length; i++) {
        const version = order[i];
        const result = await tryVersion(version, i === 0);
        if (result.ok) {
            try {
                writeActive(merged.cacheDir, {
                    version: result.version,
                    sha256: manifest.versions[result.version].sha256,
                    installedAt: new Date().toISOString(),
                    lastGood: result.version,
                    waWeb: waVersion,
                });
            } catch (ignoredError) {
                // Cache metadata is diagnostic; the injected engine still works.
            }
            updateCore(client, {
                injected: true,
                versions: { wppVersion: result.version, waVersion },
            });
            return {
                available: true,
                version: result.version,
                waVersion,
                source: result.source,
            };
        }
        lastReason = result.reason;

        if (
            i === 0 &&
            merged.allowReload !== false &&
            typeof page.reload === 'function' &&
            result.reason !== 'bundle-unavailable'
        ) {
            const fallbackVersion =
                previousGood && previousGood !== version ? previousGood : null;
            if (fallbackVersion) {
                try {
                    await page.reload({ waitUntil: 'load', timeout: 30000 });
                    const reloaded = await tryVersion(fallbackVersion, false);
                    if (reloaded.ok) {
                        try {
                            writeActive(merged.cacheDir, {
                                version: reloaded.version,
                                sha256: manifest.versions[reloaded.version]
                                    .sha256,
                                installedAt: new Date().toISOString(),
                                lastGood: reloaded.version,
                                waWeb: waVersion,
                                failed: {
                                    version,
                                    failedAt: new Date().toISOString(),
                                    reason: lastReason,
                                },
                            });
                        } catch (ignoredError) {
                            // Diagnostics only.
                        }
                        updateCore(client, {
                            injected: true,
                            versions: {
                                wppVersion: reloaded.version,
                                waVersion,
                            },
                        });
                        return {
                            available: true,
                            version: reloaded.version,
                            waVersion,
                            source: 'rollback',
                        };
                    }
                } catch (ignoredError) {
                    // Reload failed; fall through to unavailable.
                }
            }
        }
    }

    updateCore(client, {
        injected: false,
        versions: { wppVersion: null, waVersion },
    });
    return {
        available: false,
        version: null,
        waVersion,
        reason: /^[a-z0-9_-]+$/.test(lastReason) ? lastReason : 'loader-error',
    };
}

module.exports = {
    WaJsLoader: { ensure },
    ensure,
    satisfiesRange,
    compareVersions,
    parseVersion,
    extractBundleFromTarball,
    installBundle,
    verifyBundleFile,
    readManifest,
    readActive,
    acquireLock,
    atomicWriteFileSync,
    MAX_BUNDLE_BYTES,
    DEFAULT_VENDOR_ROOT,
};
