/**
 * Build the deterministic whatsapp-web-next explainer tour.
 *
 * The same self-contained HTML powers the interactive VitePress embed and the
 * frame-by-frame GIF renderer. Chapter 3 (the ecosystem matrix) is derived from
 * compat/ecosystem-api.json so the tour cannot drift from the generated docs.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');
const css = readFileSync(join(here, 'tour.css'), 'utf8');
const body = readFileSync(join(here, 'tour-body.html'), 'utf8');
const client = readFileSync(join(here, 'tour-client.js'), 'utf8');

export const TOUR = {
    version: 1,
    width: 640,
    height: 360,
    fps: 10,
    duration: 12000,
    chapters: 6,
    themes: ['light', 'dark'],
};

export const TITLE = 'whatsapp-web-next — the 12-second tour';
export const DESCRIPTION =
    'A 12-second animated tour of whatsapp-web-next: drop-in whatsapp-web.js continuity, honest migration tiers for 12 projects, a 17-capability API map, named profiles, read-only auto-heal and offline self-check proof.';

export function buildTourData(
    apiPath = join(root, 'compat', 'ecosystem-api.json'),
) {
    const api = JSON.parse(readFileSync(apiPath, 'utf8'));
    const capabilities = api.capabilities.map((item) => item.id);
    const projectIds = Object.keys(api.projects);
    const grid = capabilities.map((capability) =>
        projectIds
            .map((id) => {
                const value = api.projects[id].capabilities?.[capability];
                return value === null || value === undefined || value === ''
                    ? '.'
                    : '#';
            })
            .join(''),
    );
    let mapped = 0;
    for (const row of grid) {
        for (const mark of row) if (mark === '#') mapped += 1;
    }
    const total = capabilities.length * projectIds.length;
    return {
        capabilities: capabilities.length,
        projects: projectIds.length,
        mapped,
        gaps: total - mapped,
        grid,
    };
}

function inlineJson(value) {
    return JSON.stringify(value).replace(/</g, '\\u003c');
}

function assertClean(name, content) {
    if (/<\/script/i.test(content)) {
        throw new Error(`${name}: unexpected closing script tag`);
    }
}

export function buildTourHtml(data = buildTourData()) {
    assertClean('tour.css', css);
    assertClean('tour-body.html', body);
    assertClean('tour-client.js', client);
    return `<!doctype html>
<html lang="en" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${TITLE}</title>
<meta name="description" content="${DESCRIPTION}">
<style>
${css.trim()}
</style>
</head>
<body>
${body.trim()}
<script>
window.__TOUR_DATA__ = ${inlineJson(data)};
window.__TOUR_CONFIG__ = ${inlineJson(TOUR)};
</script>
<script>
${client.trim()}
</script>
</body>
</html>
`;
}

export function tourFingerprint(html = buildTourHtml()) {
    return createHash('sha256').update(html).digest('hex').slice(0, 40);
}

export const TOUR_DIRS = [
    join(root, 'docs', 'media'),
    join(root, 'site', 'public', 'media'),
];
