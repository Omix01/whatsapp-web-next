#!/usr/bin/env node
/**
 * Validate the documentation hub against its machine-readable manifest.
 *
 * Checks:
 *  - compat/manifest.json shape, tiers and unique projects
 *  - every project page exists, is listed in the VitePress sidebar and links
 *    its upstream documentation URL
 *  - every migration page is referenced by the manifest
 *  - local markdown links in site/ resolve to a page or asset
 *
 * Generated API docs (site/public/api) are built separately and are skipped.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const manifestPath = join(root, 'compat', 'manifest.json');
const siteDir = join(root, 'site');
const configPath = join(siteDir, '.vitepress', 'config.mts');
const errors = [];

function fail(message) {
    errors.push(message);
}

function isString(value) {
    return typeof value === 'string' && value.trim().length > 0;
}

function readJson(path) {
    try {
        return JSON.parse(readFileSync(path, 'utf8'));
    } catch (error) {
        fail(`Cannot read JSON ${relative(root, path)}: ${error.message}`);
        return null;
    }
}

function walkMarkdown(dir) {
    const files = [];
    for (const entry of readdirSync(dir)) {
        if (entry === '.vitepress' || entry === 'public' || entry === 'node_modules') {
            continue;
        }
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) {
            files.push(...walkMarkdown(full));
        } else if (entry.endsWith('.md')) {
            files.push(full);
        }
    }
    return files;
}

function resolveLink(fromFile, target) {
    const clean = target.split('#')[0].split('?')[0];
    if (!clean) return true;
    if (clean.startsWith('/api/') || clean === '/api') return true;
    if (/^[a-z]+:/i.test(clean)) return true;

    const candidates = [];
    if (clean.startsWith('/')) {
        const base = join(siteDir, clean.slice(1));
        candidates.push(base, `${base}.md`, join(base, 'index.md'), join(base, 'index.html'));
    } else {
        const base = resolve(dirname(fromFile), clean);
        candidates.push(base, `${base}.md`, join(base, 'index.md'), join(base, 'index.html'));
    }
    return candidates.some((candidate) => existsSync(candidate) && statSync(candidate).isFile());
}

const manifest = readJson(manifestPath);
if (manifest) {
    const tiers = manifest.tiers ?? {};
    for (const tier of ['T1', 'T2', 'T3']) {
        if (!tiers[tier] || !isString(tiers[tier].label) || !isString(tiers[tier].summary)) {
            fail(`manifest.tiers.${tier} must define label and summary`);
        }
    }

    if (!Array.isArray(manifest.projects) || manifest.projects.length !== 12) {
        fail('manifest.projects must contain exactly 12 projects');
    }

    const configText = existsSync(configPath) ? readFileSync(configPath, 'utf8') : '';
    if (!configText) fail('Missing site/.vitepress/config.mts');
    if (!configText.includes("base: '/whatsapp-web-next/'")) {
        fail("VitePress config must set base: '/whatsapp-web-next/'");
    }
    if (!existsSync(join(siteDir, 'ecosystem', 'index.md'))) {
        fail(
            'Missing generated page site/ecosystem/index.md (run npm run ecosystem:generate)',
        );
    }
    if (!configText.includes("link: '/ecosystem/'")) {
        fail(
            "Ecosystem API page must be linked from site/.vitepress/config.mts",
        );
    }

    const seenIds = new Set();
    const seenPages = new Set();
    const projects = Array.isArray(manifest.projects) ? manifest.projects : [];

    for (const project of projects) {
        const label = project?.id ?? '<missing id>';
        if (!isString(project?.id) || !isString(project?.name) || !isString(project?.runtime)) {
            fail(`Project ${label}: id, name and runtime are required`);
        }
        if (seenIds.has(project.id)) fail(`Duplicate project id: ${project.id}`);
        seenIds.add(project.id);

        if (!tiers[project.tier]) fail(`Project ${label}: unknown tier ${project.tier}`);
        if (!isString(project.status)) fail(`Project ${label}: status is required`);
        if (!isString(project.license)) {
            fail(`Project ${label}: license is required`);
        }
        if (!isString(project.docsUrl) || !/^https:\/\//.test(project.docsUrl)) {
            fail(`Project ${label}: docsUrl must be an https URL`);
        }
        if (project.repoUrl !== null && project.repoUrl !== undefined) {
            if (!isString(project.repoUrl) || !/^https:\/\//.test(project.repoUrl)) {
                fail(`Project ${label}: repoUrl must be null or an https URL`);
            }
        }
        if (
            !Array.isArray(project.docsFocus) ||
            project.docsFocus.length === 0 ||
            !project.docsFocus.every(isString)
        ) {
            fail(`Project ${label}: docsFocus must be a non-empty string array`);
        }
        if (!isString(project.page) || !/^\/migrate\/[a-z0-9-]+$/.test(project.page)) {
            fail(`Project ${label}: page must match /migrate/<slug>`);
            continue;
        }
        if (seenPages.has(project.page)) fail(`Duplicate project page: ${project.page}`);
        seenPages.add(project.page);

        const pageFile = join(siteDir, `${project.page.slice(1)}.md`);
        if (!existsSync(pageFile)) {
            fail(`Project ${label}: missing page site${project.page}.md`);
            continue;
        }
        const pageText = readFileSync(pageFile, 'utf8');
        if (project.docsUrl && !pageText.includes(project.docsUrl)) {
            fail(`Project ${label}: page does not link upstream docsUrl ${project.docsUrl}`);
        }
        if (!configText.includes(`link: '${project.page}'`)) {
            fail(`Project ${label}: page ${project.page} is missing from the sidebar`);
        }
    }

    const migrateDir = join(siteDir, 'migrate');
    if (existsSync(migrateDir)) {
        for (const file of readdirSync(migrateDir).filter((name) => name.endsWith('.md'))) {
            if (file === 'index.md') continue;
            const page = `/migrate/${file.slice(0, -3)}`;
            if (!seenPages.has(page)) {
                fail(`Migration page site/migrate/${file} is not referenced by compat/manifest.json`);
            }
        }
    } else {
        fail('Missing site/migrate directory');
    }

    const migrateIndex = join(migrateDir, 'index.md');
    if (existsSync(migrateIndex)) {
        const indexText = readFileSync(migrateIndex, 'utf8');
        for (const page of seenPages) {
            if (!indexText.includes(`(${page})`)) {
                fail(`site/migrate/index.md does not link ${page}`);
            }
        }
    }
}

const constantsPath = join(root, 'src', 'util', 'Constants.js');
const pinStatePath = join(root, 'tools', 'version-checker', '.version');
const pinDocPath = join(siteDir, 'migrate', 'whatsapp-web-js.md');
if (existsSync(constantsPath)) {
    const constantsText = readFileSync(constantsPath, 'utf8');
    const pinMatch = constantsText.match(/webVersion\s*:\s*['"]([^'"]+)['"]/);
    if (!pinMatch) {
        fail('src/util/Constants.js must define a webVersion pin');
    } else {
        const pin = pinMatch[1].trim();
        const versionPin = existsSync(pinStatePath)
            ? readFileSync(pinStatePath, 'utf8').trim()
            : null;
        if (versionPin !== pin) {
            fail(
                `Pin mismatch: tools/version-checker/.version (${versionPin}) must match src/util/Constants.js webVersion (${pin})`,
            );
        }
        if (existsSync(pinDocPath)) {
            const docText = readFileSync(pinDocPath, 'utf8');
            const exampleMatch = docText.match(
                /webVersion\s*:\s*['"]([^'"]+)['"]/,
            );
            if (!exampleMatch || exampleMatch[1].trim() !== pin) {
                fail(
                    `site/migrate/whatsapp-web-js.md webVersion example must match src/util/Constants.js pin (${pin})`,
                );
            }
            const mentioned = new Set(
                docText.match(/\b2\.\d+\.\d+\b/g) ?? [],
            );
            if (!mentioned.has(pin)) {
                fail(
                    `site/migrate/whatsapp-web-js.md must mention the current pin ${pin}`,
                );
            }
            for (const version of mentioned) {
                if (version !== pin) {
                    fail(
                        `Stale WhatsApp Web version ${version} in site/migrate/whatsapp-web-js.md (expected ${pin})`,
                    );
                }
            }
        } else {
            fail('Missing site/migrate/whatsapp-web-js.md');
        }
    }
}

if (existsSync(siteDir)) {
    for (const file of walkMarkdown(siteDir)) {
        const text = readFileSync(file, 'utf8');
        const linkPattern = /\]\((\/[^)\s]+|\.{1,2}\/[^)\s]+)\)/g;
        let match;
        while ((match = linkPattern.exec(text))) {
            if (!resolveLink(file, match[1])) {
                fail(`Broken local link in site/${relative(siteDir, file)}: ${match[1]}`);
            }
        }
    }
} else {
    fail('Missing site directory');
}

if (errors.length > 0) {
    console.error(`docs check failed (${errors.length}):`);
    for (const error of errors) console.error(`  - ${error}`);
    process.exit(1);
}

console.log('docs check passed: 12 projects, pages, sidebar, upstream docs links and local links are valid.');
