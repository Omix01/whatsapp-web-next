#!/usr/bin/env node
/**
 * Write or verify the standalone explainer tour HTML assets.
 *
 * Usage:
 *   node tools/media/generate-tour.mjs          write tour.html
 *   node tools/media/generate-tour.mjs --check  fail when assets are stale
 *
 * Mirrors generate-animations.mjs: every file is committed so GitHub Pages and
 * local previews need no build step.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTourHtml, TOUR_DIRS } from './tour.mjs';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..');
const html = buildTourHtml();
const name = 'tour.html';

function validate(content) {
    if (!content.startsWith('<!doctype html>')) {
        throw new Error(`${name}: missing doctype`);
    }
    if (!content.includes('window.__tour =') || !content.includes('</html>')) {
        throw new Error(`${name}: malformed tour document`);
    }
    if (/<script[^>]+src=/i.test(content) || /<link[^>]+href=/i.test(content)) {
        throw new Error(`${name}: tour must stay self-contained`);
    }
}

function main() {
    const check = process.argv.includes('--check');
    validate(html);
    const stale = [];
    let written = 0;

    for (const dir of TOUR_DIRS) {
        const target = join(dir, name);
        if (check) {
            if (!existsSync(target) || readFileSync(target, 'utf8') !== html) {
                stale.push(relative(root, target));
            }
        } else {
            mkdirSync(dir, { recursive: true });
            writeFileSync(target, html, 'utf8');
            written += 1;
        }
    }

    if (check) {
        if (stale.length > 0) {
            console.error('tour assets are stale:');
            for (const file of stale) console.error(`  - ${file}`);
            console.error('Run: npm run media:tour');
            process.exit(1);
        }
        console.log('tour check passed: tour.html matches the tour sources.');
        return;
    }

    console.log(
        `generated ${name} (${written} files across ${TOUR_DIRS.length} directories).`,
    );
}

main();
