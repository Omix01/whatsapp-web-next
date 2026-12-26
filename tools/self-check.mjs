#!/usr/bin/env node
/**
 * Self-verification gate for whatsapp-web-next.
 *
 * Runs the complete offline proof chain in one command:
 *  1. syntax-check every first-party JS/CJS/MJS file with `node --check`
 *  2. ESLint + Prettier (`npm run check`)
 *  3. TypeScript declarations (`npm run test:types`)
 *  4. unit tests with Mocha leak checks (`npm run test:unit`)
 *  5. compatibility toolkit tests (`npm run test:compat`)
 *  6. docs/source consistency (`npm run docs:check`)
 *  7. overlay registry validation (`npm run compat:check`)
 *  8. JSDoc + VitePress production build (`npm run docs:build`)
 *
 * Exits non-zero if any stage fails and prints the failed stage's output.
 */
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SYNTAX_ROOTS = ['src', 'tools', 'tests'];
const SYNTAX_EXTS = new Set(['.js', '.cjs', '.mjs']);
const SKIP_DIRS = new Set(['node_modules', '.git']);
const CONCURRENCY = 8;
const MAX_FAILURE_LINES = 80;

function collectSyntaxTargets() {
    const files = [];
    const visit = (entryPath) => {
        const stats = statSync(entryPath);
        if (stats.isDirectory()) {
            for (const entry of readdirSync(entryPath)) {
                if (SKIP_DIRS.has(entry)) continue;
                visit(join(entryPath, entry));
            }
            return;
        }
        if (SYNTAX_EXTS.has(extname(entryPath))) files.push(entryPath);
    };
    for (const dir of SYNTAX_ROOTS) {
        const full = join(root, dir);
        if (existsSync(full)) visit(full);
    }
    for (const file of ['index.js']) {
        const full = join(root, file);
        if (existsSync(full)) files.push(full);
    }
    return files.sort();
}

function runCommand(command, args) {
    return new Promise((done) => {
        const child = spawn(command, args, {
            cwd: root,
            env: process.env,
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        const chunks = [];
        child.stdout.on('data', (chunk) => chunks.push(chunk));
        child.stderr.on('data', (chunk) => chunks.push(chunk));
        child.on('error', (error) => {
            done({ code: 1, output: String(error && error.message) });
        });
        child.on('close', (code) => {
            done({
                code: code === null ? 1 : code,
                output: Buffer.concat(chunks).toString('utf8'),
            });
        });
    });
}

async function syntaxStage() {
    const targets = collectSyntaxTargets();
    const failures = [];
    let next = 0;
    const worker = async () => {
        for (;;) {
            const index = next;
            next += 1;
            if (index >= targets.length) return;
            const file = targets[index];
            const result = await runCommand(process.execPath, [
                '--check',
                file,
            ]);
            if (result.code !== 0) {
                failures.push({
                    file: relative(root, file),
                    output: result.output,
                });
            }
        }
    };
    await Promise.all(
        Array.from({ length: Math.min(CONCURRENCY, targets.length) }, worker),
    );
    if (failures.length === 0) {
        return { ok: true, detail: `${targets.length} files` };
    }
    const output = failures
        .map((failure) => `${failure.file}\n${failure.output.trim()}`)
        .join('\n');
    return { ok: false, output };
}

const stages = [
    { name: 'syntax', run: syntaxStage },
    { name: 'lint + format', npm: ['run', 'check'] },
    { name: 'types', npm: ['run', 'test:types'] },
    { name: 'unit (leak-checked)', npm: ['run', 'test:unit'] },
    { name: 'compat tests', npm: ['run', 'test:compat'] },
    { name: 'docs check', npm: ['run', 'docs:check'] },
    { name: 'compat check', npm: ['run', 'compat:check'] },
    { name: 'docs build', npm: ['run', 'docs:build'] },
];

function printFailureOutput(output) {
    const lines = String(output || '')
        .replace(/\r/g, '')
        .split('\n')
        .filter((line) => line.trim().length > 0);
    if (lines.length === 0) return;
    const clipped = lines.slice(-MAX_FAILURE_LINES);
    for (const line of clipped) console.log(`    ${line}`);
    if (lines.length > clipped.length) {
        console.log(`    ... ${lines.length - clipped.length} earlier lines`);
    }
}

async function main() {
    console.log(`[self-check] ${root}`);
    let failed = 0;
    const startedAll = Date.now();
    for (const [index, stage] of stages.entries()) {
        const started = Date.now();
        let result;
        if (stage.run) {
            result = await stage.run();
        } else {
            const command =
                process.platform === 'win32'
                    ? await runCommand(process.env.ComSpec || 'cmd.exe', [
                          '/d',
                          '/s',
                          '/c',
                          'npm',
                          ...stage.npm,
                      ])
                    : await runCommand('npm', stage.npm);
            result = { ok: command.code === 0, output: command.output };
        }
        const elapsed = ((Date.now() - started) / 1000).toFixed(2);
        const label = `[${index + 1}/${stages.length}] ${stage.name}`;
        if (result.ok) {
            const detail = result.detail ? ` (${result.detail})` : '';
            console.log(`${label} ... PASS ${elapsed}s${detail}`);
        } else {
            failed += 1;
            console.log(`${label} ... FAIL ${elapsed}s`);
            printFailureOutput(result.output);
        }
    }
    const elapsedAll = ((Date.now() - startedAll) / 1000).toFixed(2);
    if (failed === 0) {
        console.log(
            `[self-check] all ${stages.length} stages passed in ${elapsedAll}s`,
        );
        return;
    }
    console.log(
        `[self-check] ${failed} of ${stages.length} stages failed in ${elapsedAll}s`,
    );
    process.exitCode = 1;
}

await main();
