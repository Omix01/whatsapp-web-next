/**
 * Zero-dependency animated GIF89a encoder for the explainer tour.
 *
 * Pipeline: decode Chromium PNG screenshots (node:zlib inflate + PNG filters),
 * build one global 255-colour palette with median-cut quantization, then emit
 * a looping GIF with transparent delta frames (unchanged pixels are index 0)
 * and standard variable-width LZW. Everything is pure JavaScript so the media
 * tooling does not add runtime or dev dependencies.
 */
import { inflateSync } from 'node:zlib';

const PNG_SIGNATURE = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);
const COLOR_BINS = 1 << 15;
const LZW_TABLE = 1 << 20;

function paeth(a, b, c) {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    if (pa <= pb && pa <= pc) return a;
    if (pb <= pc) return b;
    return c;
}

/**
 * Decode an 8-bit RGB/RGBA non-interlaced PNG into an RGB buffer.
 * @param {Buffer|Uint8Array} input PNG bytes
 * @returns {{width: number, height: number, data: Buffer}}
 */
export function decodePng(input) {
    const buffer = Buffer.isBuffer(input) ? input : Buffer.from(input);
    if (buffer.length < 8 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
        throw new Error('decodePng: not a PNG file');
    }

    let offset = 8;
    let width = 0;
    let height = 0;
    let bitDepth = 0;
    let colorType = 0;
    let interlace = 0;
    const idat = [];

    while (offset + 8 <= buffer.length) {
        const length = buffer.readUInt32BE(offset);
        const type = buffer.toString('latin1', offset + 4, offset + 8);
        const start = offset + 8;
        const end = start + length;
        if (end + 4 > buffer.length) {
            throw new Error('decodePng: truncated chunk');
        }
        if (type === 'IHDR') {
            width = buffer.readUInt32BE(start);
            height = buffer.readUInt32BE(start + 4);
            bitDepth = buffer[start + 8];
            colorType = buffer[start + 9];
            interlace = buffer[start + 12];
        } else if (type === 'IDAT') {
            idat.push(buffer.subarray(start, end));
        } else if (type === 'IEND') {
            break;
        }
        offset = end + 4;
    }

    if (!width || !height) throw new Error('decodePng: missing IHDR');
    if (bitDepth !== 8 || interlace !== 0) {
        throw new Error(
            'decodePng: only 8-bit non-interlaced PNG is supported',
        );
    }
    if (colorType !== 2 && colorType !== 6) {
        throw new Error('decodePng: only RGB and RGBA PNG are supported');
    }

    const channels = colorType === 6 ? 4 : 3;
    const stride = width * channels;
    const raw = inflateSync(Buffer.concat(idat));
    if (raw.length < (stride + 1) * height) {
        throw new Error('decodePng: truncated image data');
    }

    const out = Buffer.allocUnsafe(width * height * 3);
    let previous = Buffer.alloc(stride);
    let current = Buffer.allocUnsafe(stride);

    for (let y = 0; y < height; y += 1) {
        const rowStart = y * (stride + 1);
        const filter = raw[rowStart];
        for (let i = 0; i < stride; i += 1) {
            current[i] = raw[rowStart + 1 + i];
        }
        for (let i = 0; i < stride; i += 1) {
            const left = i >= channels ? current[i - channels] : 0;
            const up = previous[i];
            const upLeft = i >= channels ? previous[i - channels] : 0;
            let value = current[i];
            if (filter === 1) value += left;
            else if (filter === 2) value += up;
            else if (filter === 3) value += (left + up) >> 1;
            else if (filter === 4) value += paeth(left, up, upLeft);
            else if (filter !== 0) {
                throw new Error(`decodePng: unsupported filter ${filter}`);
            }
            current[i] = value & 0xff;
        }
        for (let x = 0; x < width; x += 1) {
            const source = x * channels;
            const target = (y * width + x) * 3;
            out[target] = current[source];
            out[target + 1] = current[source + 1];
            out[target + 2] = current[source + 2];
        }
        [previous, current] = [current, previous];
    }

    return { width, height, data: out };
}

function createBox(entries) {
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let count = 0;
    let minR = 255;
    let minG = 255;
    let minB = 255;
    let maxR = 0;
    let maxG = 0;
    let maxB = 0;

    for (const entry of entries) {
        const weight = entry.count;
        count += weight;
        sumR += entry.r * weight;
        sumG += entry.g * weight;
        sumB += entry.b * weight;
        if (entry.r < minR) minR = entry.r;
        if (entry.g < minG) minG = entry.g;
        if (entry.b < minB) minB = entry.b;
        if (entry.r > maxR) maxR = entry.r;
        if (entry.g > maxG) maxG = entry.g;
        if (entry.b > maxB) maxB = entry.b;
    }

    return {
        entries,
        count,
        sumR,
        sumG,
        sumB,
        min: [minR, minG, minB],
        max: [maxR, maxG, maxB],
    };
}

function boxRange(box) {
    return Math.max(
        box.max[0] - box.min[0],
        box.max[1] - box.min[1],
        box.max[2] - box.min[2],
    );
}

function quantize(frames, maxColors) {
    const counts = new Float64Array(COLOR_BINS);
    const sums = [
        new Float64Array(COLOR_BINS),
        new Float64Array(COLOR_BINS),
        new Float64Array(COLOR_BINS),
    ];
    const pixelCount = frames[0].data.length / 3;
    const samples = pixelCount * frames.length;
    const stride = Math.max(1, Math.ceil(samples / 500000));

    for (const frame of frames) {
        const data = frame.data;
        for (let p = 0; p < pixelCount; p += stride) {
            const offset = p * 3;
            const r = data[offset];
            const g = data[offset + 1];
            const b = data[offset + 2];
            const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
            counts[key] += 1;
            sums[0][key] += r;
            sums[1][key] += g;
            sums[2][key] += b;
        }
    }

    const entries = [];
    for (let key = 0; key < COLOR_BINS; key += 1) {
        if (counts[key] === 0) continue;
        const count = counts[key];
        entries.push({
            r: sums[0][key] / count,
            g: sums[1][key] / count,
            b: sums[2][key] / count,
            count,
        });
    }
    if (entries.length === 0) throw new Error('quantize: no pixels');

    let boxes = [createBox(entries)];
    const limit = Math.min(maxColors, 255);
    while (boxes.length < limit) {
        let bestIndex = -1;
        let bestScore = -1;
        for (let i = 0; i < boxes.length; i += 1) {
            const box = boxes[i];
            if (box.entries.length < 2) continue;
            const score = boxRange(box) * Math.sqrt(box.count);
            if (score > bestScore) {
                bestScore = score;
                bestIndex = i;
            }
        }
        if (bestIndex === -1) break;

        const box = boxes[bestIndex];
        const ranges = [
            box.max[0] - box.min[0],
            box.max[1] - box.min[1],
            box.max[2] - box.min[2],
        ];
        let channel = 0;
        if (ranges[1] > ranges[channel]) channel = 1;
        if (ranges[2] > ranges[channel]) channel = 2;
        const key = channel === 0 ? 'r' : channel === 1 ? 'g' : 'b';
        const sorted = box.entries.slice().sort((a, b) => a[key] - b[key]);
        const half = box.count / 2;
        let accumulated = 0;
        let split = sorted.length - 1;
        for (let i = 0; i < sorted.length - 1; i += 1) {
            accumulated += sorted[i].count;
            if (accumulated >= half) {
                split = i + 1;
                break;
            }
        }
        split = Math.max(1, Math.min(sorted.length - 1, split));
        boxes.splice(
            bestIndex,
            1,
            createBox(sorted.slice(0, split)),
            createBox(sorted.slice(split)),
        );
    }

    return boxes.map((box) => [
        Math.round(box.sumR / box.count),
        Math.round(box.sumG / box.count),
        Math.round(box.sumB / box.count),
    ]);
}

function createColorMapper(palette) {
    const cache = new Int16Array(COLOR_BINS).fill(-1);
    const centers = palette.map((color) => color);
    return function mapKey(key) {
        const cached = cache[key];
        if (cached !== -1) return cached;
        const r = (((key >> 10) & 31) << 3) + 4;
        const g = (((key >> 5) & 31) << 3) + 4;
        const b = ((key & 31) << 3) + 4;
        let best = 0;
        let bestDistance = Infinity;
        for (let i = 0; i < centers.length; i += 1) {
            const dr = r - centers[i][0];
            const dg = g - centers[i][1];
            const db = b - centers[i][2];
            const distance = dr * dr + dg * dg + db * db;
            if (distance < bestDistance) {
                bestDistance = distance;
                best = i;
                if (distance === 0) break;
            }
        }
        const index = best + 1;
        cache[key] = index;
        return index;
    };
}

function lzwEncode(indices, minCodeSize) {
    const clearCode = 1 << minCodeSize;
    const endCode = clearCode + 1;
    const dictionary = new Int32Array(LZW_TABLE).fill(-1);
    const out = [];
    let codeSize = minCodeSize + 1;
    let nextCode = endCode + 1;
    let bitBuffer = 0;
    let bitCount = 0;

    const emit = (code) => {
        bitBuffer |= code << bitCount;
        bitCount += codeSize;
        while (bitCount >= 8) {
            out.push(bitBuffer & 0xff);
            bitBuffer >>>= 8;
            bitCount -= 8;
        }
    };

    emit(clearCode);
    let prefix = indices[0];
    for (let i = 1; i < indices.length; i += 1) {
        const suffix = indices[i];
        const key = (prefix << 8) | suffix;
        const found = dictionary[key];
        if (found !== -1) {
            prefix = found;
            continue;
        }
        emit(prefix);
        if (nextCode < 4096) {
            dictionary[key] = nextCode;
            nextCode += 1;
            if (nextCode > 1 << codeSize && codeSize < 12) {
                codeSize += 1;
            }
        } else {
            emit(clearCode);
            dictionary.fill(-1);
            codeSize = minCodeSize + 1;
            nextCode = endCode + 1;
        }
        prefix = suffix;
    }
    emit(prefix);
    emit(endCode);
    if (bitCount > 0) out.push(bitBuffer & 0xff);
    return out;
}

function pushSubBlocks(chunks, bytes) {
    const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length);
    for (let i = 0; i < buffer.length; i += 255) {
        const slice = buffer.subarray(i, i + 255);
        chunks.push(Buffer.from([slice.length]), slice);
    }
    chunks.push(Buffer.from([0]));
}

/**
 * Encode RGB frames into an infinitely looping GIF89a.
 * @param {Array<{width: number, height: number, data: Buffer}>} frames
 * @param {{delayCs?: number, comment?: string}} [options]
 * @returns {{buffer: Buffer, width: number, height: number, frames: number, paletteSize: number}}
 */
export function encodeGif(frames, options = {}) {
    if (!Array.isArray(frames) || frames.length === 0) {
        throw new Error('encodeGif: at least one frame is required');
    }
    const { width, height } = frames[0];
    for (const frame of frames) {
        if (frame.width !== width || frame.height !== height) {
            throw new Error('encodeGif: all frames must share dimensions');
        }
    }
    const delayCs = Math.max(1, Math.round(options.delayCs ?? 10));
    const palette = quantize(frames, 255);
    const mapKey = createColorMapper(palette);

    const chunks = [];
    const header = Buffer.alloc(13);
    header.write('GIF89a', 0, 'ascii');
    header.writeUInt16LE(width, 6);
    header.writeUInt16LE(height, 8);
    header[10] = 0xf7;
    chunks.push(header);

    const table = Buffer.alloc(768);
    for (let i = 0; i < palette.length; i += 1) {
        const offset = (i + 1) * 3;
        table[offset] = palette[i][0];
        table[offset + 1] = palette[i][1];
        table[offset + 2] = palette[i][2];
    }
    chunks.push(table);

    chunks.push(
        Buffer.from([
            0x21, 0xff, 0x0b, 0x4e, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45,
            0x32, 0x2e, 0x30, 0x03, 0x01, 0x00, 0x00, 0x00,
        ]),
    );

    if (options.comment) {
        const comment = Buffer.from(options.comment, 'utf8');
        chunks.push(Buffer.from([0x21, 0xfe]));
        for (let i = 0; i < comment.length; i += 255) {
            const slice = comment.subarray(i, i + 255);
            chunks.push(Buffer.from([slice.length]), slice);
        }
        chunks.push(Buffer.from([0]));
    }

    const pixelCount = width * height;
    let previous = null;
    for (let frameIndex = 0; frameIndex < frames.length; frameIndex += 1) {
        const data = frames[frameIndex].data;
        const raw = new Uint8Array(pixelCount);
        const delta = new Uint8Array(pixelCount);
        for (let p = 0; p < pixelCount; p += 1) {
            const offset = p * 3;
            const r = data[offset];
            const g = data[offset + 1];
            const b = data[offset + 2];
            const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
            const color = mapKey(key);
            raw[p] = color;
            delta[p] = previous && previous[p] === color ? 0 : color;
        }
        const lzw = Uint8Array.from(lzwEncode(delta, 8));
        const transparent = previous !== null;
        chunks.push(
            Buffer.from([
                0x21,
                0xf9,
                0x04,
                transparent ? 0x05 : 0x04,
                delayCs & 0xff,
                (delayCs >> 8) & 0xff,
                0x00,
                0x00,
                0x2c,
                0x00,
                0x00,
                0x00,
                0x00,
                width & 0xff,
                (width >> 8) & 0xff,
                height & 0xff,
                (height >> 8) & 0xff,
                0x00,
                0x08,
            ]),
        );
        pushSubBlocks(chunks, lzw);
        previous = raw;
    }
    chunks.push(Buffer.from([0x3b]));

    return {
        buffer: Buffer.concat(chunks),
        width,
        height,
        frames: frames.length,
        paletteSize: palette.length,
    };
}
