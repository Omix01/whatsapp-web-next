const { expect } = require('chai');
const fs = require('node:fs');
const Module = require('node:module');

const UTIL_PATH = require.resolve('../../src/util/Util');

function loadUtilWithFfmpeg(ffmpegStub) {
    const originalLoad = Module._load;
    const cached = require.cache[UTIL_PATH];
    delete require.cache[UTIL_PATH];
    Module._load = function (request, parent, isMain) {
        if (request === 'fluent-ffmpeg') return ffmpegStub;
        return originalLoad.call(this, request, parent, isMain);
    };
    try {
        return require('../../src/util/Util');
    } finally {
        Module._load = originalLoad;
        if (cached) {
            require.cache[UTIL_PATH] = cached;
        } else {
            delete require.cache[UTIL_PATH];
        }
    }
}

class FakeCommand {
    constructor(output, outcome) {
        this.output = output;
        this.outcome = outcome;
        this.savedPath = null;
    }

    inputFormat() {
        return this;
    }

    on(event, listener) {
        if (event === 'end') this.onEnd = listener;
        if (event === 'error') this.onError = listener;
        return this;
    }

    addOutputOptions() {
        return this;
    }

    toFormat() {
        return this;
    }

    save(tempFile) {
        this.savedPath = tempFile;
        setImmediate(() => {
            if (this.outcome === 'error') {
                this.onError(new Error('ffmpeg failed'));
            } else {
                fs.writeFileSync(tempFile, this.output);
                this.onEnd();
            }
        });
    }
}

function videoMedia() {
    return {
        mimetype: 'video/mp4',
        data: Buffer.from('video').toString('base64'),
        filename: 'clip.mp4',
    };
}

describe('Util.formatVideoToWebpSticker', function () {
    it('removes the temporary file when ffmpeg fails', async function () {
        let command;
        const Util = loadUtilWithFfmpeg(() => {
            command = new FakeCommand('webp', 'error');
            return command;
        });

        let rejection;
        try {
            await Util.formatVideoToWebpSticker(videoMedia());
        } catch (error) {
            rejection = error;
        }

        try {
            expect(rejection).to.be.instanceOf(Error);
            expect(rejection.message).to.equal('ffmpeg failed');
            expect(command.savedPath).to.be.a('string');
            expect(fs.existsSync(command.savedPath)).to.equal(false);
        } finally {
            if (command?.savedPath)
                fs.rmSync(command.savedPath, { force: true });
        }
    });

    it('reads and removes the temporary file on success', async function () {
        let command;
        const Util = loadUtilWithFfmpeg(() => {
            command = new FakeCommand(Buffer.from('webp-bytes'), 'success');
            return command;
        });

        const result = await Util.formatVideoToWebpSticker(videoMedia());

        expect(result).to.deep.equal({
            mimetype: 'image/webp',
            data: Buffer.from('webp-bytes').toString('base64'),
            filename: 'clip.mp4',
        });
        expect(command.savedPath).to.be.a('string');
        expect(fs.existsSync(command.savedPath)).to.equal(false);
    });
});
