#!/usr/bin/env node
'use strict';

/**
 * Print a sanitized compatibility snapshot (JSON) for issue reports.
 *
 * Usage:
 *   node tools/compat/doctor.cjs [--root <repo>] [--report <report.json>] [--compact]
 *
 * The output contains only allowlisted versions, overlay ids and the saved
 * report fingerprint/exit code. It never includes identifiers, paths, tokens
 * or raw report contents.
 */

const path = require('path');
const { buildDoctorReport } = require('./lib/doctor.cjs');

function parseArgs(argv) {
    const args = {
        root: path.resolve(__dirname, '..', '..'),
        report: null,
        compact: false,
        help: false,
    };
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--root') args.root = argv[++i];
        else if (arg === '--report') args.report = argv[++i];
        else if (arg === '--compact') args.compact = true;
        else if (arg === '--help' || arg === '-h') args.help = true;
        else throw new Error(`Unknown argument: ${arg}`);
    }
    return args;
}

function main() {
    const args = parseArgs(process.argv.slice(2));
    if (args.help) {
        console.log(
            'Usage: node tools/compat/doctor.cjs [--root <repo>] [--report <report.json>] [--compact]',
        );
        return;
    }
    const report = buildDoctorReport({
        root: args.root,
        reportPath: args.report || undefined,
    });
    console.log(
        args.compact ? JSON.stringify(report) : JSON.stringify(report, null, 2),
    );
}

if (require.main === module) {
    try {
        main();
    } catch (error) {
        console.error(error && error.stack ? error.stack : String(error));
        process.exit(1);
    }
}

module.exports = { parseArgs };
