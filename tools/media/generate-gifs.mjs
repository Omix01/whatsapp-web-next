#!/usr/bin/env node
/**
 * Render the explainer tour to looping light/dark GIFs.
 *
 * Authoring-only tool: uses local system Chrome (via puppeteer-core) to take
 * deterministic frames from ??tour.capture=1 and the pure-JS GIF encoder from
 * ./gif-encoder.mjs. Committed GIFs are verified offline by check-gifs.mjs.
 *
 * Usage:
 *   node tools/media/generate-gifs.mjs
 *   CHROME_PATH=/path/to/chrome node tools/media/generate-gifs.mjs
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer';
import { decodePng, encodeGif } from './gif-encoder.mjs';
import { buildTourHtml, TOUR, TOUR_DIRS, tourFingerprint } from './tour.mjs';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..');

const CHROME_CANDIDATES = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
].filter(Boolean);

function resolveChrome() {
    for (const candidate of CHROME_CANDIDATES) {
        if (existsSync(candidate)) return candidate;
    }
    try {
        const bundled = puppeteer.executablePath();
        if (bundled && existsSync(bundled)) return bundled;
    } catch {
        // Fall through to the explicit error below.
    }
    return null;
}

async function main() {
    const executablePath = resolveChrome();
    if (!executablePath) {
        throw new Error(
            'No Chrome/Edge executable found. Set CHROME_PATH and try again.',
        );
    }

    const frameCount = Math.round((TOUR.duration / 1000) * TOUR.fps);
    const frameMs = TOUR.duration / frameCount;
    const startOffsetMs = 650;
    const delayCs = Math.round(100 / TOUR.fps);
    const fingerprint = tourFingerprint();
    const html = buildTourHtml();

    const browser = await puppeteer.launch({
        headless: true,
        executablePath,
        args: ['--no-sandbox', '--force-color-profile=srgb'],
    });

    try {
        const page = await browser.newPage();
        await page.setViewport({
            width: TOUR.width,
            height: TOUR.height,
            deviceScaleFactor: 1,
        });
        await page.setContent(html, { waitUntil: 'load' });
        await page.evaluate(() => document.fonts.ready);
        await page.evaluate(() => window.__tour.capture());

        for (const theme of TOUR.themes) {
            const started = Date.now();
            await page.evaluate(
                (value) => window.__tour.setTheme(value),
                theme,
            );
            const frames = [];
            for (let index = 0; index < frameCount; index += 1) {
                const time = (startOffsetMs + index * frameMs) % TOUR.duration;
                await page.evaluate((value) => window.__tour.seek(value), time);
                const png = await page.screenshot({
                    type: 'png',
                    clip: {
                        x: 0,
                        y: 0,
                        width: TOUR.width,
                        height: TOUR.height,
                    },
                });
                const decoded = decodePng(png);
                if (
                    decoded.width !== TOUR.width ||
                    decoded.height !== TOUR.height
                ) {
                    throw new Error(
                        `Unexpected frame size ${decoded.width}x${decoded.height}`,
                    );
                }
                frames.push(decoded);
            }

            const comment = `wwn-tour:v${TOUR.version};fp=${fingerprint};theme=${theme};frames=${frameCount};fps=${TOUR.fps}`;
            const gif = encodeGif(frames, { delayCs, comment });
            const name = `tour-${theme}.gif`;
            for (const dir of TOUR_DIRS) {
                mkdirSync(dir, { recursive: true });
                writeFileSync(join(dir, name), gif.buffer);
            }
            const seconds = ((Date.now() - started) / 1000).toFixed(1);
            console.log(
                `${name}: ${gif.buffer.length} bytes, ${frameCount} frames, ${gif.paletteSize} colours, ${seconds}s -> ${TOUR_DIRS.map((dir) => relative(root, join(dir, name))).join(', ')}`,
            );
        }
    } finally {
        await browser.close();
    }
}

main().catch((error) => {
    console.error(error.message || String(error));
    process.exit(1);
});
