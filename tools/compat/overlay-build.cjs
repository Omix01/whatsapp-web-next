#!/usr/bin/env node
'use strict';

/**
 * Verify a registered patch overlay against a pinned wa-js source checkout
 * and emit a deterministic build record (JSON) with SHA-256 hashes.
 *
 * Usage:
 *   node tools/compat/overlay-build.cjs --id <overlay-id> --wa-js <path>
 *     [--root <repo>] [--overlays <dir>] [--out <file>] [--require-sha]
 *
 * The wa-js checkout is never modified: the patch is applied only to a
 * throwaway staging directory containing copies of the touched files.
 *
 * Exit codes:
 *   0  patch applies cleanly and metadata matches the pinned base
 *   1  invalid registry/metadata, base mismatch, unsafe or non-applying patch
 */

const fs = require('node:fs');
const path = require('node:path');
const { buildOverlay } = require('./lib/overlay-build.cjs');

function parseArgs(argv) {
    const args = {
        root: path.resolve(__dirname, '..', '..'),
        overlays: null,
        id: null,
        waJs: process.env.WA_JS_ROOT || null,
        out: null,
        requireSha: false,
        help: false,
    };
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--root') args.root = argv[++i];
        else if (arg === '--overlays') args.overlays = argv[++i];
        else if (arg === '--id') args.id = argv[++i];
        else if (arg === '--wa-js') args.waJs = argv[++i];
        else if (arg === '--out') args.out = argv[++i];
        else if (arg === '--require-sha') args.requireSha = true;
        else if (arg === '--help' || arg === '-h') args.help = true;
        else throw new Error(`Unknown argument: ${arg}`);
    }
    return args;
}

const USAGE =
    'Usage: node tools/compat/overlay-build.cjs --id <overlay-id> --wa-js <path> [--root <repo>] [--overlays <dir>] [--out <file>] [--require-sha]';

function main() {
    const args = parseArgs(process.argv.slice(2));
    if (args.help) {
        console.log(USAGE);
        return;
    }
    const result = buildOverlay({
        root: args.root,
        overlaysDir: args.overlays || undefined,
        id: args.id,
        waJsRoot: args.waJs,
        requireSha: args.requireSha,
    });
    if (!result.ok) {
        console.error(`overlay build failed (${result.errors.length}):`);
        for (const error of result.errors) console.error(`  - ${error}`);
        if (result.details) {
            console.error(`  details: ${JSON.stringify(result.details)}`);
        }
        process.exitCode = 1;
        return;
    }
    const text = JSON.stringify(result.report, null, 2) + '\n';
    if (args.out) {
        const outPath = path.resolve(args.out);
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(outPath, text, 'utf8');
    }
    process.stdout.write(text);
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
