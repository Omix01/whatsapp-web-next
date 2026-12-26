#!/usr/bin/env node
'use strict';

/**
 * Check every active overlay against a wa-js source checkout without
 * modifying either tree. Prints a JSON report and exits 2 when at least one
 * active patch overlay is ready to retire or needs a refresh.
 *
 * Usage:
 *   node tools/compat/overlay-retire.cjs --wa-js <path> [--root <repo>]
 *     [--overlays <dir>] [--out <file>] [--compact]
 *
 * Exit codes:
 *   0  no active patch overlay needs action
 *   2  at least one active patch overlay is ready to retire or needs refresh
 *   1  invalid arguments, registry or wa-js checkout
 */

const fs = require('node:fs');
const path = require('node:path');
const { planOverlayRetirement } = require('./lib/overlay-retire.cjs');

function parseArgs(argv) {
    const args = {
        root: path.resolve(__dirname, '..', '..'),
        overlays: null,
        waJs: process.env.WA_JS_ROOT || null,
        out: null,
        compact: false,
        help: false,
    };
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--root') args.root = argv[++i];
        else if (arg === '--overlays') args.overlays = argv[++i];
        else if (arg === '--wa-js') args.waJs = argv[++i];
        else if (arg === '--out') args.out = argv[++i];
        else if (arg === '--compact') args.compact = true;
        else if (arg === '--help' || arg === '-h') args.help = true;
        else throw new Error(`Unknown argument: ${arg}`);
    }
    return args;
}

const USAGE =
    'Usage: node tools/compat/overlay-retire.cjs --wa-js <path> [--root <repo>] [--overlays <dir>] [--out <file>] [--compact]';

function main() {
    const args = parseArgs(process.argv.slice(2));
    if (args.help) {
        console.log(USAGE);
        return;
    }
    const result = planOverlayRetirement({
        root: args.root,
        overlaysDir: args.overlays || undefined,
        waJsRoot: args.waJs,
    });
    if (!result.ok) {
        console.error(
            `overlay retirement check failed (${result.errors.length}):`,
        );
        for (const error of result.errors) console.error(`  - ${error}`);
        process.exitCode = 1;
        return;
    }
    const text =
        (args.compact
            ? JSON.stringify(result.report)
            : JSON.stringify(result.report, null, 2)) + '\n';
    if (args.out) {
        const outPath = path.resolve(args.out);
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(outPath, text, 'utf8');
    }
    process.stdout.write(text);
    process.exitCode = result.report.actionable ? 2 : 0;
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
