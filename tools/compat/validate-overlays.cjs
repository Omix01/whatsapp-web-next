#!/usr/bin/env node
'use strict';

/**
 * Validate every temporary override registered under compat/overlays/.
 *
 * Usage:
 *   node tools/compat/validate-overlays.cjs [--root <repo>] [--overlays <dir>]
 *
 * Exit code 0 means the registry is valid or empty; 1 means at least one
 * overlay entry is malformed, missing its evidence, or conflicts with another
 * entry.
 */

const path = require('path');
const { validateOverlays } = require('./lib/overlays.cjs');

function parseArgs(argv) {
    const args = {
        root: path.resolve(__dirname, '..', '..'),
        overlays: null,
        help: false,
    };
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--root') args.root = argv[++i];
        else if (arg === '--overlays') args.overlays = argv[++i];
        else if (arg === '--help' || arg === '-h') args.help = true;
        else throw new Error(`Unknown argument: ${arg}`);
    }
    return args;
}

function main() {
    const args = parseArgs(process.argv.slice(2));
    if (args.help) {
        console.log(
            'Usage: node tools/compat/validate-overlays.cjs [--root <repo>] [--overlays <dir>]',
        );
        return;
    }
    const result = validateOverlays({
        root: args.root,
        overlaysDir: args.overlays || undefined,
    });
    if (!result.ok) {
        console.error(`overlay registry invalid (${result.errors.length}):`);
        for (const error of result.errors) console.error(`  - ${error}`);
        process.exitCode = 1;
        return;
    }
    const active = result.overlays.filter(
        (item) => item.status === 'active',
    ).length;
    console.log(
        `overlay registry valid: ${result.overlays.length} registered, ${active} active.`,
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
