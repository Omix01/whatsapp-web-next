#!/usr/bin/env node

/**
 * Vendor the pinned @wppconnect/wa-js browser bundle.
 *
 * Usage:
 *   node tools/vendor-wa-js.mjs [version]
 *
 * Only versions listed in VERSIONS can be vendored. The tarball is downloaded
 * from the public npm registry, verified against the pinned SHA-512 integrity
 * value, and only the browser bundle, LICENSE and third-party license banner
 * are extracted. The SHA-256 of the bundle is recorded in MANIFEST.json for the
 * runtime loader.
 */

import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_BUNDLE_BYTES = 8 * 1024 * 1024;
const MAX_TARBALL_BYTES = 16 * 1024 * 1024;

/** Pinned npm metadata. Never edit a hash without re-running this script. */
const VERSIONS = {
    '4.4.3': {
        waWeb: '>=2.2326.10-beta',
        integrity:
            'sha512-nyIF/0v3qk7rfir+wFPihr3JL+rVMN3UsaruoG/ToQMZ9EzBVd2lkK+aIyvg2iYn+LsP4KsbwvS3aoFrmhE4jg==',
        default: true,
    },
};

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const VENDOR_ROOT = join(ROOT, 'vendor', 'wppconnect-wa');

function fail(message) {
    console.error(`vendor-wa-js: ${message}`);
    process.exit(1);
}

function readString(buffer, start, length) {
    const slice = buffer.subarray(start, start + length);
    const end = slice.indexOf(0);
    return slice.subarray(0, end === -1 ? slice.length : end).toString('utf8');
}

function parseOctal(buffer, start, length) {
    const raw = readString(buffer, start, length).trim();
    if (raw === '') return 0;
    if (!/^[0-7]+$/.test(raw)) {
        throw new Error(`invalid tar octal field: ${raw}`);
    }
    return parseInt(raw, 8);
}

function parsePaxPath(data) {
    const text = data.toString('utf8');
    for (const line of text.split('\n')) {
        const space = line.indexOf(' ');
        if (space === -1) continue;
        const record = line.slice(space + 1);
        if (record.startsWith('path=')) return record.slice('path='.length);
    }
    return null;
}

/**
 * Extract selected files from an uncompressed tar buffer.
 *
 * @param {Buffer} tar
 * @param {Set<string>} wanted
 * @returns {Map<string, Buffer>}
 */
function extractTarFiles(tar, wanted) {
    const files = new Map();
    let offset = 0;
    let paxPath = null;

    while (offset + 512 <= tar.length) {
        const header = tar.subarray(offset, offset + 512);
        if (header.every((byte) => byte === 0)) break;

        const name = readString(header, 0, 100);
        const prefix = readString(header, 345, 155);
        const type = String.fromCharCode(header[156] || 48);
        const size = parseOctal(header, 124, 12);
        const contentStart = offset + 512;
        const contentEnd = contentStart + size;
        if (contentEnd > tar.length) {
            throw new Error('truncated tar entry');
        }
        if (type === 'x' || type === 'g') {
            if (type === 'x') {
                paxPath = parsePaxPath(tar.subarray(contentStart, contentEnd));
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
            throw new Error(`refusing unsafe tar path: ${fullName}`);
        }
        if (type === '2' || type === '1' || type === 'L') {
            throw new Error(`refusing special tar entry: ${fullName}`);
        }

        if (wanted.has(fullName) && (type === '0' || type === '\0')) {
            if (size > MAX_BUNDLE_BYTES) {
                throw new Error(`entry too large: ${fullName}`);
            }
            files.set(fullName, tar.subarray(contentStart, contentEnd));
        }

        offset = contentStart + Math.ceil(size / 512) * 512;
    }

    return files;
}

function sha256(buffer) {
    return createHash('sha256').update(buffer).digest('hex');
}

function sha512Integrity(buffer) {
    return `sha512-${createHash('sha512').update(buffer).digest('base64')}`;
}

async function main() {
    const requested =
        process.argv[2] ||
        Object.keys(VERSIONS).find((v) => VERSIONS[v].default);
    const meta = VERSIONS[requested];
    if (!meta) {
        fail(
            `unknown version ${requested}; pinned versions: ${Object.keys(VERSIONS).join(', ')}`,
        );
    }

    const tarballUrl = `https://registry.npmjs.org/@wppconnect/wa-js/-/wa-js-${requested}.tgz`;
    console.log(`downloading ${tarballUrl}`);
    const response = await fetch(tarballUrl, {
        redirect: 'error',
        signal: AbortSignal.timeout(60000),
    });
    if (!response.ok) fail(`HTTP ${response.status} downloading tarball`);
    const declaredLength = Number(response.headers.get('content-length') || 0);
    if (declaredLength > MAX_TARBALL_BYTES) {
        fail('tarball exceeds size limit');
    }
    const tgz = Buffer.from(await response.arrayBuffer());
    if (tgz.length > MAX_TARBALL_BYTES) fail('tarball exceeds size limit');

    const actualIntegrity = sha512Integrity(tgz);
    if (actualIntegrity !== meta.integrity) {
        fail(`integrity mismatch for ${requested}`);
    }

    const files = extractTarFiles(
        gunzipSync(tgz),
        new Set([
            'package/dist/wppconnect-wa.js',
            'package/dist/wppconnect-wa.js.LICENSE.txt',
            'package/LICENSE',
        ]),
    );
    const bundle = files.get('package/dist/wppconnect-wa.js');
    const license = files.get('package/LICENSE');
    const bundleLicense = files.get(
        'package/dist/wppconnect-wa.js.LICENSE.txt',
    );
    if (!bundle || !license) fail('expected files missing from tarball');
    if (bundle.length > MAX_BUNDLE_BYTES) fail('bundle exceeds size limit');

    const versionDir = join(VENDOR_ROOT, requested);
    mkdirSync(versionDir, { recursive: true });
    writeFileSync(join(versionDir, 'wppconnect-wa.js'), bundle);
    writeFileSync(join(versionDir, 'LICENSE'), license);
    if (bundleLicense) {
        writeFileSync(
            join(versionDir, 'wppconnect-wa.js.LICENSE.txt'),
            bundleLicense,
        );
    }

    const manifest = {
        generatedBy: 'tools/vendor-wa-js.mjs',
        defaultVersion: Object.keys(VERSIONS).find((v) => VERSIONS[v].default),
        versions: Object.fromEntries(
            Object.entries(VERSIONS)
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([version, info]) => [
                    version,
                    {
                        waWeb: info.waWeb,
                        integrity: info.integrity,
                        sha256: version === requested ? sha256(bundle) : null,
                        size: version === requested ? bundle.length : null,
                        tarball: `https://registry.npmjs.org/@wppconnect/wa-js/-/wa-js-${version}.tgz`,
                        license: 'Apache-2.0',
                    },
                ]),
        ),
    };
    writeFileSync(
        join(VENDOR_ROOT, 'MANIFEST.json'),
        `${JSON.stringify(manifest, null, 4)}\n`,
    );

    console.log(`vendored ${requested}: ${bundle.length} bytes`);
    console.log(`sha256 ${sha256(bundle)}`);
}

main().catch((error) =>
    fail(error && error.message ? error.message : String(error)),
);
