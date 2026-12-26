const { expect } = require('chai');

const MessageMedia = require('../../src/structures/MessageMedia');

const originalFetch = global.fetch;

function response(headers, bytes = new Uint8Array()) {
    return {
        ok: true,
        status: 200,
        statusText: 'OK',
        headers: {
            get(name) {
                return headers[name] ?? null;
            },
        },
        async arrayBuffer() {
            return Uint8Array.from(bytes).buffer;
        },
    };
}

async function captureRejection(promise) {
    try {
        await promise;
    } catch (error) {
        return error;
    }
    return null;
}

describe('MessageMedia.fromUrl', function () {
    afterEach(function () {
        global.fetch = originalFetch;
    });

    it('decodes large binary media and parses Content-Length as a number', async function () {
        const payload = Buffer.alloc(0x8000 + 17);
        for (let i = 0; i < payload.length; i++) payload[i] = i % 256;
        global.fetch = async () =>
            response(
                {
                    'Content-Type': 'application/octet-stream',
                    'Content-Length': String(payload.length),
                },
                payload,
            );

        const media = await MessageMedia.fromUrl(
            'https://example.test/download/file',
            { unsafeMime: true },
        );

        expect(media.mimetype).to.equal('application/octet-stream');
        expect(media.filesize).to.equal(payload.length);
        expect(media.filename).to.equal('file');
        expect(Buffer.from(media.data, 'base64').equals(payload)).to.equal(
            true,
        );
    });

    it('rejects non-success HTTP responses', async function () {
        global.fetch = async () => ({
            ok: false,
            status: 404,
            statusText: 'Not Found',
            headers: {
                get() {
                    return null;
                },
            },
        });

        const error = await captureRejection(
            MessageMedia.fromUrl('https://example.test/missing.png'),
        );

        expect(error).to.be.instanceOf(Error);
        expect(error.message).to.include('404 Not Found');
    });
});
