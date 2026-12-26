'use strict';

/**
 * Build a sanitized compatibility snapshot for issue reports.
 *
 * The doctor only reads local metadata (package.json, Constants.js, installed
 * @wppconnect/wa-js package metadata, overlay registry and an optional saved
 * report). It never opens a browser, never contacts WhatsApp and copies only
 * allowlisted fields, so phone numbers, JIDs/LIDs, tokens or session data can
 * never appear in its output.
 */

const fs = require('fs');
const path = require('path');
const { validateOverlays } = require('./overlays.cjs');

const WA_JS_PACKAGE = '@wppconnect/wa-js';
const SAFE_TOKEN = /^[0-9A-Za-z.+_-]{1,64}$/;
const SAFE_VERSION = /^[0-9A-Za-z][0-9A-Za-z.+-]{0,63}$/;
const SAFE_RANGE = /^[0-9A-Za-z.+_^~<>=| -]{1,128}$/;
const FINGERPRINT_PATTERN = /^[0-9a-f]{12,64}$/;
const EXIT_CODES = new Set([0, 1, 2]);

function safeToken(value) {
    return typeof value === 'string' && SAFE_TOKEN.test(value) ? value : null;
}

function safeRange(value) {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    return SAFE_RANGE.test(trimmed) ? trimmed : null;
}

function readJson(file) {
    try {
        return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (ignoredError) {
        return null;
    }
}

function readPackageJson(root) {
    const pkg = readJson(path.join(root, 'package.json'));
    return pkg && typeof pkg === 'object' && !Array.isArray(pkg) ? pkg : null;
}

function readWhatsAppPin(root) {
    try {
        const source = fs.readFileSync(
            path.join(root, 'src', 'util', 'Constants.js'),
            'utf8',
        );
        const match = source.match(/webVersion:\s*['"]([^'"]+)['"]/);
        return match ? safeToken(match[1]) : null;
    } catch (ignoredError) {
        return null;
    }
}

function readVendoredEngine(root) {
    const vendorRoot = path.join(root, 'vendor', 'wppconnect-wa');
    const manifest = readJson(path.join(vendorRoot, 'MANIFEST.json'));
    if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
        return null;
    }
    const versions = manifest.versions;
    const version = manifest.defaultVersion;
    if (
        !versions ||
        typeof versions !== 'object' ||
        Array.isArray(versions) ||
        typeof version !== 'string' ||
        !SAFE_VERSION.test(version) ||
        !Object.prototype.hasOwnProperty.call(versions, version)
    ) {
        return null;
    }
    const meta = versions[version];
    if (!meta || typeof meta !== 'object' || Array.isArray(meta)) {
        return null;
    }
    const bundle = path.join(vendorRoot, version, 'wppconnect-wa.js');
    try {
        if (!fs.statSync(bundle).isFile()) return null;
    } catch (ignoredError) {
        return null;
    }
    return {
        version,
        supportedWhatsappWeb: safeRange(meta.waWeb),
    };
}

function readEngine(root, pkg) {
    let declared = null;
    if (pkg) {
        for (const section of ['dependencies', 'optionalDependencies']) {
            const deps = pkg[section];
            if (deps && typeof deps === 'object') {
                const value = safeToken(deps[WA_JS_PACKAGE]);
                if (value) {
                    declared = value;
                    break;
                }
            }
        }
    }
    const installedPkg = readJson(
        path.join(root, 'node_modules', '@wppconnect', 'wa-js', 'package.json'),
    );
    const installedMeta =
        installedPkg &&
        typeof installedPkg === 'object' &&
        !Array.isArray(installedPkg)
            ? installedPkg
            : null;
    const engines = installedMeta && installedMeta.engines;
    const installedRange =
        engines && typeof engines === 'object'
            ? safeRange(engines['whatsapp-web'])
            : null;
    const vendored = readVendoredEngine(root);
    return {
        name: WA_JS_PACKAGE,
        declared,
        installed: installedMeta ? safeToken(installedMeta.version) : null,
        vendored: vendored ? vendored.version : null,
        supportedWhatsappWeb:
            installedRange || (vendored ? vendored.supportedWhatsappWeb : null),
    };
}

function readOverlaySummary(root) {
    const result = validateOverlays({ root });
    const active = result.overlays
        .filter((overlay) => overlay.status === 'active')
        .map((overlay) => safeToken(overlay.id))
        .filter(Boolean)
        .sort();
    return {
        registryValid: result.ok,
        total: result.overlays.length,
        active,
    };
}

function readAuditSummary(root, reportPath) {
    const file = reportPath
        ? path.resolve(reportPath)
        : path.join(root, 'tools', 'compat', 'reports', 'latest-report.json');
    const report = readJson(file);
    if (!report || typeof report !== 'object' || Array.isArray(report)) {
        return null;
    }
    const versions =
        report.versions &&
        typeof report.versions === 'object' &&
        !Array.isArray(report.versions)
            ? report.versions
            : {};
    const fingerprint =
        typeof report.fingerprint === 'string' &&
        FINGERPRINT_PATTERN.test(report.fingerprint)
            ? report.fingerprint
            : null;
    const exitCode = EXIT_CODES.has(report.exitCode) ? report.exitCode : null;
    const waVersion = safeToken(versions.wa);
    const wppVersion = safeToken(versions.wpp);
    if (
        fingerprint === null &&
        exitCode === null &&
        waVersion === null &&
        wppVersion === null
    ) {
        return null;
    }
    return { fingerprint, exitCode, waVersion, wppVersion };
}

function buildDoctorReport(options = {}) {
    const root = path.resolve(
        options.root || path.join(__dirname, '..', '..', '..'),
    );
    const pkg = readPackageJson(root);
    return {
        schemaVersion: 1,
        package: {
            name: pkg ? safeToken(pkg.name) : null,
            version: pkg ? safeToken(pkg.version) : null,
        },
        node: safeToken(process.version),
        whatsappWebPin: readWhatsAppPin(root),
        engine: readEngine(root, pkg),
        overlays: readOverlaySummary(root),
        audit: readAuditSummary(root, options.reportPath),
    };
}

module.exports = { buildDoctorReport, readAuditSummary };
