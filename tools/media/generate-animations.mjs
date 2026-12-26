#!/usr/bin/env node
/**
 * Generate the animated SVG assets used by the README and the VitePress site.
 *
 * Usage:
 *   node tools/media/generate-animations.mjs          write assets
 *   node tools/media/generate-animations.mjs --check  fail when assets are stale
 *
 * Every file is committed, so GitHub renders the README without a build step
 * and the docs build stays deterministic and offline.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAutoheal, buildEcosystem, buildHero } from './svg-kit.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const outDirs = [
    join(root, 'docs', 'media'),
    join(root, 'site', 'public', 'media'),
];

export const assets = {
    'hero-light.svg': buildHero('light', true),
    'hero-dark.svg': buildHero('dark', true),
    'hero-phone.svg': buildHero('light', false),
    'ecosystem-light.svg': buildEcosystem('light'),
    'ecosystem-dark.svg': buildEcosystem('dark'),
    'autoheal-light.svg': buildAutoheal('light'),
    'autoheal-dark.svg': buildAutoheal('dark'),
};

function validate(name, content) {
    if (!content.startsWith('<?xml version="1.0" encoding="UTF-8"?>')) {
        throw new Error(`${name}: missing XML declaration`);
    }
    if (!content.includes('<svg ') || !content.trimEnd().endsWith('</svg>')) {
        throw new Error(`${name}: malformed root element`);
    }
    if (/<script\b|<foreignObject\b|@import\b|href="https?:/i.test(content)) {
        throw new Error(`${name}: external or script content is not allowed`);
    }
    const bareAmps = content
        .replace(/&(amp|lt|gt|quot|apos);/g, '')
        .includes('&');
    if (bareAmps) {
        throw new Error(`${name}: unescaped ampersand in XML`);
    }
}

export function buildAll() {
    const files = new Map();
    for (const [name, content] of Object.entries(assets)) {
        validate(name, content);
        files.set(name, content);
    }
    return files;
}

function main() {
    const check = process.argv.includes('--check');
    const files = buildAll();
    const stale = [];
    let written = 0;

    for (const dir of outDirs) {
        if (!check) mkdirSync(dir, { recursive: true });
        for (const [name, content] of files) {
            const target = join(dir, name);
            if (check) {
                if (
                    !existsSync(target) ||
                    readFileSync(target, 'utf8') !== content
                ) {
                    stale.push(relative(root, target));
                }
            } else {
                writeFileSync(target, content, 'utf8');
                written += 1;
            }
        }
    }

    if (check) {
        if (stale.length > 0) {
            console.error('animation assets are stale:');
            for (const file of stale) console.error(`  - ${file}`);
            console.error('Run: npm run media:generate');
            process.exit(1);
        }
        console.log(
            `media check passed: ${files.size} animated SVGs match their generator.`,
        );
        return;
    }

    console.log(
        `generated ${files.size} animated SVGs (${written} files across ${outDirs.length} directories).`,
    );
}

if (
    process.argv[1] &&
    resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
    main();
}
