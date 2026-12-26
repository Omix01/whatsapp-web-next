const { expect } = require('chai');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');

const REMOTE_AUTH_PATH = require.resolve('../../src/authStrategies/RemoteAuth');

/**
 * Loads RemoteAuth with a stubbed `archiver` module. `archiver` is captured at
 * module load time, so this is the only way to exercise both archive shapes
 * without adding a mocking dependency.
 *
 * @param {Function|object} archiverStub - replacement for `require('archiver')`
 * @returns {typeof import('../../src/authStrategies/RemoteAuth')} RemoteAuth class
 */
function loadRemoteAuthWithArchiver(archiverStub) {
    const originalLoad = Module._load;
    const cached = require.cache[REMOTE_AUTH_PATH];
    delete require.cache[REMOTE_AUTH_PATH];
    Module._load = function (request, parent, isMain) {
        if (request === 'archiver') return archiverStub;
        return originalLoad.call(this, request, parent, isMain);
    };
    try {
        return require('../../src/authStrategies/RemoteAuth');
    } finally {
        Module._load = originalLoad;
        if (cached) {
            require.cache[REMOTE_AUTH_PATH] = cached;
        } else {
            delete require.cache[REMOTE_AUTH_PATH];
        }
    }
}

class FakeArchive extends EventEmitter {
    constructor(calls) {
        super();
        this.calls = calls;
    }

    pipe(destination) {
        this.calls.piped = true;
        this.destination = destination;
        return destination;
    }

    directory(directory, prefix) {
        this.calls.directory = { directory, prefix };
        return this;
    }

    finalize() {
        this.calls.finalized = true;
        this.destination.end('zip');
    }
}

async function compressWith(archiverStub) {
    const RemoteAuth = loadRemoteAuthWithArchiver(archiverStub);
    const workspace = fs.mkdtempSync(
        path.join(os.tmpdir(), 'wwebjs-remote-auth-'),
    );
    try {
        const sessionDir = path.join(workspace, 'session');
        fs.mkdirSync(sessionDir, { recursive: true });
        const remote = new RemoteAuth({
            clientId: 'unit',
            dataPath: workspace,
            store: {},
            backupSyncIntervalMs: 60000,
        });
        remote.sessionName = 'RemoteAuth-unit';
        remote.userDataDir = sessionDir;
        remote.tempDir = path.join(workspace, 'temp');

        const outputPath = await remote.compressSession();
        return {
            outputPath,
            content: fs.readFileSync(outputPath, 'utf8'),
        };
    } finally {
        fs.rmSync(workspace, { recursive: true, force: true });
    }
}

describe('RemoteAuth archive creation', function () {
    it('falls back to the archiver factory when ZipArchive is unavailable', async function () {
        const calls = {};
        const archiverFactory = function (format) {
            calls.factoryFormat = format;
            return new FakeArchive(calls);
        };

        const result = await compressWith(archiverFactory);

        expect(calls.factoryFormat).to.equal('zip');
        expect(calls.finalized).to.equal(true);
        expect(calls.directory).to.deep.equal({
            directory: path.join(path.dirname(result.outputPath), 'temp'),
            prefix: false,
        });
        expect(result.content).to.equal('zip');
    });

    it('uses the archiver 8 ZipArchive class when it is available', async function () {
        const calls = {};
        function archiverWithClass() {
            throw new Error('factory must not be used for archiver 8');
        }
        archiverWithClass.ZipArchive = class extends FakeArchive {
            constructor() {
                super(calls);
                calls.usedClass = true;
            }
        };

        const result = await compressWith(archiverWithClass);

        expect(calls.usedClass).to.equal(true);
        expect(calls.factoryFormat).to.equal(undefined);
        expect(calls.finalized).to.equal(true);
        expect(result.content).to.equal('zip');
    });
});
