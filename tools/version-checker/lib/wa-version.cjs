'use strict';

/**
 * Zero-dependency adapter for the wppconnect-team/wa-version catalog.
 *
 * wa-version publishes a small `versions.json` catalog plus prebuilt WhatsApp
 * Web HTML snapshots (`html/<version>.html`). Those artifacts are useful to
 * whatsapp-web-next, but the npm package is ~206 MB unpacked because it carries
 * every snapshot. This module reads only the catalog and computes snapshot
 * URLs, so the update workflow needs no browser and no extra dependency.
 */

const fs = require('fs');
const path = require('path');

const WA_VERSION_REPO = 'wppconnect-team/wa-version';
const WA_VERSION_BRANCH = 'main';
const WA_VERSION_REPO_URL = `https://github.com/${WA_VERSION_REPO}`;
const CATALOG_URLS = Object.freeze([
    `https://raw.githubusercontent.com/${WA_VERSION_REPO}/${WA_VERSION_BRANCH}/versions.json`,
    `https://cdn.jsdelivr.net/gh/${WA_VERSION_REPO}@${WA_VERSION_BRANCH}/versions.json`,
]);
const SNAPSHOT_BASE_URLS = Object.freeze([
    `https://raw.githubusercontent.com/${WA_VERSION_REPO}/${WA_VERSION_BRANCH}/html/`,
    `https://cdn.jsdelivr.net/gh/${WA_VERSION_REPO}@${WA_VERSION_BRANCH}/html/`,
]);
const VERSION_PATTERN = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;
const DEFAULT_TIMEOUT_MS = 15000;
const MAX_CATALOG_BYTES = 1024 * 1024;

function parseWaVersion(value) {
    if (typeof value !== 'string') {
        throw new Error('WhatsApp Web version must be a string');
    }
    const trimmed = value.trim();
    const match = VERSION_PATTERN.exec(trimmed);
    if (!match) {
        throw new Error(`Invalid WhatsApp Web version: ${trimmed}`);
    }
    const parts = [Number(match[1]), Number(match[2]), Number(match[3])];
    if (!parts.every((part) => Number.isSafeInteger(part))) {
        throw new Error(`Invalid WhatsApp Web version: ${trimmed}`);
    }
    const baseVersion = parts.join('.');
    const prerelease = match[4] || null;
    return {
        version: prerelease ? `${baseVersion}-${prerelease}` : baseVersion,
        baseVersion,
        parts,
        prerelease,
    };
}

function toPinVersion(value) {
    return parseWaVersion(value).baseVersion;
}

function comparePrerelease(left, right) {
    if (left === right) return 0;
    if (!left) return 1;
    if (!right) return -1;
    const leftParts = left.split('.');
    const rightParts = right.split('.');
    const length = Math.max(leftParts.length, rightParts.length);
    for (let index = 0; index < length; index++) {
        const a = leftParts[index];
        const b = rightParts[index];
        if (a === undefined) return -1;
        if (b === undefined) return 1;
        const aNumeric = /^\d+$/.test(a);
        const bNumeric = /^\d+$/.test(b);
        if (aNumeric && bNumeric) {
            const difference = Number(a) - Number(b);
            if (difference !== 0) return difference < 0 ? -1 : 1;
        } else if (aNumeric !== bNumeric) {
            return aNumeric ? -1 : 1;
        } else if (a !== b) {
            return a < b ? -1 : 1;
        }
    }
    return 0;
}

function compareWaVersions(left, right) {
    const a = typeof left === 'string' ? parseWaVersion(left) : left;
    const b = typeof right === 'string' ? parseWaVersion(right) : right;
    for (let index = 0; index < 3; index++) {
        if (a.parts[index] !== b.parts[index]) {
            return a.parts[index] < b.parts[index] ? -1 : 1;
        }
    }
    return comparePrerelease(a.prerelease, b.prerelease);
}

function buildSnapshotUrls(version) {
    const parsed = parseWaVersion(version);
    const filename = `${parsed.version}.html`;
    return SNAPSHOT_BASE_URLS.map((baseUrl) => `${baseUrl}${filename}`);
}

function normalizeCatalogEntry(entry) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        throw new Error('Catalog version entry must be an object');
    }
    const parsed = parseWaVersion(entry.version);
    const snapshotUrls = buildSnapshotUrls(parsed.version);
    const released =
        typeof entry.released === 'string' && entry.released.trim()
            ? entry.released.trim()
            : null;
    const expire =
        typeof entry.expire === 'string' && entry.expire.trim()
            ? entry.expire.trim()
            : null;
    return {
        version: parsed.version,
        baseVersion: parsed.baseVersion,
        prerelease: parsed.prerelease,
        beta: entry.beta === true || parsed.prerelease === 'beta',
        released,
        expire,
        snapshotUrl: snapshotUrls[0],
        snapshotFallbackUrl: snapshotUrls[1],
    };
}

function indexCatalog(rawCatalog, options = {}) {
    if (
        !rawCatalog ||
        typeof rawCatalog !== 'object' ||
        Array.isArray(rawCatalog)
    ) {
        throw new Error('wa-version catalog must be a JSON object');
    }
    if (
        !Array.isArray(rawCatalog.versions) ||
        rawCatalog.versions.length === 0
    ) {
        throw new Error('wa-version catalog has no versions array');
    }
    const entries = rawCatalog.versions.map(normalizeCatalogEntry);
    const seen = new Set();
    for (const entry of entries) {
        if (seen.has(entry.version)) {
            throw new Error(
                `wa-version catalog contains duplicate version: ${entry.version}`,
            );
        }
        seen.add(entry.version);
    }
    const currentVersion =
        typeof rawCatalog.currentVersion === 'string' &&
        rawCatalog.currentVersion.trim()
            ? rawCatalog.currentVersion.trim()
            : null;
    const currentBeta =
        typeof rawCatalog.currentBeta === 'string' &&
        rawCatalog.currentBeta.trim()
            ? rawCatalog.currentBeta.trim()
            : null;
    const currentAlpha =
        typeof rawCatalog.currentAlpha === 'string' &&
        rawCatalog.currentAlpha.trim()
            ? rawCatalog.currentAlpha.trim()
            : null;

    let latest = entries.reduce((best, entry) =>
        compareWaVersions(entry.version, best.version) > 0 ? entry : best,
    );
    for (const candidate of [currentVersion, currentBeta, currentAlpha]) {
        if (!candidate) continue;
        const parsed = parseWaVersion(candidate);
        let entry = entries.find((item) => item.version === parsed.version);
        if (!entry) {
            const snapshotUrls = buildSnapshotUrls(parsed.version);
            entry = {
                version: parsed.version,
                baseVersion: parsed.baseVersion,
                prerelease: parsed.prerelease,
                beta: parsed.prerelease === 'beta',
                released: null,
                expire: null,
                snapshotUrl: snapshotUrls[0],
                snapshotFallbackUrl: snapshotUrls[1],
                listed: false,
            };
        }
        if (compareWaVersions(entry.version, latest.version) > 0) {
            latest = entry;
        }
    }

    return {
        source: options.source || null,
        currentVersion,
        currentBeta,
        currentAlpha,
        versionCount: entries.length,
        entries,
        latest,
    };
}

function parseCatalogText(text, options = {}) {
    let data;
    try {
        data = JSON.parse(text);
    } catch (error) {
        throw new Error(`Invalid wa-version catalog JSON: ${error.message}`, {
            cause: error,
        });
    }
    return indexCatalog(data, options);
}

async function fetchCatalogText(url, options = {}) {
    const fetchImpl =
        options.fetchImpl || ((...args) => globalThis.fetch(...args));
    if (typeof fetchImpl !== 'function') {
        throw new Error('No fetch implementation is available');
    }
    const timeoutMs =
        Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
            ? options.timeoutMs
            : DEFAULT_TIMEOUT_MS;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const response = await fetchImpl(url, {
            headers: { accept: 'application/json' },
            signal: controller.signal,
        });
        if (!response || !response.ok) {
            const status = response && response.status;
            throw new Error(`HTTP ${status || 'error'}`);
        }
        const text = await response.text();
        if (Buffer.byteLength(text, 'utf8') > MAX_CATALOG_BYTES) {
            throw new Error('catalog response exceeds size limit');
        }
        return text;
    } finally {
        clearTimeout(timer);
    }
}

async function fetchCatalog(options = {}) {
    const sources = options.catalogSource
        ? [options.catalogSource]
        : options.catalogUrls || CATALOG_URLS;
    const errors = [];
    for (const source of sources) {
        try {
            let text;
            if (/^https?:\/\//i.test(source)) {
                text = await fetchCatalogText(source, options);
            } else {
                text = fs.readFileSync(path.resolve(source), 'utf8');
                if (Buffer.byteLength(text, 'utf8') > MAX_CATALOG_BYTES) {
                    throw new Error('catalog file exceeds size limit');
                }
            }
            return parseCatalogText(text, { source });
        } catch (error) {
            errors.push(`${source}: ${error.message}`);
        }
    }
    throw new Error(`Unable to load wa-version catalog: ${errors.join('; ')}`);
}

function readPinState(root) {
    const rootPath = path.resolve(root);
    const constantsPath = path.join(rootPath, 'src', 'util', 'Constants.js');
    const versionPath = path.join(
        rootPath,
        'tools',
        'version-checker',
        '.version',
    );
    const constantsSource = fs.readFileSync(constantsPath, 'utf8');
    const match = constantsSource.match(/webVersion\s*:\s*['"]([^'"]+)['"]/);
    if (!match) {
        throw new Error(
            'webVersion pin was not found in src/util/Constants.js',
        );
    }
    const constantsPin = match[1].trim();
    const versionFilePin = fs.existsSync(versionPath)
        ? fs.readFileSync(versionPath, 'utf8').trim()
        : null;
    return {
        constantsPin,
        versionFilePin,
        inSync: versionFilePin === constantsPin,
    };
}

function applyPinUpdate(options) {
    if (!options || !options.root) {
        throw new Error('applyPinUpdate requires a repository root');
    }
    const rootPath = path.resolve(options.root);
    const target = parseWaVersion(options.toVersion);
    const toPin = target.baseVersion;
    const rawFrom = Array.isArray(options.fromVersion)
        ? options.fromVersion
        : [options.fromVersion];
    const fromPins = new Set(
        rawFrom
            .filter((value) => typeof value === 'string' && value.trim())
            .map((value) => parseWaVersion(value).baseVersion),
    );
    const changed = [];

    const constantsRel = path.join('src', 'util', 'Constants.js');
    const constantsPath = path.join(rootPath, constantsRel);
    const constantsBefore = fs.readFileSync(constantsPath, 'utf8');
    let matchedPin = null;
    const constantsAfter = constantsBefore.replace(
        /(webVersion\s*:\s*)(['"])([^'"]+)\2/g,
        (full, prefix, quote, value) => {
            if (value === toPin) {
                matchedPin = value;
                return full;
            }
            if (fromPins.has(value)) {
                matchedPin = value;
                return `${prefix}${quote}${toPin}${quote}`;
            }
            return full;
        },
    );
    if (!matchedPin) {
        throw new Error(
            `Could not find webVersion ${toPin} or any previous pin in ${constantsRel}`,
        );
    }
    if (constantsAfter !== constantsBefore) {
        fs.writeFileSync(constantsPath, constantsAfter, 'utf8');
        changed.push(constantsRel.replace(/\\/g, '/'));
    }

    for (const docRel of ['README.md', 'site/migrate/whatsapp-web-js.md']) {
        const docPath = path.join(rootPath, docRel);
        if (!fs.existsSync(docPath)) continue;
        const docBefore = fs.readFileSync(docPath, 'utf8');
        let docAfter = docBefore;
        for (const fromPin of fromPins) {
            if (fromPin !== toPin) {
                docAfter = docAfter.split(fromPin).join(toPin);
            }
        }
        if (docAfter !== docBefore) {
            fs.writeFileSync(docPath, docAfter, 'utf8');
            changed.push(docRel);
        }
    }

    const versionRel = 'tools/version-checker/.version';
    const versionPath = path.join(rootPath, versionRel);
    const versionBefore = fs.existsSync(versionPath)
        ? fs.readFileSync(versionPath, 'utf8')
        : null;
    if (versionBefore === null || versionBefore.trim() !== toPin) {
        fs.writeFileSync(versionPath, toPin, 'utf8');
        changed.push(versionRel);
    }

    return {
        fromVersions: [...fromPins],
        toVersion: toPin,
        changed,
    };
}

function writeGithubOutputs(outputs) {
    const outputPath = process.env.GITHUB_OUTPUT;
    if (!outputPath) return false;
    const lines = [];
    for (const [key, value] of Object.entries(outputs || {})) {
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
            throw new Error(`Invalid GitHub output key: ${key}`);
        }
        const stringValue =
            value === null || value === undefined ? '' : String(value);
        if (/[\r\n]/.test(stringValue)) {
            throw new Error(`GitHub output ${key} must be single-line`);
        }
        lines.push(`${key}=${stringValue}`);
    }
    if (lines.length === 0) return false;
    fs.appendFileSync(outputPath, `${lines.join('\n')}\n`, 'utf8');
    return true;
}

module.exports = {
    CATALOG_URLS,
    SNAPSHOT_BASE_URLS,
    WA_VERSION_REPO_URL,
    parseWaVersion,
    toPinVersion,
    compareWaVersions,
    buildSnapshotUrls,
    indexCatalog,
    parseCatalogText,
    fetchCatalog,
    readPinState,
    applyPinUpdate,
    writeGithubOutputs,
};
