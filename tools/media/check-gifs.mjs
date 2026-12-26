#!/usr/bin/env node
/**
 * Offline structural verifier for the committed tour GIFs.
 *
 * Does not render or need Chrome. It parses each GIF89a block, checks the
 * global palette, looping extension, frame rectangles, disposal/transparency
 * flags, delays, trailer, frame count, dimensions and embedded tour
 * fingerprint, and confirms docs/media and site/public/media are byte-identical.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TOUR, TOUR_DIRS, tourFingerprint } from './tour.mjs';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..');
const frameCount = Math.round((TOUR.duration / 1000) * TOUR.fps);
const expectedDelayCs = Math.round(100 / TOUR.fps);
const expectedTotalDelayCs = expectedDelayCs * frameCount;

function readSubBlocks(buffer, start) {
    const parts = [];
    let pos = start;
    for (;;) {
        if (pos >= buffer.length) throw new Error('truncated sub-block');
        const size = buffer[pos];
        pos += 1;
        if (size === 0) break;
        if (pos + size > buffer.length)
            throw new Error('truncated sub-block data');
        parts.push(buffer.subarray(pos, pos + size));
        pos += size;
    }
    return { data: Buffer.concat(parts), next: pos };
}

/**
 * Parse and validate the GIF89a structure produced by generate-gifs.mjs.
 * @param {Buffer} buffer
 * @returns {{width:number,height:number,frames:number,totalDelayCs:number,transparentFrames:number,paletteEntries:number,comment:string}}
 */
export function parseGif(buffer) {
    if (buffer.length < 13) throw new Error('file too small');
    if (buffer.toString('ascii', 0, 6) !== 'GIF89a') {
        throw new Error('missing GIF89a signature');
    }
    const width = buffer.readUInt16LE(6);
    const height = buffer.readUInt16LE(8);
    const packed = buffer[10];
    if ((packed & 0x80) === 0) throw new Error('missing global colour table');
    const gctEntries = 2 << (packed & 7);
    if (gctEntries !== 256) {
        throw new Error(`expected a 256-colour table, found ${gctEntries}`);
    }
    let pos = 13 + gctEntries * 3;
    if (pos > buffer.length) throw new Error('truncated global colour table');
    const table = buffer.subarray(13, 13 + 768);
    let paletteEntries = 0;
    for (let i = 0; i < 256; i += 1) {
        if (table[i * 3] || table[i * 3 + 1] || table[i * 3 + 2]) {
            paletteEntries += 1;
        }
    }
    if (paletteEntries < 2) throw new Error('palette is empty');

    let frames = 0;
    let totalDelayCs = 0;
    let transparentFrames = 0;
    let loopCount = 0;
    let comment = '';
    let pendingDelay = null;
    let pendingTransparent = null;
    let sawTrailer = false;

    while (pos < buffer.length) {
        const marker = buffer[pos];
        pos += 1;
        if (marker === 0x3b) {
            sawTrailer = true;
            if (pos !== buffer.length) {
                throw new Error('trailing bytes after GIF trailer');
            }
            break;
        }
        if (marker === 0x21) {
            if (pos >= buffer.length) throw new Error('truncated extension');
            const label = buffer[pos];
            pos += 1;
            if (label === 0xf9) {
                if (buffer[pos] !== 4) {
                    throw new Error('unexpected graphic control block size');
                }
                const flags = buffer[pos + 1];
                const delay = buffer.readUInt16LE(pos + 2);
                const transparentIndex = buffer[pos + 4];
                if (buffer[pos + 5] !== 0) {
                    throw new Error('unterminated graphic control extension');
                }
                const disposal = (flags >> 2) & 7;
                if (disposal !== 1) {
                    throw new Error(`unexpected disposal method ${disposal}`);
                }
                pendingDelay = delay;
                pendingTransparent = (flags & 1) === 1;
                if (pendingTransparent && transparentIndex !== 0) {
                    throw new Error('transparent index must be 0');
                }
                pos += 6;
            } else {
                const blocks = readSubBlocks(buffer, pos);
                pos = blocks.next;
                if (label === 0xfe) {
                    comment += blocks.data.toString('utf8');
                } else if (label === 0xff) {
                    if (
                        blocks.data.toString('ascii', 0, 11) === 'NETSCAPE2.0'
                    ) {
                        loopCount += 1;
                        if (
                            blocks.data.length < 14 ||
                            blocks.data[11] !== 1 ||
                            blocks.data.readUInt16LE(12) !== 0
                        ) {
                            throw new Error(
                                'looping extension is not infinite',
                            );
                        }
                    }
                }
            }
            continue;
        }
        if (marker === 0x2c) {
            if (pos + 9 > buffer.length)
                throw new Error('truncated image descriptor');
            const left = buffer.readUInt16LE(pos);
            const top = buffer.readUInt16LE(pos + 2);
            const frameWidth = buffer.readUInt16LE(pos + 4);
            const frameHeight = buffer.readUInt16LE(pos + 6);
            const framePacked = buffer[pos + 8];
            pos += 9;
            if (left !== 0 || top !== 0) throw new Error('frame is offset');
            if (frameWidth !== width || frameHeight !== height) {
                throw new Error('frame dimensions do not match the canvas');
            }
            if (framePacked !== 0) {
                throw new Error('frame must not carry a local colour table');
            }
            if (pendingDelay === null || pendingTransparent === null) {
                throw new Error('frame is missing a graphic control extension');
            }
            const minCodeSize = buffer[pos];
            pos += 1;
            if (minCodeSize !== 8) {
                throw new Error(
                    `unexpected LZW minimum code size ${minCodeSize}`,
                );
            }
            const blocks = readSubBlocks(buffer, pos);
            pos = blocks.next;
            if (blocks.data.length === 0) throw new Error('empty image data');
            const expectTransparent = frames > 0;
            if (pendingTransparent !== expectTransparent) {
                throw new Error(
                    `frame ${frames} transparent flag should be ${expectTransparent}`,
                );
            }
            if (expectTransparent) transparentFrames += 1;
            totalDelayCs += pendingDelay;
            frames += 1;
            pendingDelay = null;
            pendingTransparent = null;
            continue;
        }
        throw new Error(`unknown block marker 0x${marker.toString(16)}`);
    }

    if (!sawTrailer) throw new Error('missing GIF trailer');
    if (loopCount !== 1) throw new Error('missing infinite loop extension');
    return {
        width,
        height,
        frames,
        totalDelayCs,
        transparentFrames,
        paletteEntries,
        comment,
    };
}

function validateGif(name, buffer, fingerprint) {
    const gif = parseGif(buffer);
    if (gif.width !== TOUR.width || gif.height !== TOUR.height) {
        throw new Error(
            `dimensions ${gif.width}x${gif.height}, expected ${TOUR.width}x${TOUR.height}`,
        );
    }
    if (gif.frames !== frameCount) {
        throw new Error(`frame count ${gif.frames}, expected ${frameCount}`);
    }
    if (gif.totalDelayCs !== expectedTotalDelayCs) {
        throw new Error(
            `total delay ${gif.totalDelayCs}cs, expected ${expectedTotalDelayCs}cs`,
        );
    }
    if (gif.transparentFrames !== frameCount - 1) {
        throw new Error('delta frames are not all transparent');
    }
    const marker = `wwn-tour:v${TOUR.version};fp=${fingerprint};`;
    if (!gif.comment.startsWith(marker)) {
        throw new Error(
            `fingerprint mismatch (comment: ${gif.comment || 'missing'})`,
        );
    }
    if (!gif.comment.includes(';frames=' + frameCount + ';')) {
        throw new Error('comment frame count mismatch');
    }
    return gif;
}

function main() {
    const fingerprint = tourFingerprint();
    const errors = [];
    const summary = [];

    for (const theme of TOUR.themes) {
        const name = `tour-${theme}.gif`;
        const copies = [];
        for (const dir of TOUR_DIRS) {
            const target = join(dir, name);
            if (!existsSync(target)) {
                errors.push(`missing ${relative(root, target)}`);
                continue;
            }
            copies.push({
                target,
                buffer: readFileSync(target),
            });
        }
        if (copies.length !== TOUR_DIRS.length) continue;
        if (!copies[0].buffer.equals(copies[1].buffer)) {
            errors.push(
                `${name} differs between ${TOUR_DIRS.length} media folders`,
            );
            continue;
        }
        try {
            const gif = validateGif(name, copies[0].buffer, fingerprint);
            summary.push(
                `${name}: ${gif.frames} frames, ${gif.width}x${gif.height}, ${(gif.totalDelayCs / 100).toFixed(1)}s, ${gif.paletteEntries} colours, ${copies[0].buffer.length} bytes`,
            );
        } catch (error) {
            errors.push(`${name}: ${error.message}`);
        }
    }

    if (errors.length > 0) {
        console.error('GIF check failed:');
        for (const error of errors) console.error(`  - ${error}`);
        process.exit(1);
    }
    console.log(`GIF check passed: ${summary.join(' | ')}`);
}

if (
    process.argv[1] &&
    fileURLToPath(import.meta.url) ===
        join(fileURLToPath(new URL('.', import.meta.url)), 'check-gifs.mjs')
) {
    main();
}
